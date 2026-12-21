use super::{classic_edges::ClassicEdges, cleanup, ConvertError, ConvertOptions};

pub(super) type Lab = [f64; 3];

pub(super) fn to_oklab(srgb: [f64; 3]) -> Lab {
    let [r, g, b] = srgb.map(|byte| {
        let v = byte / 255.0;
        if v <= 0.04045 {
            v / 12.92
        } else {
            ((v + 0.055) / 1.055).powf(2.4)
        }
    });
    // Ottosson's linear-sRGB to OKLab matrices (2021 revision).
    // https://bottosson.github.io/posts/oklab/#converting-from-linear-srgb-to-oklab
    let l = (0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b).cbrt();
    let m = (0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b).cbrt();
    let s = (0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b).cbrt();
    [
        0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
        1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
        0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s,
    ]
}

pub(super) fn distance_squared(a: Lab, b: Lab) -> f64 {
    let dl = a[0] - b[0];
    let da = a[1] - b[1];
    let db = a[2] - b[2];
    dl * dl + da * da + db * db
}

// Expand the a/b plane near gray, where two swatches of similar lightness
// can have visibly different tints. The radial shift is bounded by 0.06 and
// vanishes at neutral, where a hue angle would be undefined.
fn tint_coordinates([l, a, b]: Lab) -> Lab {
    let scale = 1.0 + 0.06 / (0.022 + (a * a + b * b).sqrt());
    [l, a * scale, b * scale]
}

/// Candidates are nonempty and always visited in snapshot order.
pub(super) fn nearest(
    sample: Lab,
    colors: &[Lab],
    candidates: impl Iterator<Item = usize> + Clone,
) -> usize {
    let mut best = 0;
    let mut smallest = f64::INFINITY;
    let mut runner_up = f64::INFINITY;
    for index in candidates.clone() {
        let distance = distance_squared(sample, colors[index]);
        if distance < smallest {
            if distance == 0.0 {
                return index;
            }
            best = index;
            runner_up = smallest;
            smallest = distance;
        } else {
            runner_up = runner_up.min(distance);
        }
    }

    // Resolve close physical swatches only. A clearly closer OKLab match
    // wins outright, including when remapping to a restricted palette.
    let distance = smallest.sqrt();
    let cutoff = (distance + distance.min(0.015)).powi(2);
    if runner_up > cutoff {
        return best;
    }
    let tint = tint_coordinates(sample);
    let mut best_tint = f64::INFINITY;
    for index in candidates {
        if distance_squared(sample, colors[index]) <= cutoff {
            let score = distance_squared(tint, tint_coordinates(colors[index]));
            if score < best_tint {
                best = index;
                best_tint = score;
            }
        }
    }
    best
}

fn select_colors(colors: &[Lab], hits: &[usize], limit: usize) -> Vec<usize> {
    select_weighted(colors, hits, limit, |i| hits[i] as f64)
}

/// 第一色始终按实际格数，后续颜色的权重可额外计入细线提升格。
pub(super) fn select_weighted(
    colors: &[Lab],
    hits: &[usize],
    limit: usize,
    weight: impl Fn(usize) -> f64,
) -> Vec<usize> {
    let mut remaining: Vec<_> = (0..colors.len())
        .filter(|&i| hits[i] != 0)
        .map(|i| (i, f64::INFINITY))
        .collect();
    if remaining.len() <= limit {
        return remaining.into_iter().map(|(i, _)| i).collect();
    }

    let mut next = 0;
    for (position, &(index, _)) in remaining.iter().enumerate() {
        if hits[index] > hits[remaining[next].0] {
            next = position;
        }
    }
    let mut selected = Vec::with_capacity(limit);
    loop {
        let (chosen, _) = remaining.remove(next);
        selected.push(chosen);
        if selected.len() == limit {
            break;
        }
        // Only the newest color can improve each candidate's nearest distance.
        let mut best_score = -1.0;
        for (position, (index, nearest_squared)) in remaining.iter_mut().enumerate() {
            *nearest_squared =
                nearest_squared.min(distance_squared(colors[*index], colors[chosen]));
            let score = weight(*index) * *nearest_squared;
            if score > best_score {
                next = position;
                best_score = score;
            }
        }
    }
    selected.sort_unstable();
    selected
}

fn add_error(cell: &mut Option<Lab>, error: Lab, weight: f64) {
    if let Some(neighbor) = cell {
        for channel in 0..3 {
            neighbor[channel] += error[channel] * weight;
        }
    }
}

pub(super) fn diffusion_neighbors(
    i: usize,
    width: usize,
    len: usize,
    mut pass: impl FnMut(usize, f64),
) {
    let x = i % width;
    if x + 1 < width {
        pass(i + 1, 7.0 / 16.0);
    }
    let below = i + width;
    if below < len {
        if x > 0 {
            pass(below - 1, 3.0 / 16.0);
        }
        pass(below, 5.0 / 16.0);
        if x + 1 < width {
            pass(below + 1, 1.0 / 16.0);
        }
    }
}

fn diffuse(samples: &mut [Option<Lab>], i: usize, width: usize, error: Lab) {
    diffusion_neighbors(i, width, samples.len(), |neighbor, weight| {
        add_error(&mut samples[neighbor], error, weight)
    });
}

pub(super) fn map_colors(
    mut samples: Vec<Option<[f64; 3]>>,
    palette: &[[u8; 3]],
    grid_width: usize,
    max_colors: usize,
    options: ConvertOptions,
    edges: Option<ClassicEdges<'_>>,
) -> Result<(Vec<u32>, Vec<u32>), ConvertError> {
    let colors: Vec<_> = palette
        .iter()
        .map(|rgb| to_oklab(rgb.map(f64::from)))
        .collect();
    let mut matrix = super::reserved_vec(samples.len())?;
    for sample in &mut samples {
        matrix.push(if let Some(rgb) = sample {
            *rgb = to_oklab(*rgb);
            nearest(*rgb, &colors, 0..colors.len()) as u32 + 1
        } else {
            0
        });
    }
    let mut edge_colors = match &edges {
        Some(source) => source.vote(&colors, 0..colors.len(), options, &matrix)?,
        None => Vec::new(),
    };
    let mut hits = vec![0; colors.len()];
    let mut used = 0;
    for (i, cell) in matrix.iter_mut().enumerate() {
        if *cell != 0 {
            if let Some(&edge) = edge_colors.get(i).filter(|&&c| c != 0) {
                *cell = edge;
            }
            let index = *cell as usize - 1;
            if hits[index] == 0 {
                used += 1;
            }
            hits[index] += 1;
        }
    }
    let restricted_edges = edges.filter(|_| used > max_colors);
    if used > 1 && (options.dither || used > max_colors) {
        let selected = select_colors(&colors, &hits, max_colors);
        if let Some(source) = restricted_edges {
            // Re-evaluate the original evidence after narrowing the palette.
            drop(edge_colors);
            edge_colors = if selected.len() == 1 {
                Vec::new()
            } else {
                if options.rot_sprite_points || options.rot_sprite_contour {
                    for (cell, &sample) in matrix.iter_mut().zip(&samples) {
                        if let Some(lab) = sample {
                            *cell = nearest(lab, &colors, selected.iter().copied()) as u32 + 1;
                        }
                    }
                }
                source.vote(&colors, selected.iter().copied(), options, &matrix)?
            };
        }
        for (i, output) in matrix.iter_mut().enumerate() {
            let Some(sample) = samples[i] else { continue };
            if let Some(&edge) = edge_colors.get(i).filter(|&&code| code != 0) {
                *output = edge;
                continue;
            }
            let index = nearest(sample, &colors, selected.iter().copied());
            *output = index as u32 + 1;
            if options.dither && selected.len() > 1 {
                let error = std::array::from_fn(|c| sample[c] - colors[index][c]);
                diffuse(&mut samples, i, grid_width, error);
            }
        }
    }
    drop(samples);
    if options.cleanup {
        matrix = cleanup::clean_isolated(&matrix, grid_width, |i| {
            edge_colors.get(i).is_some_and(|&c| c != 0)
        })?;
    }
    Ok((matrix, edge_colors))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn srgb_red_matches_reference_oklab_coordinates() {
        let red = to_oklab([255.0, 0.0, 0.0]);
        for (actual, expected) in red.into_iter().zip([0.627955, 0.224863, 0.125846]) {
            assert!((actual - expected).abs() < 0.000001);
        }
    }

    #[test]
    fn pastel_ties_keep_a_cool_tint_within_a_bounded_lightness_change() {
        // H17, D16 and C13, the near-white and blue MARD swatches on the
        // pastel glasses fixture. Exact matches always retain their index.
        let colors = [[240., 238., 239.], [226., 228., 240.], [205., 231., 254.]].map(to_oklab);
        assert_eq!(nearest(to_oklab([226., 242., 255.]), &colors, 0..3), 1);
        for (index, &color) in colors.iter().enumerate() {
            assert_eq!(nearest(color, &colors, 0..3), index);
        }
    }

    #[test]
    fn selection_updates_nearest_distance_after_each_pick() {
        let colors = [0.0, 0.1, 0.45, 0.5].map(|lightness| [lightness, 0.0, 0.0]);
        let hits = [10, 9, 3, 2];
        assert_eq!(select_colors(&colors, &hits, 2), [0, 2]);
        assert_eq!(select_colors(&colors, &hits, 3), [0, 1, 2]);
    }

    #[test]
    fn equal_weighted_scores_follow_snapshot_order() {
        let colors = [[0.5, 0.0, 0.0], [0.5, -0.1, 0.0], [0.5, 0.1, 0.0]];
        assert_eq!(select_colors(&colors, &[5, 1, 1], 2), [0, 1]);
    }

    #[test]
    fn remapping_uses_the_sample_instead_of_its_discarded_palette_match() {
        let gray = |v| Some([v; 3]);
        let samples = [0.0, 0.0, 0.0, 255.0, 255.0, 255.0, 80.0, 130.0].map(gray);
        let palette = [[0; 3], [96; 3], [255; 3]];
        let (matrix, _) = map_colors(
            samples.to_vec(),
            &palette,
            8,
            2,
            ConvertOptions::classic(),
            None,
        )
        .unwrap();
        // Both last samples first match 96; black and white win the selection.
        assert_eq!(matrix, [1, 1, 1, 3, 3, 3, 1, 3]);
    }

    #[test]
    fn diffusion_uses_all_four_floyd_steinberg_weights() {
        let mut samples = [Some([0.0; 3]); 6];
        diffuse(&mut samples, 1, 3, [16.0, 32.0, -16.0]);
        let expected = [0.0, 0.0, 7.0, 3.0, 5.0, 1.0].map(|v| Some([v, 2.0 * v, -v]));
        assert_eq!(samples, expected);
    }
}

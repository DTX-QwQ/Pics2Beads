use super::ConvertError;

type Lab = [f64; 3];

fn to_oklab(srgb: [f64; 3]) -> Lab {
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

fn distance_squared(a: Lab, b: Lab) -> f64 {
    let dl = a[0] - b[0];
    let da = a[1] - b[1];
    let db = a[2] - b[2];
    dl * dl + da * da + db * db
}

/// Candidates are nonempty and always visited in snapshot order.
fn nearest(sample: Lab, colors: &[Lab], candidates: impl Iterator<Item = usize>) -> usize {
    let mut best = 0;
    let mut smallest = f64::INFINITY;
    for index in candidates {
        let distance = distance_squared(sample, colors[index]);
        if distance < smallest {
            best = index;
            smallest = distance;
            if distance == 0.0 {
                break;
            }
        }
    }
    best
}

fn select_colors(colors: &[Lab], hits: &[usize], limit: usize) -> Vec<usize> {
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
            let score = hits[*index] as f64 * *nearest_squared;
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

fn diffuse(samples: &mut [Option<Lab>], i: usize, width: usize, error: Lab) {
    let x = i % width;
    if x + 1 < width {
        add_error(&mut samples[i + 1], error, 7.0 / 16.0);
    }
    let below = i + width;
    if below < samples.len() {
        if x > 0 {
            add_error(&mut samples[below - 1], error, 3.0 / 16.0);
        }
        add_error(&mut samples[below], error, 5.0 / 16.0);
        if x + 1 < width {
            add_error(&mut samples[below + 1], error, 1.0 / 16.0);
        }
    }
}

pub(super) fn map_colors(
    samples: &mut [Option<[f64; 3]>],
    palette: &[[u8; 3]],
    grid_width: usize,
    max_colors: usize,
    dither: bool,
) -> Result<Vec<u32>, ConvertError> {
    let colors: Vec<_> = palette
        .iter()
        .map(|rgb| to_oklab(rgb.map(f64::from)))
        .collect();
    let mut hits = vec![0; colors.len()];
    let mut used = 0;
    let mut matrix = Vec::new();
    matrix
        .try_reserve_exact(samples.len())
        .map_err(|_| ConvertError::GridTooLarge)?;
    for cell in samples.iter_mut() {
        if let Some(rgb) = cell {
            *rgb = to_oklab(*rgb);
            let index = nearest(*rgb, &colors, 0..colors.len());
            if hits[index] == 0 {
                used += 1;
            }
            hits[index] += 1;
            matrix.push(index as u32 + 1);
        } else {
            matrix.push(0);
        }
    }
    if used <= 1 || (!dither && used <= max_colors) {
        return Ok(matrix);
    }

    let selected = select_colors(&colors, &hits, max_colors);
    for (i, output) in matrix.iter_mut().enumerate() {
        if let Some(sample) = samples[i] {
            let index = nearest(sample, &colors, selected.iter().copied());
            *output = index as u32 + 1;
            if dither && selected.len() > 1 {
                let error = std::array::from_fn(|c| sample[c] - colors[index][c]);
                diffuse(samples, i, grid_width, error);
            }
        }
    }
    Ok(matrix)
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
        let mut samples = [0.0, 0.0, 0.0, 255.0, 255.0, 255.0, 80.0, 130.0].map(gray);
        let palette = [[0; 3], [96; 3], [255; 3]];
        let matrix = map_colors(&mut samples, &palette, 8, 2, false).unwrap();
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

use super::cluster_source::ClusterSource;
use super::cluster_vote::{self, CellWinner, Coverage};
use super::quantize::{diffusion_neighbors, nearest, select_weighted, to_oklab, Lab};
use super::{
    cleanup, reserved_vec, ConversionResult, ConvertError, ConvertOptions, CropRegion, GridSize,
    RgbaImage,
};

pub(super) fn convert(
    image: RgbaImage<'_>,
    crop: CropRegion,
    grid: GridSize,
    palette: &[[u8; 3]],
    limit: usize,
    options: ConvertOptions,
) -> Result<ConversionResult, ConvertError> {
    let len = (grid.width as usize)
        .checked_mul(grid.height as usize)
        .ok_or(ConvertError::GridTooLarge)?;
    let source = ClusterSource::new(image, crop, grid, options.merge_radius)?;
    let Some(coverage) = Coverage::new(&source, len)? else {
        let mut matrix = reserved_vec(len)?;
        matrix.resize(len, 0);
        return Ok(ConversionResult {
            matrix,
            source_cluster_count: Some(source.centers.len()),
        });
    };
    let colors: Vec<_> = palette
        .iter()
        .map(|rgb| to_oklab(rgb.map(f64::from)))
        .collect();
    let mut mapping: Vec<_> = source
        .centers
        .iter()
        .map(|&center| nearest(center, &colors, 0..colors.len()))
        .collect();
    let vote =
        |mapping: &[usize]| cluster_vote::vote(&source, &coverage, mapping, &colors, options, None);
    let mut winners = vote(&mapping)?;
    let mut hits = vec![0; colors.len()];
    let mut promoted = vec![0; colors.len()];
    for cell in &winners {
        if cell.color != 0 {
            let index = cell.color as usize - 1;
            hits[index] += 1;
            promoted[index] += usize::from(cell.promoted);
        }
    }
    let selected = select_weighted(&colors, &hits, limit, |i| {
        hits[i] as f64 + 2.0 * promoted[i] as f64
    });
    if hits.iter().filter(|&&n| n > 0).count() > limit {
        for (entry, &center) in mapping.iter_mut().zip(&source.centers) {
            *entry = nearest(center, &colors, selected.iter().copied());
        }
        drop(winners);
        winners = vote(&mapping)?;
    }
    drop(coverage);
    let width = grid.width as usize;
    let mut matrix = reserved_vec(winners.len())?;
    matrix.extend(winners.iter().map(|cell| cell.color));
    if options.dither && selected.len() > 1 {
        dither(
            &mut matrix,
            &winners,
            width,
            &source.centers,
            &colors,
            &selected,
        )?;
    }
    if options.cleanup {
        matrix = cleanup::clean_isolated(&matrix, width, |i| winners[i].protected)?;
    }
    if options.fix_spurs {
        crate::spurs::refine(&mut matrix, image, crop, grid, palette, |i| {
            (options.rot_sprite_contour || options.rot_sprite_points) && winners[i].protected
        });
    }
    Ok(ConversionResult {
        matrix,
        source_cluster_count: Some(source.centers.len()),
    })
}

fn dither(
    matrix: &mut [u32],
    winners: &[CellWinner],
    width: usize,
    centers: &[Lab],
    colors: &[Lab],
    selected: &[usize],
) -> Result<(), ConvertError> {
    // Floyd–Steinberg 只向本行和下一行扩散。已消费的槽位可在后续行复用。
    let slots = matrix.len().min(width.saturating_mul(2));
    let mut errors = reserved_vec(slots)?;
    errors.resize(slots, [0.0; 3]);
    for (i, cell) in winners.iter().enumerate() {
        let incoming = std::mem::take(&mut errors[i % slots]);
        if cell.color == 0 || cell.protected {
            continue;
        }
        let sample = std::array::from_fn(|c| centers[cell.cluster][c] + incoming[c]);
        let index = nearest(sample, colors, selected.iter().copied());
        matrix[i] = index as u32 + 1;
        let error: Lab = std::array::from_fn(|c| sample[c] - colors[index][c]);
        diffusion_neighbors(i, width, winners.len(), |neighbor, weight| {
            let target = &winners[neighbor];
            if target.color != 0 && !target.protected && target.cluster == cell.cluster {
                for (v, e) in errors[neighbor % slots].iter_mut().zip(error) {
                    *v += e * weight;
                }
            }
        });
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{ColorLimit, ConversionMode, CropRect};

    #[test]
    fn restricted_vote_reassigns_original_clusters_instead_of_discarded_swatches() {
        let values = [0, 0, 0, 255, 255, 255, 80, 130];
        let pixels = values.map(|v| [v, v, v, 255]);
        let image = RgbaImage {
            width: 8,
            height: 1,
            rgba: pixels.as_flattened(),
        };
        let crop = CropRect {
            x: 0,
            y: 0,
            width: 8,
            height: 1,
        };
        let options = ConvertOptions {
            mode: ConversionMode::ClusterOutline,
            protect_lines: false,
            merge_radius: 0.02,
            max_colors: ColorLimit::Max(2),
            ..Default::default()
        };
        let result = crate::convert(
            image,
            crop,
            GridSize {
                width: 8,
                height: 1,
            },
            &[[0; 3], [96; 3], [255; 3]],
            options,
        )
        .unwrap();
        assert_eq!(result, [1, 1, 1, 3, 3, 3, 1, 3]);
    }

    #[test]
    fn line_bonus_changes_second_pick_but_never_the_first() {
        let colors = [[0., 0., 0.], [0.5, 0., 0.], [0., 0.5, 0.]];
        let hits = [12, 7, 4];
        let promoted = [0, 0, 4];
        let select = |k| select_weighted(&colors, &hits, k, |i| (hits[i] + 2 * promoted[i]) as f64);
        assert_eq!(select(1), [0]);
        assert_eq!(select(2), [0, 2]);
    }

    #[test]
    fn diffusion_stops_at_protected_cells_other_clusters_and_empty_cells() {
        let centers = [[0.49, 0., 0.]; 2];
        let colors = [[0., 0., 0.], [1., 0., 0.]];
        let cells: Vec<_> = [
            (1, 0, false),
            (1, 0, false),
            (2, 0, true),
            (1, 0, false),
            (1, 1, false),
            (0, 0, false),
            (1, 1, false),
            (1, 1, false),
        ]
        .into_iter()
        .map(|(color, cluster, protected)| CellWinner {
            color,
            cluster,
            protected,
            promoted: false,
        })
        .collect();
        let mut matrix: Vec<_> = cells.iter().map(|cell| cell.color).collect();
        dither(&mut matrix, &cells, 8, &centers, &colors, &[0, 1]).unwrap();
        assert_eq!(matrix, [1, 2, 2, 1, 1, 0, 1, 2]);
    }
}

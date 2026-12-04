use super::{ConvertError, CropRect, CropRegion, GridSize, RgbaImage};

// Delay division by the grid extent until after voting. For integral crops
// this keeps overlaps exact across e.g. three equal cells cutting two pixels.
pub(super) fn scaled_overlaps(
    origin: f64,
    extent: f64,
    scale: f64,
    cell: u64,
    limit: usize,
) -> impl Iterator<Item = (usize, f64)> + Clone {
    let start = cell as f64 * extent;
    let end = (cell + 1) as f64 * extent;
    // Keep subpixel steps relative to the crop origin. At absolute coordinates
    // the addition can round multiple valid upsampled footprints to one point.
    let boundary = move |pixel: usize| (pixel as f64 - origin) * scale;
    let mut first = ((origin + start / scale).floor() as usize).min(limit - 1);
    let mut last = ((origin + end / scale).ceil() as usize).min(limit);
    if first > 0 && boundary(first) > start {
        first -= 1;
    }
    if last < limit && boundary(last) < end {
        last += 1;
    }
    (first..last).map(move |pixel| {
        let left = start.max(boundary(pixel));
        let right = end.min(boundary(pixel + 1));
        (pixel, (right - left).max(0.0))
    })
}

pub(super) fn sample_fractional(
    image: &RgbaImage<'_>,
    crop: CropRegion,
    grid: GridSize,
) -> Result<Vec<Option<[f64; 3]>>, ConvertError> {
    let (width, height) = (grid.width as usize, grid.height as usize);
    let len = width
        .checked_mul(height)
        .ok_or(ConvertError::GridTooLarge)?;
    let mut samples = Vec::new();
    samples
        .try_reserve_exact(len)
        .map_err(|_| ConvertError::GridTooLarge)?;
    let origin_x = crop.x.floor() as usize;
    let origin_y = crop.y.floor() as usize;
    let columns = (crop.x + crop.width).ceil() as usize - origin_x;
    let rows = (crop.y + crop.height).ceil() as usize - origin_y;
    for y in 0..height {
        let lines = scaled_overlaps(crop.y.fract(), crop.height, height as f64, y as u64, rows);
        for x in 0..width {
            let spans =
                scaled_overlaps(crop.x.fract(), crop.width, width as f64, x as u64, columns);
            let mut weighted_alpha = 0.0;
            let mut threshold_margin = 0.0;
            let mut rgb = [0.0; 3];
            for (dy, h) in lines.clone() {
                for (dx, w) in spans.clone() {
                    let area = w * h;
                    let offset = ((origin_y + dy) * image.width as usize + origin_x + dx) * 4;
                    let pixel = &image.rgba[offset..offset + 4];
                    let alpha = f64::from(pixel[3]);
                    threshold_margin += area * (alpha - 128.0);
                    weighted_alpha += area * alpha;
                    for c in 0..3 {
                        rgb[c] += f64::from(pixel[c]) * alpha * area;
                    }
                }
            }
            samples.push(
                (threshold_margin >= 0.0 && weighted_alpha > 0.0)
                    .then(|| rgb.map(|v| v / weighted_alpha)),
            );
        }
    }
    Ok(samples)
}

/// Integer overlap lengths in units of 1 / grid_extent of a source pixel.
/// Even when adjacent cells split a pixel, their weights sum exactly to one pixel.
fn overlaps(
    cell: u32,
    crop_extent: u32,
    grid_extent: u32,
) -> impl Iterator<Item = (usize, u64)> + Clone {
    let pixel_width = u64::from(grid_extent);
    let start = u64::from(cell) * u64::from(crop_extent);
    let end = start + u64::from(crop_extent);
    (start / pixel_width..end.div_ceil(pixel_width)).map(move |pixel| {
        let pixel_start = pixel * pixel_width;
        let length = end.min(pixel_start + pixel_width) - start.max(pixel_start);
        (pixel as usize, length)
    })
}

pub(super) fn sample(
    image: &RgbaImage<'_>,
    crop: CropRect,
    grid: GridSize,
) -> Result<Vec<Option<[f64; 3]>>, ConvertError> {
    let len = (grid.width as usize)
        .checked_mul(grid.height as usize)
        .ok_or(ConvertError::GridTooLarge)?;
    let mut samples = Vec::new();
    samples
        .try_reserve_exact(len)
        .map_err(|_| ConvertError::GridTooLarge)?;
    // The two coordinate denominators cancel from both the alpha mean and RGB ratio.
    // A cell has at most u32::MAX² weight units; weight × alpha × channel fits in u128.
    let cell_area = u128::from(crop.width) * u128::from(crop.height);
    for y in 0..grid.height {
        let rows = overlaps(y, crop.height, grid.height);
        for x in 0..grid.width {
            let columns = overlaps(x, crop.width, grid.width);
            let mut alpha_sum = 0;
            let mut rgb_sum = [0; 3];
            for (source_y, dy) in rows.clone() {
                let row_start =
                    (crop.y as usize + source_y) * image.width as usize + crop.x as usize;
                for (source_x, dx) in columns.clone() {
                    let offset = (row_start + source_x) * 4;
                    let pixel = &image.rgba[offset..offset + 4];
                    let weighted_alpha = u128::from(dx * dy) * u128::from(pixel[3]);
                    alpha_sum += weighted_alpha;
                    for (sum, &channel) in rgb_sum.iter_mut().zip(pixel) {
                        *sum += weighted_alpha * u128::from(channel);
                    }
                }
            }
            samples.push(if alpha_sum < 128 * cell_area {
                None
            } else {
                Some(rgb_sum.map(|sum| sum as f64 / alpha_sum as f64))
            });
        }
    }
    Ok(samples)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fractional_crop_ending_at_the_image_edge_stays_in_bounds() {
        let image = RgbaImage {
            width: 1,
            height: 1,
            rgba: &[100, 50, 200, 128],
        };
        let crop = CropRegion {
            x: 0.065,
            y: 0.065,
            width: 0.935,
            height: 0.935,
        };
        let grid = GridSize {
            width: 5,
            height: 5,
        };
        for pixel in sample_fractional(&image, crop, grid).unwrap() {
            for (v, expected) in pixel.unwrap().into_iter().zip([100.0, 50.0, 200.0]) {
                assert!((v - expected).abs() < 1e-10);
            }
        }
    }

    #[test]
    fn cropped_fractional_footprints_weight_both_axes() {
        let mut rgba = [255; 5 * 5 * 4];
        for y in 0..3 {
            for x in 0..3 {
                let offset = ((y + 1) * 5 + x + 1) * 4;
                rgba[offset] = (60 * x + 30 * y) as u8;
            }
        }
        let image = RgbaImage {
            width: 5,
            height: 5,
            rgba: &rgba,
        };
        let crop = CropRect {
            x: 1,
            y: 1,
            width: 3,
            height: 3,
        };
        let grid = GridSize {
            width: 2,
            height: 2,
        };
        let samples = sample(&image, crop, grid).unwrap();
        assert_eq!(
            samples,
            [30., 110., 70., 150.].map(|r| Some([r, 255., 255.]))
        );
    }

    #[test]
    fn enlarged_midpoint_compares_exact_alpha_and_unpremultiplies() {
        let crop = CropRect {
            x: 0,
            y: 0,
            width: 2,
            height: 1,
        };
        let grid = GridSize {
            width: 3,
            height: 1,
        };
        for (red_alpha, middle) in [
            (0, None), // (255 + 0) / 2 = 127.5
            (1, Some([255. / 256., 0., 255. * 255. / 256.])),
        ] {
            let rgba = [0, 0, 255, 255, 255, 0, 0, red_alpha];
            let image = RgbaImage {
                width: 2,
                height: 1,
                rgba: &rgba,
            };
            assert_eq!(
                sample(&image, crop, grid).unwrap(),
                [Some([0., 0., 255.]), middle, None]
            );
        }
    }
}

use bead_core::{
    convert_with_details, ColorLimit, ConversionMode, ConversionResult, ConvertError,
    ConvertOptions, CropRect, CropRegion, GridSize, RgbaImage,
};

fn outline() -> ConvertOptions {
    let options = ConvertOptions::default();
    assert_eq!(options.mode, ConversionMode::ClusterOutline);
    options
}

fn gray(value: u8) -> [u8; 4] {
    [value, value, value, 255]
}

fn checked(
    pixels: &[[u8; 4]],
    source: (u32, u32),
    target: (u32, u32),
    palette: &[[u8; 3]],
    options: ConvertOptions,
) -> ConversionResult {
    let image = RgbaImage {
        width: source.0,
        height: source.1,
        rgba: pixels.as_flattened(),
    };
    let crop = CropRect {
        x: 0,
        y: 0,
        width: source.0,
        height: source.1,
    };
    let grid = GridSize {
        width: target.0,
        height: target.1,
    };
    let run = || convert_with_details(image, crop, grid, palette, options).unwrap();
    let result = run();
    assert_eq!(run(), result);
    assert_eq!(result.matrix.len(), (target.0 * target.1) as usize);
    let legacy_mask = convert_with_details(image, crop, grid, &[[0; 3]], ConvertOptions::classic())
        .unwrap()
        .matrix;
    let mut counts = vec![0; palette.len()];
    for (&index, &mask) in result.matrix.iter().zip(&legacy_mask) {
        assert_eq!(index == 0, mask == 0);
        if index != 0 {
            assert!(index as usize <= palette.len());
            counts[index as usize - 1] += 1_usize;
        }
    }
    let cap = match options.max_colors {
        ColorLimit::All => palette.len(),
        ColorLimit::Max(k) => k.min(palette.len()),
    };
    assert!(counts.iter().filter(|&&n| n > 0).count() <= cap);
    assert_eq!(
        counts.iter().sum::<usize>(),
        legacy_mask.iter().filter(|&&cell| cell != 0).count()
    );
    result
}

#[test]
fn source_votes_merge_before_selecting_the_physical_color() {
    let mut pixels = [gray(220); 10];
    pixels[..3].fill(gray(80));
    pixels[3..6].fill(gray(112));
    let result = checked(
        &pixels,
        (10, 1),
        (1, 1),
        &[[96; 3], [220; 3]],
        ConvertOptions {
            protect_lines: false,
            merge_radius: 0.02,
            ..outline()
        },
    );
    assert_eq!(result.source_cluster_count, Some(3));
    assert_eq!(result.matrix, [1]); // 30% + 30% beats 40%.
}

#[test]
fn majority_avoids_a_gray_swatch_that_has_no_source_votes() {
    let mut pixels = [gray(0); 10];
    pixels[7..].fill(gray(255));
    let palette = [[0; 3], [77; 3], [255; 3]];
    let classic = checked(
        &pixels,
        (10, 1),
        (1, 1),
        &palette,
        ConvertOptions::classic(),
    );
    assert_eq!(classic.source_cluster_count, None);
    assert_eq!(classic.matrix, [2]);
    let clustered = checked(&pixels, (10, 1), (1, 1), &palette, outline());
    assert_eq!(clustered.source_cluster_count, Some(2));
    assert_eq!(clustered.matrix, [1]);
}

#[test]
fn broad_cream_and_white_fills_keep_distinct_swatches_through_jpeg_variation() {
    let palette = [[255; 3], [255, 249, 231]];
    let pixels = [
        gray(255),
        gray(254),
        gray(255),
        gray(255),
        [255, 249, 231, 255],
        [254, 249, 232, 255],
        [255, 249, 231, 255],
        [255, 249, 231, 255],
    ];
    let mut previous = usize::MAX;
    for step in 2..=12 {
        let result = checked(
            &pixels,
            (8, 1),
            (2, 1),
            &palette,
            ConvertOptions {
                merge_radius: step as f64 / 100.0,
                ..outline()
            },
        );
        let clusters = result.source_cluster_count.unwrap();
        assert!(clusters <= previous);
        previous = clusters;
        if step == 6 {
            assert_eq!(result.matrix, [1, 2]);
        }
    }
}

#[test]
fn alpha_boundary_is_independent_of_shape_and_postprocessing() {
    let pixels = [127, 127, 127, 128, 128, 128].map(|alpha| [0, 0, 255, alpha]);
    let palette = [[255, 0, 0], [0, 0, 255], [0, 0, 128]];
    for protect_lines in [false, true] {
        for dither in [false, true] {
            for cleanup in [false, true] {
                let options = ConvertOptions {
                    protect_lines,
                    dither,
                    cleanup,
                    ..outline()
                };
                let result = checked(&pixels, (6, 1), (3, 1), &palette, options);
                assert_eq!(result.matrix, [0, 0, 2]); // 127, 127.5 and 128
                assert_eq!(result.source_cluster_count, Some(1));
                let mixed = [
                    [255, 0, 0, 0],
                    [0, 0, 255, 255],
                    [0, 0, 255, 255],
                    [0, 0, 255, 255],
                ];
                let result = checked(&mixed, (2, 2), (1, 1), &palette, options);
                assert_eq!(result.matrix, [2]);
                assert_eq!(result.source_cluster_count, Some(1));
                let result = checked(&[[255, 0, 0, 0]; 4], (2, 2), (3, 4), &palette, options);
                assert_eq!(result.matrix, [0; 12]);
                assert_eq!(result.source_cluster_count, Some(0));
            }
        }
    }
}

#[test]
fn odd_grid_limits_ties_and_duplicate_hex_follow_snapshot_order() {
    let palette = [[255; 3], [0; 3], [255; 3]];
    let pixels = [gray(0), gray(255)];
    for limit in [ColorLimit::All, ColorLimit::Max(128), ColorLimit::Max(1)] {
        let options = ConvertOptions {
            max_colors: limit,
            protect_lines: false,
            ..outline()
        };
        // The centre of the stretched odd grid is exactly half of each.
        let result = checked(&pixels, (2, 1), (3, 1), &palette, options);
        assert_eq!(result.source_cluster_count, Some(2));
        assert_eq!(
            result.matrix,
            if limit == ColorLimit::Max(1) {
                [1, 1, 1]
            } else {
                [2, 1, 1]
            }
        );
        let tie = checked(&pixels, (2, 1), (1, 1), &palette, options);
        assert_eq!(tie.matrix, [1]);
    }
}

#[test]
fn a_fractional_crop_excludes_pixels_that_touch_only_the_boundary() {
    let pixels = [gray(220), gray(0), gray(255), gray(220)];
    let image = RgbaImage {
        width: 4,
        height: 1,
        rgba: pixels.as_flattened(),
    };
    let crop = CropRegion {
        x: 1.25,
        y: 0.0,
        width: 1.75,
        height: 1.0,
    };
    let result = convert_with_details(
        image,
        crop,
        GridSize {
            width: 2,
            height: 3,
        },
        &[[255; 3], [220; 3], [0; 3]],
        outline(),
    )
    .unwrap();
    assert_eq!(result.source_cluster_count, Some(2));
    assert_eq!(result.matrix, [3, 1, 3, 1, 3, 1]);
}

#[test]
fn enhanced_revote_respects_the_alpha_mask_and_palette_budget() {
    let palette = [[250; 3], [24, 48, 100], [24, 48, 100], [166, 210, 153]];
    let mut pixels = Vec::new();
    for y in 0..32 {
        for x in 0..40 {
            let cell = (x / 8, y / 8);
            let color = if (10..=12).contains(&y) {
                1
            } else if cell == (4, 3) {
                3
            } else {
                0
            };
            let [r, g, b] = palette[color];
            // Mask one entire cell including an otherwise strong dark line.
            pixels.push([r, g, b, if cell == (2, 1) { 127 } else { 255 }]);
        }
    }
    let options = ConvertOptions {
        edge_enhancement: true,
        max_colors: ColorLimit::Max(2),
        protect_lines: false,
        dither: true,
        cleanup: true,
        ..outline()
    };
    let limited = checked(&pixels, (40, 32), (5, 4), &palette, options);
    assert_eq!(&limited.matrix[5..10], &[2, 2, 0, 2, 2]);
    assert!(limited.matrix.iter().all(|&v| v <= 2));
    assert_eq!(limited.source_cluster_count, Some(3));
    let full = checked(
        &pixels,
        (40, 32),
        (5, 4),
        &palette,
        ConvertOptions {
            max_colors: ColorLimit::All,
            cleanup: false,
            ..options
        },
    );
    assert_eq!(&full.matrix[5..10], &[2, 2, 0, 2, 2]);
    assert_eq!(full.matrix[19], 4);
}

#[test]
fn invalid_radii_return_the_conversion_error() {
    let pixels = [gray(128)];
    let image = RgbaImage {
        width: 1,
        height: 1,
        rgba: pixels.as_flattened(),
    };
    let crop = CropRect {
        x: 0,
        y: 0,
        width: 1,
        height: 1,
    };
    let grid = GridSize {
        width: 1,
        height: 1,
    };
    for radius in [f64::NAN, f64::INFINITY, -0.1, 0.019, 0.121] {
        let options = ConvertOptions {
            merge_radius: radius,
            ..outline()
        };
        assert_eq!(
            convert_with_details(image, crop, grid, &[[0; 3]], options),
            Err(ConvertError::InvalidMergeRadius)
        );
    }
}

#[test]
fn upsampling_a_subpixel_crop_never_creates_empty_cells() {
    let pixels = [gray(0), gray(255)];
    let image = RgbaImage {
        width: 2,
        height: 1,
        rgba: pixels.as_flattened(),
    };
    let crop = CropRegion {
        x: 1.5,
        y: 0.5,
        width: f64::EPSILON,
        height: f64::EPSILON,
    };
    let grid = GridSize {
        width: 32,
        height: 3,
    };
    for options in [ConvertOptions::classic(), outline()] {
        let result = convert_with_details(image, crop, grid, &[[0; 3], [255; 3]], options).unwrap();
        assert_eq!(result.matrix, [2; 96]);
    }
}

#[test]
fn impossible_output_size_uses_the_same_error_for_empty_and_opaque_images() {
    for alpha in [0, 255] {
        let pixels = [[0, 0, 0, alpha]];
        let image = RgbaImage {
            width: 1,
            height: 1,
            rgba: pixels.as_flattened(),
        };
        let crop = CropRect {
            x: 0,
            y: 0,
            width: 1,
            height: 1,
        };
        let grid = GridSize {
            width: u32::MAX,
            height: u32::MAX,
        };
        assert_eq!(
            convert_with_details(image, crop, grid, &[[0; 3]], outline()),
            Err(ConvertError::GridTooLarge)
        );
    }
}

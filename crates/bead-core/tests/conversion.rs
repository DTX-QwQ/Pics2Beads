use bead_core::{convert, ColorLimit, ConvertOptions, CropRect, GridSize, RgbaImage};

const RED: [u8; 4] = [255, 0, 0, 255];
const BLUE: [u8; 4] = [0, 0, 255, 255];
const EMPTY: [u8; 4] = [255, 0, 0, 0];
const RED_BLUE: [[u8; 3]; 2] = [[255, 0, 0], [0, 0, 255]];

fn gray(value: u8) -> [u8; 4] {
    [value, value, value, 255]
}

fn run(
    pixels: &[[u8; 4]],
    source: (u32, u32),
    target: (u32, u32),
    palette: &[[u8; 3]],
    options: ConvertOptions,
) -> Vec<u32> {
    convert(
        RgbaImage {
            width: source.0,
            height: source.1,
            rgba: pixels.as_flattened(),
        },
        CropRect {
            x: 0,
            y: 0,
            width: source.0,
            height: source.1,
        },
        GridSize {
            width: target.0,
            height: target.1,
        },
        palette,
        options,
    )
    .unwrap()
}

fn limit(n: usize) -> ConvertOptions {
    ConvertOptions {
        max_colors: ColorLimit::Max(n),
        ..ConvertOptions::classic()
    }
}

#[test]
fn same_grid_cap_is_trimmed_widened_or_preserved_from_source_pixels() {
    // The cap occupies one or two cells in every unrefined matrix. Vary only
    // the subcell ink: a shallow bump, a leftward arc, or a pointed detail.
    let palette = [[200; 3], [160; 3]];
    for span in [1, 2] {
        for (shoulder, pointed) in [(0, false), (7, false), (0, true)] {
            for (vertical, flip) in [(false, false), (true, false), (false, true), (true, true)] {
                let (w, h) = if vertical { (5, 9) } else { (9, 5) };
                let mut pixels = Vec::new();
                let mut original = Vec::new();
                let mut expected = Vec::new();
                for y in 0..h * 16 {
                    for x in 0..w * 16 {
                        let (along, normal) = if vertical { (y, x) } else { (x, y) };
                        let normal = if flip { 79 - normal } else { normal };
                        let (col, row) = (along / 16, normal / 16);
                        let cap = (4..4 + span).contains(&col);
                        let ink = row >= 3
                            || row == 2
                                && (cap
                                    && if pointed {
                                        along % 16 < 9
                                    } else {
                                        normal % 16 >= 7
                                    }
                                    || col == 3 && normal % 16 >= 16 - shoulder);
                        let mut pixel = gray(if ink { 160 } else { 200 });
                        pixel[3] = if col == 0 { 0 } else { 160 };
                        pixels.push(pixel);
                        if x % 16 == 0 && y % 16 == 0 {
                            let bead = |foreground| {
                                if col == 0 {
                                    0
                                } else if foreground {
                                    2
                                } else {
                                    1
                                }
                            };
                            original.push(bead(row >= 3 || row == 2 && cap));
                            expected.push(bead(
                                row >= 3
                                    || row == 2
                                        && (cap && (pointed || shoulder > 0)
                                            || col == 3 && shoulder > 0),
                            ));
                        }
                    }
                }
                for mode in [
                    bead_core::ConversionMode::Classic,
                    bead_core::ConversionMode::ClusterOutline,
                ] {
                    let options = ConvertOptions {
                        mode,
                        protect_lines: false,
                        ..Default::default()
                    };
                    let render = |fix_spurs| {
                        run(
                            &pixels,
                            (w * 16, h * 16),
                            (w, h),
                            &palette,
                            ConvertOptions {
                                fix_spurs,
                                ..options
                            },
                        )
                    };
                    assert_eq!(render(false), original);
                    assert_eq!(render(true), expected, "span={span} shoulder={shoulder} pointed={pointed} vertical={vertical} flip={flip} mode={mode:?}");
                }
            }
        }
    }
}

#[test]
fn classic_edges_join_a_visible_weak_segment_and_keep_real_gaps() {
    let palette = [[255; 3], [20, 48, 100]];
    let mut pixels = [gray(255); 40 * 24];
    for y in 10..13 {
        for x in 0..40 {
            if x / 8 != 2 || y == 11 {
                pixels[y * 40 + x] = [20, 48, 100, 255];
            }
        }
    }
    let render = |pixels: &[[u8; 4]], opts| run(pixels, (40, 24), (5, 3), &palette, opts);
    let off = limit(2);
    assert!(!off.edge_enhancement);
    assert_eq!(render(&pixels, off), [1; 15]);
    let on = ConvertOptions {
        edge_enhancement: true,
        ..off
    };
    let expected = [1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 1, 1, 1, 1, 1];
    assert_eq!(render(&pixels, on), expected);
    let postprocessed = ConvertOptions {
        merge_radius: 0.12,
        protect_lines: false,
        dither: true,
        cleanup: true,
        ..on
    };
    assert_eq!(render(&pixels, postprocessed), expected);
    assert_eq!(
        render(
            &pixels,
            ConvertOptions {
                max_colors: ColorLimit::Max(1),
                ..on
            }
        ),
        [1; 15]
    );

    for x in 16..24 {
        pixels[11 * 40 + x] = gray(255);
    }
    assert_eq!(render(&pixels, on)[7], 1);
    for y in 8..16 {
        pixels[y * 40 + 16..y * 40 + 24].fill(EMPTY);
    }
    assert_eq!(render(&pixels, postprocessed)[7], 0);
}

#[test]
fn classic_keeps_its_area_average_without_directional_contrast() {
    let pixels = [gray(120), gray(140), gray(120), gray(140)];
    let palette = [[120; 3], [130; 3], [140; 3]];
    let opts = ConvertOptions {
        edge_enhancement: true,
        ..limit(3)
    };
    assert_eq!(run(&pixels, (4, 1), (2, 1), &palette, opts), [2, 2]);
}

#[test]
fn red_blue_examples_match_the_pattern_and_bead_counts() {
    let source: Vec<_> = (0..400 * 300)
        .map(|i| if i % 400 < 200 { RED } else { BLUE })
        .collect();
    let grid = run(&source, (400, 300), (52, 39), &RED_BLUE, limit(32));
    let (rows, remainder) = grid.as_chunks::<52>();
    assert!(remainder.is_empty());
    assert_eq!(rows.len(), 39);
    for row in rows {
        assert_eq!(&row[..26], &[1; 26]);
        assert_eq!(&row[26..], &[2; 26]);
    }
    assert_eq!(grid.iter().filter(|&&index| index == 1).count(), 1_014);
    assert_eq!(grid.iter().filter(|&&index| index == 2).count(), 1_014);
    assert_eq!(
        run(
            &[RED, BLUE, EMPTY, BLUE],
            (2, 2),
            (2, 2),
            &RED_BLUE,
            limit(32)
        ),
        [1, 2, 0, 2]
    );
}

#[test]
fn alpha_threshold_is_applied_before_rounding() {
    let pixels = [127, 127, 127, 128, 128, 128].map(|alpha| [0, 0, 255, alpha]);
    // Three pairs average to 127, 127.5, and 128.
    assert_eq!(
        run(
            &pixels,
            (6, 1),
            (3, 1),
            &RED_BLUE,
            ConvertOptions::classic()
        ),
        [0, 0, 2]
    );
}

#[test]
fn transparent_red_contributes_no_color_to_three_blue_pixels() {
    let pixels = [BLUE, BLUE, BLUE, EMPTY];
    assert_eq!(run(&pixels, (2, 2), (1, 1), &RED_BLUE, limit(2)), [2]);
    // These distractors expose a wrong average even when it looks blue.
    let palette = [[64, 0, 191], [0, 0, 255], [0, 0, 191]];
    assert_eq!(run(&pixels, (2, 2), (1, 1), &palette, limit(3)), [2]);
}

#[test]
fn cropped_area_is_weighted_at_fractional_pixel_boundaries() {
    let mut pixels = [[0, 255, 0, 255]; 20];
    pixels[6..9].copy_from_slice(&[gray(0), gray(255), gray(255)]);
    pixels[11..14].copy_from_slice(&[gray(255), gray(0), gray(0)]);
    let palette = [[0; 3], [85; 3], [128; 3], [170; 3], [255; 3], [0, 255, 0]];
    let grid = convert(
        RgbaImage {
            width: 5,
            height: 4,
            rgba: pixels.as_flattened(),
        },
        CropRect {
            x: 1,
            y: 1,
            width: 3,
            height: 2,
        },
        GridSize {
            width: 2,
            height: 3,
        },
        &palette,
        ConvertOptions::classic(),
    )
    .unwrap();
    assert_eq!(grid, [2, 5, 3, 3, 4, 1]);
}

#[test]
fn perceptual_distance_and_original_indices_determine_the_match() {
    let palette = [[0; 3], [255; 3], [255; 3]];
    // Gray 110 is closer to black in sRGB, and to white in OKLab.
    assert_eq!(
        run(&[gray(110), gray(255)], (2, 1), (2, 1), &palette, limit(9)),
        [2, 2]
    );
}

#[test]
fn one_color_keeps_the_dominant_last_entry_and_breaks_ties_by_palette_order() {
    let convert_row = |row: &[[u8; 4]]| {
        let size = (row.len() as u32, 1);
        run(row, size, size, &RED_BLUE, limit(1))
    };
    assert_eq!(convert_row(&[RED, BLUE, EMPTY, BLUE]), [2, 2, 0, 2]);
    assert_eq!(convert_row(&[BLUE, RED, EMPTY]), [1, 1, 0]);
}

#[test]
fn limiting_uses_hit_count_times_squared_distance() {
    // After black wins on hits, mid-gray wins the weighted score. The most
    // frequent remaining color is dark gray, and the farthest is white.
    let palette = [[50; 3], [255; 3], [128; 3], [0; 3]];
    let mut pixels = vec![gray(0); 9];
    pixels.extend([gray(50); 8]);
    pixels.extend([gray(128); 4]);
    pixels.push(gray(255));
    let grid = run(&pixels, (22, 1), (22, 1), &palette, limit(2));
    assert_eq!(&grid[..9], &[4; 9]);
    assert_eq!(&grid[9..], &[3; 13]);
}

#[test]
fn all_and_oversized_limits_keep_only_the_actual_hits() {
    let palette = [[0; 3], RED_BLUE[1], [255; 3], RED_BLUE[0]];
    for cap in [ColorLimit::All, ColorLimit::Max(128)] {
        let options = ConvertOptions {
            max_colors: cap,
            ..ConvertOptions::classic()
        };
        assert_eq!(
            run(&[RED, BLUE, RED], (3, 1), (3, 1), &palette, options),
            [4, 2, 4]
        );
    }
}

#[test]
fn default_color_budget_is_32() {
    let palette: Vec<_> = (0..40).map(|i| [i * 6; 3]).collect();
    let pixels: Vec<_> = palette.iter().map(|rgb| gray(rgb[0])).collect();
    let mut used = run(
        &pixels,
        (40, 1),
        (40, 1),
        &palette,
        ConvertOptions::classic(),
    );
    used.sort_unstable();
    used.dedup();
    assert_eq!(used.len(), 32);
    assert!(!used.contains(&0));
}

#[test]
fn dithering_changes_later_cells_and_stops_at_empty_cells() {
    let palette = [[0; 3], [255; 3]];
    let pixels = [gray(96), EMPTY, gray(96), gray(96), gray(255)];
    let convert_row = |options| run(&pixels, (5, 1), (5, 1), &palette, options);
    assert_eq!(convert_row(ConvertOptions::classic()), [1, 0, 1, 1, 2]);
    let options = ConvertOptions {
        dither: true,
        ..ConvertOptions::classic()
    };
    assert_eq!(convert_row(options), [1, 0, 1, 2, 2]);
}

#[test]
fn cleanup_uses_one_snapshot_and_preserves_transparent_outline() {
    let green = [0, 255, 0, 255];
    let palette = [RED_BLUE[0], RED_BLUE[1], [0, 255, 0]];
    let pixels = [BLUE, green, BLUE, RED, EMPTY, EMPTY];
    let convert_grid = |options| run(&pixels, (3, 2), (3, 2), &palette, options);
    assert_eq!(convert_grid(ConvertOptions::classic()), [2, 3, 2, 1, 0, 0]);
    let options = ConvertOptions {
        cleanup: true,
        ..ConvertOptions::classic()
    };
    // Red initially has one blue and one green neighbor. Reading the changed
    // top row instead would incorrectly replace it with blue in the same pass.
    assert_eq!(convert_grid(options), [2, 2, 2, 1, 0, 0]);
}

#[test]
fn both_optimizations_preserve_empty_cells_and_repeat_exactly() {
    let palette = [[0; 3], [96; 3], [180; 3], [255; 3]];
    let pixels = [
        EMPTY,
        gray(0),
        gray(96),
        gray(180),
        gray(255),
        gray(0),
        gray(96),
        EMPTY,
        gray(180),
        gray(255),
    ];
    for dither in [false, true] {
        for cleanup in [false, true] {
            let options = || ConvertOptions {
                dither,
                cleanup,
                ..limit(2)
            };
            let first = run(&pixels, (5, 2), (5, 2), &palette, options());
            assert_eq!(first, run(&pixels, (5, 2), (5, 2), &palette, options()));
            // All four swatches hit twice. Black wins the first tie, white is
            // farthest from it, and both retain their original indices.
            for (&index, pixel) in first.iter().zip(pixels) {
                if pixel == EMPTY {
                    assert_eq!(index, 0);
                } else {
                    assert!(matches!(index, 1 | 4));
                }
            }
            assert_eq!(
                run(&[EMPTY; 3], (3, 1), (4, 2), &palette, options()),
                [0; 8]
            );
        }
    }
}

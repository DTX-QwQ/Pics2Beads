use bead_core::{
    convert_with_available, ColorLimit, ConversionMode, ConvertOptions, CropRegion, GridSize,
    RgbaImage,
};

const MODES: [ConversionMode; 2] = [ConversionMode::Classic, ConversionMode::ClusterOutline];
const WHITE: [u8; 4] = [255; 4];
const BLACK: [u8; 4] = [0, 0, 0, 255];

fn render(
    n: u32,
    grid: u32,
    options: ConvertOptions,
    paint: impl Fn(u32, u32) -> [u8; 4],
) -> Vec<u32> {
    let mut pixels = vec![];
    for y in 0..n {
        for x in 0..n {
            pixels.extend(paint(x, y));
        }
    }
    let image = RgbaImage {
        width: n,
        height: n,
        rgba: &pixels,
    };
    let crop = CropRegion {
        x: 0.,
        y: 0.,
        width: n.into(),
        height: n.into(),
    };
    let size = GridSize {
        width: grid,
        height: grid,
    };
    let palette = [[240, 20, 60], [0; 3], [255; 3], [255; 3]];
    let run = || {
        convert_with_available(image, crop, size, &palette, &[4, 3, 2], options)
            .unwrap()
            .matrix
    };
    let matrix = run();
    assert_eq!(matrix, run());
    assert!(matrix.iter().all(|v| matches!(v, 0 | 2 | 3)));
    matrix
}

#[test]
fn four_way_highlight_has_one_owner_while_equal_disconnected_ink_has_none() {
    for mode in MODES {
        for stacked in [false, true] {
            for filters in [false, true] {
                let options = ConvertOptions {
                    mode,
                    protect_lines: stacked,
                    edge_enhancement: stacked,
                    rot_sprite_contour: stacked,
                    dither: filters,
                    cleanup: filters,
                    fix_spurs: filters,
                    ..Default::default()
                };
                let dot = |x, y| {
                    if (14..18).contains(&x) && (14..18).contains(&y) {
                        WHITE
                    } else {
                        BLACK
                    }
                };
                assert_eq!(render(32, 4, options, dot), [2; 16]);
                let points = ConvertOptions {
                    rot_sprite_points: true,
                    ..options
                };
                let mut expected = [2; 16];
                expected[5] = 3;
                assert_eq!(render(32, 4, points, dot), expected, "{points:?}");
                for radius in [3, 4] {
                    let square = |x, y| {
                        if (16 - radius..16 + radius).contains(&x)
                            && (16 - radius..16 + radius).contains(&y)
                        {
                            WHITE
                        } else {
                            BLACK
                        }
                    };
                    assert_eq!(
                        render(32, 4, points, square),
                        expected,
                        "radius {radius}, {points:?}"
                    );
                }
                for start in [9, 12, 15] {
                    let dot = |x, y| {
                        if (start..start + 4).contains(&x) && (start..start + 4).contains(&y) {
                            WHITE
                        } else {
                            BLACK
                        }
                    };
                    let m = render(32, 4, points, dot);
                    assert_eq!(
                        m.iter().filter(|&&v| v == 3).count(),
                        1,
                        "{start}, {points:?}, {m:?}"
                    );
                    assert_eq!(m[if start == 15 { 10 } else { 5 }], 3);
                }
                let noise = |x, y| {
                    if x % 8 == 4 && y % 8 == 4 {
                        WHITE
                    } else {
                        BLACK
                    }
                };
                assert_eq!(render(32, 4, points, noise), [2; 16]);
                let flecks = |x, y| {
                    if (8..16).contains(&x) && (8..16).contains(&y) && x % 2 == 0 && y % 2 == 0 {
                        WHITE
                    } else {
                        BLACK
                    }
                };
                assert_eq!(render(32, 4, points, flecks), [2; 16]);
                // A pre-existing one-bead catchlight needs protection, not a second bead.
                let existing = |x, y| {
                    if x / 8 == 1 && y / 8 == 1 {
                        WHITE
                    } else {
                        BLACK
                    }
                };
                assert_eq!(render(32, 4, points, existing), expected);
                assert_eq!(
                    render(
                        32,
                        4,
                        ConvertOptions {
                            max_colors: ColorLimit::Max(1),
                            ..points
                        },
                        dot
                    ),
                    [2; 16]
                );
            }
        }
    }
}

#[test]
fn real_gaps_parallel_tracks_and_a_turn_survive_without_doubling() {
    for mode in MODES {
        for mirror in [false, true] {
            let options = ConvertOptions {
                mode,
                protect_lines: false,
                rot_sprite_contour: true,
                ..Default::default()
            };
            let paint = |x: u32, y: u32| {
                let x = if mirror { 55 - x } else { x };
                let bend = (x <= 27 && y == 27) || (x == 27 && y >= 27);
                let parallel = y == 11 || (y == 3 && !(24..32).contains(&x));
                if bend || parallel {
                    BLACK
                } else {
                    WHITE
                }
            };
            let baseline = render(
                56,
                7,
                ConvertOptions {
                    rot_sprite_contour: false,
                    ..options
                },
                paint,
            );
            assert!(!baseline.contains(&2));
            let m = render(56, 7, options, paint);
            for y in 0..7 {
                for x in 0..7 {
                    let xx = if mirror { 6 - x } else { x };
                    let ink =
                        (xx <= 3 && y == 3) || (xx == 3 && y >= 3) || y == 1 || (y == 0 && xx != 3);
                    assert_eq!(m[7 * y + x], if ink { 2 } else { 3 }, "{m:?} at ({x},{y})");
                }
            }
        }
    }
}

#[test]
fn diagonal_keeps_one_track_and_a_break_within_a_cell_is_real() {
    for mode in MODES {
        let options = ConvertOptions {
            mode,
            protect_lines: false,
            rot_sprite_contour: true,
            ..Default::default()
        };
        for offset in [0, 4] {
            for mirror in [false, true] {
                for broken in [false, true] {
                    let m = render(48, 6, options, |x, y| {
                        let x = if mirror { 47 - x } else { x };
                        if y == x + offset && !(broken && x == 19) {
                            BLACK
                        } else {
                            WHITE
                        }
                    });
                    for y in 0..6 {
                        for x in 0..6 {
                            let col = if mirror { 5 - x } else { x };
                            let ink =
                                col == y && !(broken && col == 2) && !(offset == 4 && col == 5);
                            assert_eq!(
                                m[y * 6 + x],
                                if ink { 2 } else { 3 },
                                "offset {offset}, {broken}, {m:?}, ({x},{y})"
                            );
                        }
                    }
                }
            }
        }
    }
}

#[test]
fn magnification_uses_source_neighbors_even_in_single_color_cells() {
    for mode in MODES {
        for grid in [32, 52] {
            let options = ConvertOptions {
                mode,
                protect_lines: false,
                ..Default::default()
            };
            let pixels = |x: u32, y: u32| match (x, y) {
                (3, 12) => [0; 4],
                (9, 4) => BLACK,
                _ if x == y => BLACK,
                _ => WHITE,
            };
            let plain = render(16, grid, options, pixels);
            let smooth = render(
                16,
                grid,
                ConvertOptions {
                    rot_sprite_contour: true,
                    ..options
                },
                pixels,
            );
            assert!(smooth.contains(&0));
            assert!(smooth
                .iter()
                .zip(&plain)
                .all(|(&a, &b)| (a == 0) == (b == 0)));
            assert!(
                smooth.iter().filter(|&&v| v == 2).count()
                    > plain.iter().filter(|&&v| v == 2).count()
            );
            if grid == 32 {
                assert_eq!(plain[9 * 32 + 10], 3);
                assert_eq!(smooth[9 * 32 + 10], 2);
                assert_eq!(smooth[8 * 32 + 10], 3);
                assert_eq!(smooth[8 * 32 + 18], 2);
            }
        }
    }
}

#[test]
fn fractional_crops_match_the_original_alpha_cutoff_and_exclusions() {
    let pixels = [127, 127, 128, 128, 255, 255, 0, 0].map(|a| [255, 255, 255, a]);
    for mode in MODES {
        for max_colors in [ColorLimit::Max(1), ColorLimit::All] {
            let run = |on| {
                convert_with_available(
                    RgbaImage {
                        width: 8,
                        height: 1,
                        rgba: pixels.as_flattened(),
                    },
                    CropRegion {
                        x: 0.25,
                        y: 0.1,
                        width: 7.5,
                        height: 0.7,
                    },
                    GridSize {
                        width: 4,
                        height: 1,
                    },
                    &[[0; 3], [255; 3], [200; 3]],
                    &[3, 1],
                    ConvertOptions {
                        mode,
                        max_colors,
                        rot_sprite_contour: on,
                        rot_sprite_points: on,
                        ..Default::default()
                    },
                )
                .unwrap()
                .matrix
            };
            assert_eq!(run(true), run(false));
            assert_eq!(run(true), [0, 3, 3, 0]);
        }
    }
}

#[test]
fn weak_gradients_and_flat_areas_are_unchanged_even_with_a_coarse_palette() {
    let pixels = (0..32)
        .flat_map(|_| {
            (0..32).map(|x| {
                let v = 92 + x;
                [v, v, v, 255]
            })
        })
        .collect::<Vec<_>>();
    for mode in MODES {
        let run = |on| {
            convert_with_available(
                RgbaImage {
                    width: 32,
                    height: 32,
                    rgba: pixels.as_flattened(),
                },
                CropRegion {
                    x: 0.5,
                    y: 0.25,
                    width: 31.,
                    height: 31.5,
                },
                GridSize {
                    width: 7,
                    height: 5,
                },
                &[[64; 3], [160; 3]],
                &[1, 2],
                ConvertOptions {
                    mode,
                    protect_lines: false,
                    rot_sprite_contour: on,
                    rot_sprite_points: on,
                    ..Default::default()
                },
            )
            .unwrap()
            .matrix
        };
        assert_eq!(run(true), run(false));
    }
}

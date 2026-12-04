use bead_core::{
    convert, ColorLimit, ConversionMode, ConvertOptions, CropRect, GridSize, RgbaImage,
};

const MONO: [[u8; 3]; 3] = [[255; 3], [128; 3], [0; 3]];

fn run(
    width: usize,
    scale: usize,
    palette: &[[u8; 3]],
    options: ConvertOptions,
    paint: impl Fn(usize, usize) -> usize,
) -> Vec<u32> {
    let mut pixels = Vec::new();
    for y in 0..width {
        for x in 0..width {
            pixels.extend_from_slice(&palette[paint(x, y)]);
            pixels.push(255);
        }
    }
    let n = width as u32;
    let target = (width / scale) as u32;
    let render = || {
        convert(
            RgbaImage {
                width: n,
                height: n,
                rgba: &pixels,
            },
            CropRect {
                x: 0,
                y: 0,
                width: n,
                height: n,
            },
            GridSize {
                width: target,
                height: target,
            },
            palette,
            options,
        )
        .unwrap()
    };
    let grid = render();
    assert_eq!(grid, render());
    assert_eq!(grid.len(), (target * target) as usize);
    let mut counts = vec![0; palette.len()];
    for &color in &grid {
        assert!((1..=palette.len() as u32).contains(&color));
        counts[color as usize - 1] += 1_usize;
    }
    assert_eq!(counts.iter().sum::<usize>(), grid.len());
    if let ColorLimit::Max(k) = options.max_colors {
        assert!(counts.iter().filter(|&&v| v > 0).count() <= k);
    }
    grid
}

fn outline(protect_lines: bool) -> ConvertOptions {
    ConvertOptions {
        mode: ConversionMode::ClusterOutline,
        protect_lines,
        ..Default::default()
    }
}

#[test]
fn quarter_cell_stroke_survives_for_black_and_blue_inks() {
    let blue = [[186, 220, 250], [132, 171, 206], [25, 66, 125]];
    for palette in [&MONO, &blue] {
        let line = |_: usize, y: usize| if (10..=11).contains(&y) { 2 } else { 0 };
        assert_eq!(run(32, 8, palette, outline(false), line), [1; 16]);
        let mut expected = [1; 16];
        expected[4..8].fill(3);
        assert_eq!(run(32, 8, palette, outline(true), line), expected);
    }
}

#[test]
fn an_eighth_cell_line_requires_continuation_but_never_crosses_a_blank_cell() {
    let paint = |x, y| usize::from(y == 11 && !(32..40).contains(&x)) * 2;
    let grid = run(64, 8, &MONO, outline(true), paint);
    assert_eq!(grid[8 + 2], 3);
    assert_eq!(grid[8 + 4], 1);
    assert_eq!(grid[8 + 6], 3);
    assert_eq!(run(64, 8, &MONO, outline(false), paint), [1; 64]);
}

#[test]
fn a_compact_accent_on_a_uniform_fill_has_one_owner_and_specks_stay_out() {
    for (start, end) in [(10, 14), (12, 20)] {
        let mark = |x, y| usize::from((start..end).contains(&x) && (10..14).contains(&y)) * 2;
        let mut expected = [1; 16];
        expected[5] = 3;
        assert_eq!(run(32, 8, &MONO, outline(true), mark), expected);
        assert_eq!(run(32, 8, &MONO, outline(false), mark), [1; 16]);
    }
    let flecks = |x: usize, y: usize| {
        usize::from(x / 8 == 1 && y / 8 == 1 && x.is_multiple_of(2) && y.is_multiple_of(2)) * 2
    };
    assert_eq!(run(32, 8, &MONO, outline(true), flecks), [1; 16]);
}

#[test]
fn straddled_stroke_uses_top_row_and_respects_an_ordinary_winner() {
    for (start, end) in [(14, 17), (9, 17)] {
        let mut expected = [1; 16];
        expected[4..8].fill(3);
        assert_eq!(
            run(32, 8, &MONO, outline(true), |_, y| {
                if (start..=end).contains(&y) {
                    2
                } else {
                    0
                }
            }),
            expected
        );
    }
}

#[test]
fn diagonal_keeps_an_eight_connected_chain_across_the_image() {
    let grid = run(64, 8, &MONO, outline(true), |x, y| {
        if x.abs_diff(y) <= 1 {
            2
        } else {
            0
        }
    });
    for y in 0..8 {
        for x in 0..8 {
            assert_eq!(grid[y * 8 + x], if x == y { 3 } else { 1 }, "({x},{y})");
        }
    }
}

#[test]
fn antialias_gray_between_black_and_white_stays_a_minority() {
    let paint = |_: usize, y: usize| match y {
        0..=12 => 2,
        13..=14 => 1,
        _ => 0,
    };
    let ordinary = run(32, 8, &MONO, outline(false), paint);
    assert!(!ordinary.contains(&2));
    assert_eq!(run(32, 8, &MONO, outline(true), paint), ordinary);
}

#[test]
fn a_detached_parallel_stroke_does_not_suppress_its_neighbor() {
    let mut expected = [1; 16];
    expected[4..12].fill(3);
    assert_eq!(
        run(32, 8, &MONO, outline(true), |_, y| {
            if matches!(y, 8 | 9 | 22 | 23) {
                2
            } else {
                0
            }
        }),
        expected
    );
}

#[test]
fn postprocessing_keeps_the_stroke_and_an_isolated_highlight() {
    let paint = |x: usize, y: usize| {
        if (10..=11).contains(&y) || (x < 8 && (24..32).contains(&y)) {
            2
        } else {
            0
        }
    };
    let baseline = run(32, 8, &MONO, outline(true), paint);
    assert_eq!(&baseline[4..8], &[3; 4]);
    assert_eq!(baseline[12], 3);
    let options = ConvertOptions {
        dither: true,
        cleanup: true,
        ..outline(true)
    };
    assert_eq!(run(32, 8, &MONO, options, paint), baseline);
}

#[test]
fn directional_votes_keep_thick_segments_and_bridge_only_supported_one_cell_gaps() {
    let palette = [[241, 245, 250], [45, 71, 167]];
    for transpose in [false, true] {
        for protect_lines in [false, true] {
            let options = ConvertOptions {
                edge_enhancement: true,
                dither: true,
                cleanup: true,
                ..outline(protect_lines)
            };
            for (middle, connected) in [(0, false), (1, true), (2, false)] {
                let paint = |x, y| {
                    let (u, v) = if transpose { (y, x) } else { (x, y) };
                    let ink = if (16..24).contains(&u) {
                        match middle {
                            1 => v == 11,
                            2 => (10..=12).contains(&v) && !(18..=21).contains(&u),
                            _ => false,
                        }
                    } else {
                        (10..=12).contains(&v)
                    };
                    usize::from(ink)
                };
                let matrix = run(40, 8, &palette, options, paint);
                for y in 0..5 {
                    for x in 0..5 {
                        let (u, v) = if transpose { (y, x) } else { (x, y) };
                        assert_eq!(matrix[y*5+x], 1 + u32::from(v==1 && (u!=2 || connected)), "({x},{y}), middle {middle}, protect_lines {protect_lines}, transpose {transpose}");
                    }
                }
                if middle == 1 && !protect_lines {
                    assert_eq!(run(40, 8, &palette, outline(false), paint), [1; 25]);
                    assert_eq!(
                        run(
                            40,
                            8,
                            &palette,
                            ConvertOptions {
                                max_colors: ColorLimit::Max(1),
                                ..options
                            },
                            paint
                        ),
                        [1; 25]
                    );
                }
            }
        }
    }
}

#[test]
fn diagonal_weak_segment_and_anti_alias_transition_are_distinguished() {
    let options = ConvertOptions {
        edge_enhancement: true,
        ..outline(false)
    };
    for mirror in [false, true] {
        let matrix = run(40, 8, &MONO, options, |x, y| {
            let x = if mirror { 39 - x } else { x };
            let half_width = usize::from(!(16..24).contains(&x));
            if x.abs_diff(y) <= half_width {
                2
            } else {
                0
            }
        });
        for y in 0..5 {
            for x in 0..5 {
                assert_eq!(
                    matrix[y * 5 + x],
                    if (if mirror { 4 - x } else { x }) == y {
                        3
                    } else {
                        1
                    }
                );
            }
        }
    }
    let paint = |_: usize, y| match y {
        0..=12 => 2,
        13..=14 => 1,
        _ => 0,
    };
    assert_eq!(
        run(32, 8, &MONO, options, paint),
        run(32, 8, &MONO, outline(false), paint)
    );
}

#[test]
fn half_cell_diagonals_keep_one_track_and_preserve_parallel_strokes_and_gaps() {
    let options = ConvertOptions {
        edge_enhancement: true,
        ..outline(false)
    };
    for mirror in [false, true] {
        for (parallel, gap) in [(false, false), (true, false), (false, true)] {
            let matrix = run(48, 8, &MONO, options, |x, y| {
                let x = if mirror { 47 - x } else { x };
                let delta = y as i32 - x as i32;
                if ((delta - 4).abs() <= 1 && !(gap && (16..24).contains(&x)))
                    || parallel && (delta - 20).abs() <= 1
                {
                    2
                } else {
                    0
                }
            });
            for y in 0..6 {
                for x in 0..6 {
                    let col = if mirror { 5 - x } else { x };
                    let ink = (y == col && !(gap && col == 2)) || parallel && y == col + 2;
                    assert_eq!(
                        matrix[y * 6 + x],
                        if ink { 3 } else { 1 },
                        "{matrix:?}, ({x},{y}), mirror={mirror}, parallel={parallel}, gap={gap}"
                    );
                }
            }
        }
    }
}

#[test]
fn split_horizontal_and_vertical_ridges_keep_one_row_or_column() {
    let options = ConvertOptions {
        edge_enhancement: true,
        ..outline(false)
    };
    for (start, end) in [(14, 17), (15, 16)] {
        for transpose in [false, true] {
            let matrix = run(48, 8, &MONO, options, |x, y| {
                let v = if transpose { x } else { y };
                if (start..=end).contains(&v) {
                    2
                } else {
                    0
                }
            });
            for y in 0..6 {
                for x in 0..6 {
                    let v = if transpose { x } else { y };
                    assert_eq!(
                        matrix[y * 6 + x],
                        if v == 1 { 3 } else { 1 },
                        "{matrix:?}, ({x},{y}), {start}..={end}, transpose={transpose}"
                    );
                }
            }
        }
    }
}

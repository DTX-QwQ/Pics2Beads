//! Refine short protrusions on otherwise continuous two-color boundaries.

use crate::quantize::{distance_squared, to_oklab, Lab};
use crate::sampling::scaled_overlaps;
use crate::{CropRegion, GridSize, RgbaImage};

struct Source<'a> {
    image: RgbaImage<'a>,
    crop: CropRegion,
    grid: GridSize,
    palette: Vec<Lab>,
}

impl Source<'_> {
    // Measure both halves along the outward normal. A thin mark reaching the
    // outer half is different from the same area brushing against the base.
    fn halves(&self, i: usize, vertical_edge: bool, ink: u32, fill: u32) -> [f64; 2] {
        let width = self.grid.width as usize;
        let crop = self.crop;
        let x0 = crop.x.floor() as usize;
        let y0 = crop.y.floor() as usize;
        let nx = (crop.x + crop.width).ceil() as usize - x0;
        let ny = (crop.y + crop.height).ceil() as usize - y0;
        let fg = self.palette[ink as usize - 1];
        let bg = self.palette[fill as usize - 1];
        std::array::from_fn(|half| {
            let (fx, fy) = if vertical_edge { (2, 1) } else { (1, 2) };
            let col = (i % width) as u64 * fx + if vertical_edge { half as u64 } else { 0 };
            let row = (i / width) as u64 * fy + if vertical_edge { 0 } else { half as u64 };
            let xs = scaled_overlaps(
                crop.x.fract(),
                crop.width,
                f64::from(self.grid.width) * fx as f64,
                col,
                nx,
            );
            let ys = scaled_overlaps(
                crop.y.fract(),
                crop.height,
                f64::from(self.grid.height) * fy as f64,
                row,
                ny,
            );
            let mut support = 0.0;
            let mut visible_weight = 0.0;
            for (y, h) in ys {
                for (x, w) in xs.clone() {
                    let p = ((y0 + y) * self.image.width as usize + x0 + x) * 4;
                    let [r, g, b, a] = self.image.rgba[p..p + 4].try_into().unwrap();
                    if a != 0 {
                        let weight = w * h * f64::from(a);
                        visible_weight += weight;
                        let lab = to_oklab([r, g, b].map(f64::from));
                        if distance_squared(lab, fg) < distance_squared(lab, bg) {
                            support += weight;
                        }
                    }
                }
            }
            // A half with no visible evidence is unknown.
            if visible_weight > 0.0 {
                support / visible_weight
            } else {
                f64::NAN
            }
        })
    }
}

fn adjust_cap(
    cells: impl Iterator<Item = usize> + Clone,
    shoulders: [Option<usize>; 2],
    (ink, fill): (u32, u32),
    far: usize,
    halves: impl Fn(usize) -> [f64; 2],
    edits: &mut Vec<(usize, u32)>,
) {
    let mut peak: f64 = 0.0;
    let mut reaches_tip = false;
    for cell in cells.clone() {
        let support = halves(cell);
        if !support.iter().all(|v| v.is_finite()) {
            return;
        }
        peak = peak.max((support[0] + support[1]) * 0.5);
        reaches_tip |= support[far] >= 0.12 && support[far] >= support[1 - far] * 0.55;
    }
    // A broad arc needs ink in both the cap and the base-facing half
    // of the adjacent cell. An unrelated outer mark cannot widen it.
    let mut widened = false;
    if peak >= 0.48 {
        for shoulder in shoulders.into_iter().flatten() {
            let support = halves(shoulder);
            if support[1 - far] >= 0.48 && (support[0] + support[1]) * 0.5 >= 0.34 {
                edits.push((shoulder, ink));
                widened = true;
            }
        }
    }
    if !widened && !reaches_tip && peak < 0.60 {
        edits.extend(cells.map(|cell| (cell, fill)));
    }
}

pub(super) fn refine(
    matrix: &mut [u32],
    image: RgbaImage<'_>,
    crop: CropRegion,
    grid: GridSize,
    palette: &[[u8; 3]],
    protected: impl Fn(usize) -> bool,
) {
    let (w, h) = (grid.width as usize, grid.height as usize);
    if w < 3 || h < 3 || palette.len() < 2 {
        return;
    }
    let source = Source {
        image,
        crop,
        grid,
        palette: palette
            .iter()
            .map(|rgb| to_oklab(rgb.map(f64::from)))
            .collect(),
    };
    let mut edits = Vec::new();
    for vertical in [false, true] {
        let (length, lines, step, across) = if vertical { (h, w, w, 1) } else { (w, h, 1, w) };
        for line in 1..lines - 1 {
            for pos in 1..length - 1 {
                let first = line * across + pos * step;
                let ink = matrix[first];
                let fill = matrix[first - step];
                if ink == 0 || fill == 0 || ink == fill {
                    continue;
                }
                let span = if matrix[first + step] == ink { 2 } else { 1 };
                if pos + span >= length || matrix[first + span * step] != fill {
                    continue;
                }
                let left = first - step;
                let right = first + span * step;
                // Each cap must have a continuous base and a clear outer row,
                // including both shoulders. This excludes diagonal lines, free
                // ends, junctions, third colors and the transparency mask.
                for outward_positive in [false, true] {
                    let (base, outer) = if outward_positive {
                        (left - across, left + across)
                    } else {
                        (left + across, left - across)
                    };
                    if !(0..span + 2)
                        .all(|j| matrix[base + j * step] == ink && matrix[outer + j * step] == fill)
                    {
                        continue;
                    }
                    let clear_left = pos >= 2
                        && matrix[left - step] == fill
                        && (pos == 2 || matrix[left - 2 * step] != ink);
                    let remaining = length - 1 - pos - span;
                    let clear_right = remaining >= 1
                        && matrix[right + step] == fill
                        && (remaining == 1 || matrix[right + 2 * step] != ink);
                    adjust_cap(
                        (0..span).map(|j| first + j * step),
                        [clear_left.then_some(left), clear_right.then_some(right)],
                        (ink, fill),
                        usize::from(outward_positive),
                        |cell| source.halves(cell, vertical, ink, fill),
                        &mut edits,
                    );
                }
            }
        }
    }
    // All decisions use the original matrix. Conflicting recommendations at
    // an intersection leave that cell as drawn.
    edits.sort_unstable();
    for group in edits.chunk_by(|a, b| a.0 == b.0) {
        let (cell, color) = group[0];
        if !protected(cell) && group.last().unwrap().1 == color {
            matrix[cell] = color;
        }
    }
}

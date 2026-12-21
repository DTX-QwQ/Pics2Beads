use super::{distance_squared, tied, ColorVote, Field, Label, LabelRows};

pub(super) const SUB: usize = 8;
pub(super) const MIN_INK: f64 = 1.0 / SUB as f64;
pub(super) const SIDE: usize = 3 * SUB;
type Point = (i32, i32);
type Lab = [f64; 3];
pub(super) const DIRECTIONS: [Point; 4] = [(1, 0), (0, 1), (1, 1), (1, -1)];

fn move_by(p: Point, d: Point, n: i32) -> Point {
    (p.0 + n * d.0, p.1 + n * d.1)
}

fn tile(p: Point) -> (usize, usize) {
    (p.0 as usize / SUB, p.1 as usize / SUB)
}

fn offset(p: Point) -> usize {
    p.1 as usize * SIDE + p.0 as usize
}

pub(super) struct Patch {
    labels: [Label; SIDE * SIDE],
    x_range: std::ops::Range<i32>,
    y_range: std::ops::Range<i32>,
}

#[derive(Clone, Copy, Default)]
struct Segment {
    tiles: u16,
    span: f64,
    direction: usize,
    contrast: f64,
}

impl Patch {
    pub fn from_band(band: &LabelRows, height: usize, x: usize, y: usize) -> Self {
        let left = usize::from(x == 0) * SUB;
        let right = SIDE - usize::from(x + 1 == band.width) * SUB;
        let top = usize::from(y == 0) * SUB;
        let bottom = SIDE - usize::from(y + 1 == height) * SUB;
        let mut patch = Self {
            labels: [Label::default(); SIDE * SIDE],
            x_range: left as i32..right as i32,
            y_range: top as i32..bottom as i32,
        };
        for py in top..bottom {
            let row = &band.rows[(y + py / SUB - 1) % 3];
            let src = (py % SUB * band.width + x.saturating_sub(1)) * SUB;
            let dst = py * SIDE + left;
            patch.labels[dst..dst + right - left].copy_from_slice(&row[src..src + right - left]);
        }
        patch
    }

    pub(super) fn get(&self, p: Point) -> Option<Label> {
        (self.x_range.contains(&p.0) && self.y_range.contains(&p.1)).then(|| self.labels[offset(p)])
    }

    /// Image boundaries provide no evidence. A transparent *sample* is a valid side.
    fn other_side(&self, p: Point, normal: Point, color: u32) -> Option<Label> {
        let squared_step = normal.0 * normal.0 + normal.1 * normal.1;
        for n in 1..=6 {
            if n * n * squared_step > 36 {
                break;
            }
            let label = self.get(move_by(p, normal, n))?;
            if label.color != color {
                return Some(label);
            }
        }
        None
    }

    fn contrast(&self, anchor: Point, direction: Point, labs: &[Lab], color: u32) -> Option<f64> {
        let normal = (-direction.1, direction.0);
        let a = self.other_side(anchor, normal, color)?;
        let b = self.other_side(anchor, (-normal.0, -normal.1), color)?;
        let ink = labs[self.labels[offset(anchor)].cluster];
        let contrast = [a, b]
            .into_iter()
            .filter(|l| l.color != 0)
            .map(|l| distance_squared(ink, labs[l.cluster]))
            .fold(0.0, f64::max);
        if contrast < 0.10_f64.powi(2) {
            return None;
        }
        if a.color != 0
            && b.color != 0
            && a.cluster != b.cluster
            && transition(ink, labs[a.cluster], labs[b.cluster])
        {
            return None;
        }
        Some(contrast.sqrt())
    }

    /// Follow an eight-connected run within one subcell of its axis. At each
    /// step, a reachable site may also reach its immediately adjacent sites
    /// in the same slice. This accepts a raster staircase or a slight bend,
    /// without measuring the bounding box of a whole connected illustration.
    fn extension(&self, anchor: Point, d: Point, color: u32) -> (f64, bool) {
        let lateral = if d.0 == 0 { (1, 0) } else { (0, 1) };
        let mut previous = [false, true, false];
        let mut farthest = 0.0_f64;
        let mut crosses = false;
        let norm = f64::from(d.0 * d.0 + d.1 * d.1).sqrt();
        for step in 1..SIDE as i32 {
            let center = move_by(anchor, d, step);
            let mut valid = [false; 3];
            let mut reached = [false; 3];
            for k in 0..3 {
                let p = move_by(center, lateral, k as i32 - 1);
                valid[k] = self.get(p).is_some_and(|v| v.color == color);
                if !valid[k] {
                    continue;
                }
                reached[k] = previous.iter().enumerate().any(|(j, &prev)| {
                    let drift = k as i32 - j as i32;
                    prev && (d.0 + drift * lateral.0).abs() <= 1
                        && (d.1 + drift * lateral.1).abs() <= 1
                });
            }
            if !reached.iter().any(|&v| v) {
                break;
            }
            if valid[1] && (reached[0] || reached[2]) {
                reached[1] = true;
            }
            if reached[1] {
                reached[0] = valid[0];
                reached[2] = valid[2];
            }
            for (k, &hit) in reached.iter().enumerate() {
                if hit {
                    let p = move_by(center, lateral, k as i32 - 1);
                    let projected =
                        f64::from((p.0 - anchor.0) * d.0 + (p.1 - anchor.1) * d.1) / norm;
                    farthest = farthest.max(projected);
                    crosses |= tile(p) != (1, 1);
                }
            }
            previous = reached;
        }
        (farthest, crosses)
    }

    /// Record exactly which adjacent target cells this connected stroke enters.
    pub(super) fn label_component(
        &self,
        p: Point,
        color: u32,
        ids: &mut [u8; SIDE * SIDE],
        id: u8,
        mut visit: impl FnMut(Point),
    ) -> u16 {
        let mut queue = [(0, 0); SIDE * SIDE];
        queue[0] = p;
        ids[offset(p)] = id;
        let mut head = 0;
        let mut tail = 1;
        let mut tiles = 0;
        while head < tail {
            let (x, y) = queue[head];
            head += 1;
            visit((x, y));
            let (tx, ty) = tile((x, y));
            tiles |= 1 << (ty * 3 + tx);
            for py in y - 1..=y + 1 {
                for px in x - 1..=x + 1 {
                    let next = (px, py);
                    if self.get(next).is_some_and(|v| v.color == color) && ids[offset(next)] == 0 {
                        ids[offset(next)] = id;
                        queue[tail] = next;
                        tail += 1;
                    }
                }
            }
        }
        tiles
    }

    /// A compact highlight or dot can be smaller than one bead in both
    /// directions and never reach the next cell. Require a connected mark
    /// inside a visible surround, and give a straddling dot only one owner.
    pub fn compact_mark(
        &self,
        candidate: ColorVote,
        base: ColorVote,
        labs: &[Lab],
        field: &Field,
        cell: (usize, usize),
        width: usize,
    ) -> Option<f64> {
        let contrast = distance_squared(labs[candidate.label.cluster], labs[base.label.cluster]);
        if candidate.label.color == base.label.color
            || candidate.weight < 0.20
            || base.weight + candidate.weight < 0.85
            || contrast < 0.12_f64.powi(2)
        {
            return None;
        }
        let color = candidate.label.color;
        let center = SUB as i32..2 * SUB as i32;
        let mut points = center
            .clone()
            .flat_map(|y| center.clone().map(move |x| (x, y)))
            .filter(|&p| self.labels[offset(p)].color == color);
        let seed = points.next()?;
        let ink = 1 + points.count();
        if ink < (SUB * SUB).div_ceil(5) {
            return None;
        }
        let mut visited = [0; SIDE * SIDE];
        let (mut left, mut right, mut top, mut bottom) = (seed.0, seed.0, seed.1, seed.1);
        let mut inside = 0;
        let tiles = self.label_component(seed, color, &mut visited, 1, |(px, py)| {
            left = left.min(px);
            right = right.max(px);
            top = top.min(py);
            bottom = bottom.max(py);
            inside += usize::from(center.contains(&px) && center.contains(&py));
        });
        if inside != ink || right - left >= SUB as i32 + 2 || bottom - top >= SUB as i32 + 2 {
            return None;
        }
        let mut ring = (left - 1..=right + 1)
            .flat_map(|px| [(px, top - 1), (px, bottom + 1)])
            .chain((top..=bottom).flat_map(|py| [(left - 1, py), (right + 1, py)]));
        ring.all(|p| self.get(p).is_some_and(|v| v.color == base.label.color))
            .then(|| {
                if owns_tiles(tiles, candidate, field, cell, width) {
                    contrast.sqrt()
                } else {
                    0.0
                }
            })
    }

    pub fn stroke_contrast(
        &self,
        candidate: ColorVote,
        labs: &[Lab],
        field: &Field,
        cell: (usize, usize),
        width: usize,
    ) -> f64 {
        let color = candidate.label.color;
        if !self.labels.iter().any(|l| l.color != 0 && l.color != color) {
            return 0.0;
        }
        let mut ids = [0; SIDE * SIDE];
        let mut segments = [Segment::default(); SUB * SUB];
        let mut count = 0;
        for y in SUB as i32..(2 * SUB) as i32 {
            for x in SUB as i32..(2 * SUB) as i32 {
                let p = (x, y);
                if self.labels[offset(p)].color != color {
                    continue;
                }
                for (dir, &d) in DIRECTIONS.iter().enumerate() {
                    let Some(contrast) = self.contrast(p, d, labs, color) else {
                        continue;
                    };
                    let (forward, exits_a) = self.extension(p, d, color);
                    let (backward, exits_b) = self.extension(p, (-d.0, -d.1), color);
                    let span = forward + backward;
                    if span < 6.0 || !(exits_a || exits_b) {
                        continue;
                    }
                    // Less than a fifth of a bead is easily confused with a
                    // fleck. Accept it only on a longer track through both
                    // sides of the cell, with independently visible contrast.
                    if candidate.weight < 0.20
                        && !tied(candidate.weight, 0.20)
                        && (!(exits_a && exits_b) || span < 1.5 * SUB as f64 || contrast < 0.12)
                    {
                        continue;
                    }
                    if ids[offset(p)] == 0 {
                        count += 1;
                        segments[count - 1].tiles =
                            self.label_component(p, color, &mut ids, count as u8, |_| {});
                    }
                    let segment = &mut segments[ids[offset(p)] as usize - 1];
                    if (!tied(span, segment.span) && span > segment.span)
                        || (tied(span, segment.span)
                            && (dir < segment.direction
                                || (dir == segment.direction && contrast > segment.contrast)))
                    {
                        segment.span = span;
                        segment.direction = dir;
                        segment.contrast = contrast;
                    }
                }
            }
        }
        segments[..count]
            .iter()
            .filter(|s| {
                let (dx, dy) = DIRECTIONS[s.direction];
                let normal = 3 * dx - dy;
                let across = (1 << (4 + normal)) | (1 << (4 - normal));
                owns_tiles(s.tiles & across, candidate, field, cell, width)
            })
            .map(|s| s.contrast)
            .fold(0.0, f64::max)
    }
}

pub(super) fn transition(ink: Lab, a: Lab, b: Lab) -> bool {
    let length2 = distance_squared(a, b);
    if length2 == 0.0 {
        return false;
    }
    let t = (0..3).map(|i| (ink[i] - a[i]) * (b[i] - a[i])).sum::<f64>() / length2;
    (0.10..=0.90).contains(&t)
        && distance_squared(ink, std::array::from_fn(|i| a[i] + t * (b[i] - a[i])))
            <= 0.025_f64.powi(2)
}

fn owns_tiles(
    tiles: u16,
    candidate: ColorVote,
    field: &Field,
    (x, y): (usize, usize),
    width: usize,
) -> bool {
    for tile in 0..9 {
        if tile == 4 || tiles & (1 << tile) == 0 {
            continue;
        }
        let other_index = y.checked_add_signed(tile / 3 - 1).unwrap() * width
            + x.checked_add_signed(tile % 3 - 1).unwrap();
        if let Some(other) = field
            .cell(other_index)
            .iter()
            .find(|v| v.label.color == candidate.label.color)
        {
            if tied(other.weight, candidate.weight) {
                if other_index < y * width + x {
                    return false;
                }
            } else if other.weight > candidate.weight {
                return false;
            }
        }
    }
    true
}

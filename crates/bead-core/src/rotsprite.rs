//! Local, palette-constrained adaptations of RotSprite's two ideas. The 8×8
//! band is shared with stroke protection. Nothing reads a newly filled cell.
use super::edge::{color_mask, connected};
use super::stroke::{transition, Patch, SIDE, SUB};
use super::{distance_squared, majority, tied, CellWinner, ClusterSource, ColorVote, Field, Label};
use crate::{quantize::Lab, ConvertError};

const N: i32 = SUB as i32;

pub(super) struct Evidence<'a> {
    pub field: &'a Field,
    pub width: usize,
    pub labs: &'a [Lab],
    pub colors: &'a [Lab],
    pub classic: Option<&'a [u32]>,
}

enum Detail {
    PixelCorner,
    Stroke,
    Join(u16),
    Dot(u16),
}

struct Proposal {
    index: usize,
    label: Label,
    score: f64,
    detail: Detail,
}

#[derive(Default)]
pub(super) struct Proposals(Vec<Proposal>);

impl Proposals {
    fn push(
        &mut self,
        index: usize,
        label: Label,
        score: f64,
        detail: Detail,
    ) -> Result<(), ConvertError> {
        self.0
            .try_reserve(1)
            .map_err(|_| ConvertError::GridTooLarge)?;
        self.0.push(Proposal {
            index,
            label,
            score,
            detail,
        });
        Ok(())
    }

    pub fn apply(
        mut self,
        winners: &mut [CellWinner],
        e: &Evidence<'_>,
    ) -> Result<(), ConvertError> {
        // The original line/edge vote and its validated bridges have priority.
        // Score a connected stroke above a dot, never add two scores together.
        if self.0.is_empty() {
            return Ok(());
        }
        self.0.sort_unstable_by_key(|p| (p.index, p.label.color));
        // A track needs a neighboring bead or another independent trace in
        // the source. Validate against the same snapshot before writing any.
        let mut confirmed = crate::reserved_vec(self.0.len())?;
        for group in self.0.chunk_by(|a, b| a.index == b.index) {
            if winners[group[0].index].promoted {
                continue;
            }
            let Some(best) = group
                .iter()
                .filter(|p| {
                    let adjacent = || {
                        (0..9)
                            .filter(|&tile| tile != 4)
                            .filter_map(|tile| e.at(p.index, tile).map(|j| (tile, j)))
                    };
                    let traced = |j| {
                        e.initial(j) == p.label.color
                            || self
                                .0
                                .binary_search_by_key(&(j, p.label.color), |q| {
                                    (q.index, q.label.color)
                                })
                                .is_ok_and(|k| matches!(self.0[k].detail, Detail::Stroke))
                    };
                    match p.detail {
                        Detail::PixelCorner => true,
                        Detail::Dot(tiles) => !adjacent().any(|(tile, j)| {
                            tiles & (1 << tile) != 0 && winners[j].color == p.label.color
                        }),
                        Detail::Stroke => adjacent().any(|(_, j)| traced(j)),
                        Detail::Join(tiles) => {
                            // Only bridge two separate ends. Neither a dot nor a
                            // second bridge can serve as an independent trace.
                            let mut ends =
                                adjacent().filter_map(|(tile, j)| traced(j).then_some(tile));
                            let (Some(a), Some(b), None) = (ends.next(), ends.next(), ends.next())
                            else {
                                return false;
                            };
                            // A line split exactly along a seam must not get two joins.
                            let through = |u: usize, v: usize| u.abs_diff(v) == 2;
                            tiles & (1 << a) != 0
                                && tiles & (1 << b) != 0
                                && (through(a / 3, b / 3) || through(a % 3, b % 3))
                                && (a / 3 != b / 3 || a / 3 == 1)
                                && (a % 3 != b % 3 || a % 3 == 1)
                        }
                    }
                })
                .reduce(|a, b| {
                    if b.score > a.score && !tied(a.score, b.score) {
                        b
                    } else {
                        a
                    }
                })
            else {
                continue;
            };
            confirmed.push(best);
        }
        for best in confirmed {
            let cell = &mut winners[best.index];
            // Count this bead once for the color budget. The original stroke
            // bonus belongs only to the legacy line vote, never to a second pass.
            cell.color = best.label.color;
            cell.cluster = best.label.cluster;
            cell.protected = true;
            if let Detail::Dot(tiles) = best.detail {
                // Do not let diffusion turn a different fragment of this
                // very same island into a second copy of the highlight.
                for tile in 0..9 {
                    if tiles & (1 << tile) == 0 || tile == 4 {
                        continue;
                    }
                    let Some(j) = e.at(best.index, tile) else {
                        continue;
                    };
                    if !winners[j].protected {
                        winners[j].color = e.initial(j);
                        winners[j].protected = true;
                    }
                }
            }
        }
        Ok(())
    }

    pub fn corners(
        &mut self,
        source: &ClusterSource<'_>,
        mapping: &[usize],
        colors: &[Lab],
        base: &[CellWinner],
    ) -> Result<(), ConvertError> {
        let width = source.grid.width as usize;
        let crop = source.crop;
        for (i, cell) in base.iter().enumerate() {
            if cell.color == 0 {
                continue;
            }
            let x = crop.x + ((i % width) as f64 + 0.5) * crop.width / width as f64;
            let y =
                crop.y + ((i / width) as f64 + 0.5) * crop.height / f64::from(source.grid.height);
            let (dx, dy) = (x.fract() - 0.5, y.fract() - 0.5);
            // A triangular part of the target quadrant. At 2× this includes
            // the exact quarter-pixel centers, even if their cell is uniform.
            if dx.abs() + dy.abs() < 0.5 - 1e-10 || dx.abs().min(dy.abs()) < 1e-10 {
                continue;
            }
            let (x, y) = (x as i64, y as i64);
            let (sx, sy) = (dx.signum() as i64, dy.signum() as i64);
            let pixel = |u, v| source.pixel_cluster(x + u, y + v);
            let (Some(mid), Some(a), Some(b), Some(opposite_x), Some(opposite_y)) = (
                pixel(0, 0),
                pixel(sx, 0),
                pixel(0, sy),
                pixel(-sx, 0),
                pixel(0, -sy),
            ) else {
                continue;
            };
            let labs = &source.centers;
            let similar = |l: usize, r: usize| {
                mapping[l] == mapping[r] && distance_squared(labs[l], labs[r]) < 0.06_f64.powi(2)
            };
            if !similar(a, b)
                || similar(a, opposite_x)
                || similar(b, opposite_y)
                || mapping[a] == mapping[mid]
                || distance_squared(labs[mid], labs[a]) < 0.10_f64.powi(2)
                || distance_squared(colors[mapping[mid]], colors[mapping[a]]) < 0.08_f64.powi(2)
            {
                continue;
            }
            let cluster = a.min(b);
            self.push(
                i,
                Label {
                    cluster,
                    color: mapping[cluster] as u32 + 1,
                },
                2.0,
                Detail::PixelCorner,
            )?;
        }
        Ok(())
    }

    pub fn inspect(
        &mut self,
        e: &Evidence<'_>,
        patch: &Patch,
        i: usize,
        base: ColorVote,
        contours: bool,
        points: bool,
    ) -> Result<(), ConvertError> {
        let background = points.then(|| e.surround(i)).flatten();
        for &vote in e.field.cell(i) {
            let label = vote.label;
            // The corner of a small square dot can also look like two short
            // arms. Classify a closed island first, before testing continuity.
            if let Some(bg) = background.filter(|&bg| bg != label.color && vote.weight >= 0.03) {
                if let Some((area, tiles)) = e.dot(patch, i, label, bg) {
                    if area > 0.0 {
                        self.push(i, label, area, Detail::Dot(tiles))?;
                    }
                    continue;
                }
            }
            if contours
                && label.color != base.label.color
                && vote.weight >= 0.06
                && vote.weight + base.weight >= 0.74
                && e.contrasts(label, base.label, 0.11)
            {
                if let Some(detail) = contour(patch, label, e.labs) {
                    self.push(i, label, 1.0 + vote.weight, detail)?;
                }
            }
        }
        Ok(())
    }
}

impl Evidence<'_> {
    fn contrasts(&self, a: Label, b: Label, threshold: f64) -> bool {
        distance_squared(self.labs[a.cluster], self.labs[b.cluster]) >= threshold * threshold
            && distance_squared(
                self.colors[a.color as usize - 1],
                self.colors[b.color as usize - 1],
            ) >= 0.09_f64.powi(2)
    }

    fn at(&self, i: usize, tile: usize) -> Option<usize> {
        let x = (i % self.width).checked_add_signed((tile % 3) as isize - 1)?;
        let y = (i / self.width).checked_add_signed((tile / 3) as isize - 1)?;
        (x < self.width && y < self.field.ends.len() / self.width).then(|| y * self.width + x)
    }

    fn initial(&self, j: usize) -> u32 {
        self.classic.map_or_else(
            || majority(self.field.cell(j)).map_or(0, |v| v.label.color),
            |m| m[j],
        )
    }

    fn surround(&self, i: usize) -> Option<u32> {
        let mut adjacent = [0; 8];
        let mut n = 0;
        for tile in (0..9).filter(|&t| t != 4) {
            if let Some(j) = self.at(i, tile) {
                adjacent[n] = self.initial(j);
                n += 1;
            }
        }
        let occupied = &mut adjacent[..n];
        occupied.sort_unstable();
        let bg = occupied[n.checked_sub(1)? / 2];
        (bg != 0 && n >= 3 && occupied.iter().filter(|&&v| v == bg).count() * 5 >= n * 3)
            .then_some(bg)
    }

    /// Count only the one connected island, including fragments across seams.
    /// A four-way split of 4×4 subpixels has four votes of just 1/16 each.
    fn dot(&self, patch: &Patch, i: usize, ink: Label, background: u32) -> Option<(f64, u16)> {
        let mask = color_mask(patch, ink.color, (1, 1));
        if mask == 0 {
            return None;
        }
        let first = mask.trailing_zeros() as i32;
        let seed = (N + first % N, N + first / N);
        let mut counts = [0_u32; 9];
        let (mut l, mut r, mut t, mut b) = (seed.0, seed.0, seed.1, seed.1);
        let tiles = patch.label_component(seed, ink.color, &mut [0; SIDE * SIDE], 1, |(x, y)| {
            l = l.min(x);
            r = r.max(x);
            t = t.min(y);
            b = b.max(y);
            counts[(y / N * 3 + x / N) as usize] += 1;
        });
        let (w, h) = (r - l + 1, b - t + 1);
        let size = counts.iter().sum::<u32>();
        if counts[4] != mask.count_ones()
            || size < 10
            || w.max(h) > N
            || w.min(h) * 2 < w.max(h)
            || size * 5 < (w * h) as u32 * 3
        {
            return None;
        }
        // Closed, visibly contrasting surround. A faint JPEG speck, a clipped
        // component and a neighboring gradient are not a highlight.
        let ring = (l - 1..=r + 1)
            .flat_map(|x| [(x, t - 1), (x, b + 1)])
            .chain((t..=b).flat_map(|y| [(l - 1, y), (r + 1, y)]));
        let mut support = 0;
        for p in ring {
            let other = patch.get(p)?;
            if other.color == 0 {
                return None;
            }
            if other.color == background && self.contrasts(ink, other, 0.16) {
                support += 1;
            }
        }
        if support * 4 < (2 * w + 2 * h + 4) * 3 {
            return None;
        }
        let mut area = 0.0;
        let mut best = 0.0;
        let mut owner = i;
        for (tile, count) in counts.into_iter().enumerate() {
            if count == 0 {
                continue;
            }
            let j = self.at(i, tile)?;
            let vote = self
                .field
                .cell(j)
                .iter()
                .find(|v| v.label.color == ink.color)?;
            let all = color_mask(patch, ink.color, ((tile % 3) as i32, (tile / 3) as i32));
            let part = vote.weight * f64::from(count) / f64::from(all.count_ones());
            area += part;
            if self.initial(j) == ink.color {
                if i != j {
                    return Some((0.0, tiles));
                }
                best = f64::INFINITY;
                owner = j;
            } else if part > best && !tied(part, best) {
                best = part;
                owner = j;
            }
        }
        // A non-owner is still part of the dot, never a separate corner.
        (area >= 0.15).then_some((if owner == i { area.min(1.0) } else { 0.0 }, tiles))
    }
}

/// Follow a narrow run in both directions from a central slice. A stroke
/// may wander outside the cell. Its mean center chooses a single bead row
/// (top on a tie). Near 45 degrees, use columns consistently for both sides.
fn track(patch: &Patch, ink: Label, labs: &[Lab], vertical: bool, start: i32) -> bool {
    let get = |u, v| {
        patch.get(if vertical {
            (N + v, N + u)
        } else {
            (N + u, N + v)
        })
    };
    let same = |u, v| get(u, v).is_some_and(|l| l.color == ink.color);
    let mut sum = 0;
    let mut ends = [0; 2];
    let mut supported = 0;
    let mut inside = 0;
    for (side, direction) in [-1, 1].into_iter().enumerate() {
        let (mut lo, mut hi) = (start, start);
        for step in 0..=N / 2 {
            let u = N / 2 - 1 + step * direction;
            if u < 0 {
                break;
            }
            let Some(v) = (lo - 1..=hi + 1).find(|&v| same(u, v)) else {
                return false;
            };
            lo = v;
            hi = v;
            while same(u, lo - 1) {
                lo -= 1;
            }
            while same(u, hi + 1) {
                hi += 1;
            }
            if hi - lo >= 4 {
                return false;
            }
            if direction == 1 && step == 0 {
                continue;
            }
            sum += lo + hi;
            ends[side] = lo + hi;
            inside += i32::from(hi >= 0 && lo < N);
            if let (Some(a), Some(b)) = (get(u, lo - 1), get(u, hi + 1)) {
                if a.color != 0
                    && b.color != 0
                    && distance_squared(labs[ink.cluster], labs[a.cluster])
                        .min(distance_squared(labs[ink.cluster], labs[b.cluster]))
                        >= 0.08_f64.powi(2)
                    && !transition(labs[ink.cluster], labs[a.cluster], labs[b.cluster])
                {
                    supported += 1;
                }
            }
        }
    }
    supported >= 6
        && inside >= 3
        && sum > -N
        && sum <= (2 * N - 1) * N
        && !(vertical && (ends[0] - ends[1]).abs() >= 2 * (N - 2))
}

fn contour(patch: &Patch, ink: Label, labs: &[Lab]) -> Option<Detail> {
    let mut mask = color_mask(patch, ink.color, (1, 1));
    for vertical in [false, true] {
        for v in -1..=N {
            let (x, y) = if vertical {
                (v, N / 2 - 1)
            } else {
                (N / 2 - 1, v)
            };
            if patch
                .get((N + x, N + y))
                .is_some_and(|l| l.color == ink.color)
                && track(patch, ink, labs, vertical, v)
            {
                return Some(Detail::Stroke);
            }
        }
    }
    // A bend can be too short along either axis to cross an entire tile.
    // Require two thin arms on adjacent sides, each continuing into the
    // next tile, joined inside the central 4×4. Ignore clipped solid corners.
    let whole = mask;
    while mask != 0 {
        let part = connected(mask, 1 << mask.trailing_zeros());
        mask &= !part;
        if !(7..=30).contains(&part.count_ones()) || part & 0x0000_3c3c_3c3c_0000 == 0 {
            continue;
        }
        let mut exits = 0_u8;
        let mut contacts = 0_u16;
        for (side, (dx, dy)) in [(0, -1), (1, 0), (0, 1), (-1, 0)].into_iter().enumerate() {
            let mut span = 0;
            let mut enters = false;
            for k in 0..N {
                let (x, y) = match side {
                    0 => (k, 0),
                    1 => (N - 1, k),
                    2 => (k, N - 1),
                    _ => (0, k),
                };
                if part & (1 << (y * N + x)) == 0 {
                    continue;
                }
                span += 1;
                for d in -1..=1 {
                    let px = N + x + dx + dy * d;
                    let py = N + y + dy + dx * d;
                    if patch.get((px, py)).is_some_and(|v| v.color == ink.color) {
                        contacts |= 1 << (py / N * 3 + px / N);
                        enters |= d == 0 && (2..=5).contains(&k);
                    }
                }
            }
            if span <= 3 && enters {
                exits |= 1 << side;
            }
        }
        if part.count_ones() <= 22 && matches!(exits, 3 | 6 | 12 | 9) {
            return Some(Detail::Stroke);
        }
        // A sloped line may enter through a corner and change direction
        // before it reaches the opposite edge. Verify unbroken source ink.
        if part == whole && contacts.count_ones() >= 2 {
            return Some(Detail::Join(contacts));
        }
    }
    None
}

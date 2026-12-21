//! Directional edges on the existing 8×8 subcell samples. Exact area × alpha
//! remains the base vote. A split ridge also contributes its connected area
//! across the seam to a single owner cell.
use super::stroke::{transition, Patch, DIRECTIONS, SUB};
use super::{distance_squared, tied, CellWinner, ColorVote, Field, Label};
use crate::{quantize::Lab, ConvertError};

type Point = (i32, i32);

fn step(p: Point, d: Point, n: i32) -> Point {
    (p.0 + d.0 * n, p.1 + d.1 * n)
}

fn neighbor(index: usize, width: usize, len: usize, d: Point) -> Option<usize> {
    let x = (index % width).checked_add_signed(d.0 as isize)?;
    let y = (index / width).checked_add_signed(d.1 as isize)?;
    (x < width && y < len / width).then(|| y * width + x)
}

/// A normal may meet another bead color, transparent artwork, or the crop limit.
fn side(patch: &Patch, p: Point, normal: Point, sign: i32, color: u32) -> Option<Label> {
    for n in 1..=3 {
        let label = patch.get(step(p, normal, n * sign))?;
        if label.color != color {
            return Some(label);
        }
    }
    None
}

#[derive(Default)]
struct Response {
    gain: f64,
    shared_vote: f64,
    tangent_mask: u8,
}

struct Axis {
    signal: f64,
    ridge_signal: f64,
    first: i32,
    last: i32,
    exits: [bool; 2],
}

impl Default for Axis {
    fn default() -> Self {
        Self {
            signal: 0.0,
            ridge_signal: 0.0,
            first: i32::MAX,
            last: i32::MIN,
            exits: [false; 2],
        }
    }
}

impl Axis {
    /// Finite differences across the normal detect both chromatic and luminance
    /// edges. Along the tangent the physical color must persist on both sides.
    fn measure(&mut self, patch: &Patch, labs: &[Lab], p: Point, d: Point, anchor: Label) {
        let color = anchor.color;
        let tile = SUB as i32;
        let along = [-1, 1].map(|n| patch.get(step(p, d, n)));
        if along.iter().flatten().any(|l| l.color != color) || along.iter().all(Option::is_none) {
            return;
        }
        // At a crop edge the last ink sample can lack a visible normal flank.
        // Record geometric exits here; this component must still furnish the
        // contrast and span required below before it can support a repair.
        for (which, n) in [-1, 1].into_iter().enumerate() {
            let exit = step(p, d, n);
            if exit.0 / tile != 1 || exit.1 / tile != 1 {
                self.exits[which] = true;
            }
        }
        let normal = (-d.1, d.0);
        let sides = [-1, 1].map(|n| side(patch, p, normal, n, color));
        let ink = labs[anchor.cluster];
        let contrast2 = sides
            .iter()
            .flatten()
            .filter(|l| l.color != 0)
            .map(|l| distance_squared(ink, labs[l.cluster]))
            .fold(0.0, f64::max);
        // Ramp from a small perceptual change to a strong contour.
        if contrast2 <= 0.06_f64.powi(2) {
            return;
        }
        let strength = ((contrast2.sqrt() - 0.06) / 0.14).min(1.0);
        let ridge = matches!(sides, [Some(_), Some(_)]);
        if let [Some(a), Some(b)] = sides {
            if a.color != 0
                && b.color != 0
                && a.color != b.color
                && transition(ink, labs[a.cluster], labs[b.cluster])
            {
                return;
            }
        }
        let proj = p.0 * d.0 + p.1 * d.1;
        self.first = self.first.min(proj);
        self.last = self.last.max(proj);
        self.signal += if ridge { strength } else { 0.22 * strength };
        if ridge {
            self.ridge_signal += strength;
        }
    }
}

// Each bit represents one subcell, with bit 0 at the top left. Restrict the
// eight-connected flood to this one tile so separate line ends cannot borrow
// each other's span, even if they connect somewhere outside the target cell.
const FIRST_COLUMN: u64 = 0x0101_0101_0101_0101;
const LAST_COLUMN: u64 = FIRST_COLUMN << 7;

pub(super) fn connected(mask: u64, mut found: u64) -> u64 {
    debug_assert_eq!(SUB, 8);
    loop {
        let across = found | ((found & !LAST_COLUMN) << 1) | ((found & !FIRST_COLUMN) >> 1);
        let grown = (across | (across << 8) | (across >> 8)) & mask;
        if grown == found {
            return found;
        }
        found = grown;
    }
}

pub(super) fn color_mask(patch: &Patch, color: u32, tile_pos: Point) -> u64 {
    let tile = SUB as i32;
    let mut mask = 0_u64;
    for y in 0..tile {
        for x in 0..tile {
            if patch
                .get((tile_pos.0 * tile + x, tile_pos.1 * tile + y))
                .is_some_and(|l| l.color == color)
            {
                mask |= 1 << (y * tile + x);
            }
        }
    }
    mask
}

// Project only the boundary subcells of this component into the touching
// row/column of its neighbor, including the two diagonal contacts.
fn seam_contacts(component: u64, axis: Point) -> u64 {
    if axis.0 == 0 {
        let row = if axis.1 < 0 {
            component as u8
        } else {
            (component >> 56) as u8
        };
        let adjacent = u64::from(row | (row << 1) | (row >> 1));
        if axis.1 < 0 {
            adjacent << 56
        } else {
            adjacent
        }
    } else {
        let column = if axis.0 < 0 {
            (component & FIRST_COLUMN) << 7
        } else {
            (component & LAST_COLUMN) >> 7
        };
        column | column << 8 | column >> 8
    }
}

struct CellShape<'a> {
    patch: &'a Patch,
    field: &'a Field,
    vote: ColorVote,
    index: usize,
    width: usize,
    count: f64,
}

impl CellShape<'_> {
    /// A diagonal has exactly one bead track per column. Comparing axial
    /// neighbors in both dimensions would reject both halves of an equal split.
    /// Return the source area supported by this same connected ridge in the
    /// adjoining tile, or None when that tile owns this bead instead.
    fn shared_area(&self, component: u64, d: Point) -> Option<f64> {
        let across_rows = d.0 != 0;
        let local = self.vote.weight * f64::from(component.count_ones()) / self.count;
        let mut shared = 0.0_f64;
        for n in [-1, 1] {
            let axis = if across_rows { (0, n) } else { (n, 0) };
            let seeds = seam_contacts(component, axis);
            if seeds == 0 {
                continue;
            }
            let Some(j) = neighbor(self.index, self.width, self.field.ends.len(), axis) else {
                continue;
            };
            let Some(other) = self
                .field
                .cell(j)
                .iter()
                .find(|v| v.label.color == self.vote.label.color)
            else {
                continue;
            };
            let mask = color_mask(self.patch, self.vote.label.color, (1 + axis.0, 1 + axis.1));
            if mask & seeds == 0 {
                continue;
            }
            let part = connected(mask, mask & seeds);
            // A split stroke spans this column (or row) in the union. A pair
            // of nearby blotches that merely touch the seam is insufficient.
            let union = component | part;
            let spans = if across_rows {
                union & FIRST_COLUMN != 0 && union & LAST_COLUMN != 0
            } else {
                union as u8 != 0 && union >> 56 != 0
            };
            if !spans {
                continue;
            }
            let area = other.weight * f64::from(part.count_ones()) / f64::from(mask.count_ones());
            if if tied(area, local) {
                j < self.index
            } else {
                area > local
            } {
                return None;
            }
            shared = shared.max(area);
        }
        Some(shared)
    }
}

fn detect(
    patch: &Patch,
    labs: &[Lab],
    vote: ColorVote,
    field: &Field,
    pos: (usize, usize),
) -> Response {
    let color = vote.label.color;
    let tile = SUB as i32;
    let mut remaining = color_mask(patch, color, (1, 1));
    let count = f64::from(remaining.count_ones());
    let shape = CellShape {
        patch,
        field,
        vote,
        index: pos.0,
        width: pos.1,
        count,
    };
    let mut result = Response::default();
    while remaining != 0 {
        let component = connected(remaining, 1 << remaining.trailing_zeros());
        remaining &= !component;
        let mut sites = component;
        let mut axes: [Axis; 4] = std::array::from_fn(|_| Axis::default());
        while sites != 0 {
            let k = sites.trailing_zeros() as i32;
            sites &= sites - 1;
            let (x, y) = (tile + k % tile, tile + k / tile);
            let p = (x, y);
            let ink = patch.get(p).unwrap();
            for (axis, &d) in axes.iter_mut().zip(&DIRECTIONS) {
                axis.measure(patch, labs, p, d, ink);
            }
        }
        for (dir, (axis, &d)) in axes.iter().zip(&DIRECTIONS).enumerate() {
            // At least half a cell (measured between subcell centers), so a speck
            // cannot acquire a line orientation from two or three nearby pixels.
            if axis.signal == 0.0 || (axis.last - axis.first).pow(2) < 16 * (d.0 * d.0 + d.1 * d.1)
            {
                continue;
            }
            let ridge = axis.ridge_signal / count;
            if ridge >= 0.35 && vote.weight < 0.5 {
                let Some(shared) = shape.shared_area(component, d) else {
                    continue;
                };
                // Apply a single bounded edge-weighted area credit to the owner.
                result.shared_vote = result.shared_vote.max(5.0 * ridge * shared);
            }
            result.gain = result.gain.max(axis.signal / count);
            if ridge >= 0.35 && axis.exits == [true, true] {
                result.tangent_mask |= 1 << dir;
            }
        }
    }
    result
}

struct Repair {
    index: usize,
    label: Label,
    tangents: u8,
    score: f64,
}

#[derive(Default)]
pub(super) struct EdgeVoting {
    pending: Vec<Repair>,
}

impl EdgeVoting {
    pub fn vote(
        &mut self,
        patch: &Patch,
        field: &Field,
        pos: (usize, usize),
        labs: &[Lab],
        winner: &mut CellWinner,
    ) -> Result<(), ConvertError> {
        let (index, _) = pos;
        let base = winner.color;
        let start = self.pending.len();
        let mut best_score = 0.0;
        let mut has_edge = false;
        for &vote in field.cell(index) {
            // A small sliver alone gives too little evidence for borrowing
            // a neighboring footprint or bridging two winning beads.
            let response = if vote.weight >= 0.10 || tied(vote.weight, 0.10) {
                detect(patch, labs, vote, field, pos)
            } else {
                Response::default()
            };
            // Weak perceptual gradients keep the strategy's ordinary sampler.
            // In particular they must not snap a classic mean to a solid swatch.
            let reliable_gain = if response.gain >= 0.08 {
                response.gain
            } else {
                0.0
            };
            let score = vote.weight * (1.0 + 3.0 * reliable_gain) + response.shared_vote;
            has_edge |= reliable_gain > 0.0;
            if response.tangent_mask != 0 {
                self.pending
                    .try_reserve(1)
                    .map_err(|_| ConvertError::GridTooLarge)?;
                self.pending.push(Repair {
                    index,
                    label: vote.label,
                    tangents: response.tangent_mask,
                    score,
                });
            }
            if score > best_score && !tied(score, best_score) {
                best_score = score;
                winner.color = vote.label.color;
                winner.cluster = vote.label.cluster;
            }
        }
        winner.promoted = base != winner.color;
        winner.protected |= has_edge;
        if winner.promoted {
            self.pending.truncate(start);
        }
        Ok(())
    }

    pub fn repair(&mut self, winners: &mut [CellWinner], width: usize) {
        // Validate all bridges against the same pre-repair snapshot. A newly
        // filled bead must never seed the next repair or cross an empty cell.
        self.pending.retain(|r| {
            r.label.color != winners[r.index].color
                && DIRECTIONS.iter().enumerate().any(|(bit, &(dx, dy))| {
                    if r.tangents & (1 << bit) == 0 {
                        return false;
                    }
                    let adjacent =
                        [(dx, dy), (-dx, -dy)].map(|d| neighbor(r.index, width, winners.len(), d));
                    // A visible ridge ending at the crop has only one possible
                    // neighbor. The detector also requires that it reaches the
                    // edge of the source tile on the missing side.
                    adjacent.iter().any(Option::is_some)
                        && adjacent
                            .iter()
                            .flatten()
                            .all(|&j| winners[j].color == r.label.color)
                })
        });
        for candidates in self.pending.chunk_by(|a, b| a.index == b.index) {
            let best = candidates
                .iter()
                .reduce(|a, b| {
                    if b.score > a.score && !tied(a.score, b.score) {
                        b
                    } else {
                        a
                    }
                })
                .unwrap();
            winners[best.index] = CellWinner {
                color: best.label.color,
                cluster: best.label.cluster,
                protected: true,
                promoted: true,
            };
        }
    }
}

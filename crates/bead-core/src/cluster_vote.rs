use super::{
    cluster_source::ClusterSource,
    quantize::{distance_squared, Lab},
    reserved_vec, ConvertError, ConvertOptions,
};

#[path = "edge.rs"]
mod edge;
#[path = "rotsprite.rs"]
mod rotsprite;
#[path = "stroke.rs"]
mod stroke;
use stroke::{Patch, MIN_INK, SUB};

/// The original (unmapped) sparse source votes are shared by both palette passes.
pub(super) struct Coverage {
    votes: Vec<(usize, f64)>,
    ends: Vec<usize>,
    uniform_masks: Vec<bool>,
}

impl Coverage {
    pub fn new(source: &ClusterSource<'_>, len: usize) -> Result<Option<Self>, ConvertError> {
        if source.centers.is_empty() {
            return Ok(None);
        }
        let grid = source.grid;
        let mut ends = reserved_vec(len)?;
        let mut uniform_masks = reserved_vec(len)?;
        let mut votes = Vec::new();
        let mut scratch = Vec::new();
        for y in 0..grid.height as usize {
            for x in 0..grid.width as usize {
                let footprint = source.votes(x, y, None, &mut scratch);
                if footprint.visible {
                    votes
                        .try_reserve(scratch.len())
                        .map_err(|_| ConvertError::GridTooLarge)?;
                    votes.extend_from_slice(&scratch);
                }
                uniform_masks.push(footprint.uniform_mask);
                ends.push(votes.len());
            }
        }
        Ok((!votes.is_empty()).then_some(Self {
            votes,
            ends,
            uniform_masks,
        }))
    }

    /// Only infer the 64 labels when color *and visibility* are known for
    /// the entire footprint. A partly transparent edge still needs sampling.
    fn uniform_label(&self, index: usize, mapping: &[usize]) -> Option<Label> {
        if !self.uniform_masks[index] {
            return None;
        }
        let start = if index == 0 { 0 } else { self.ends[index - 1] };
        match &self.votes[start..self.ends[index]] {
            [] => Some(Label::default()),
            &[(cluster, _)] => Some(Label {
                color: mapping[cluster] as u32 + 1,
                cluster,
            }),
            _ => None,
        }
    }
}

#[derive(Clone, Copy, Default)]
pub(super) struct CellWinner {
    pub color: u32, // Snapshot index, 1 based; 0 is empty.
    pub cluster: usize,
    pub protected: bool,
    pub promoted: bool,
}

#[derive(Clone, Copy, Default)]
struct Label {
    color: u32,
    cluster: usize,
}

#[derive(Clone, Copy)]
struct ColorVote {
    label: Label,
    weight: f64,
    strongest_source_weight: f64,
}

// Keep equal mathematical votes stable at fractional crop/cell boundaries.
fn tied(a: f64, b: f64) -> bool {
    (a - b).abs() <= 32.0 * f64::EPSILON * a.abs().max(b.abs())
}

/// Merge source clusters *before* selecting a palette winner, at both resolutions.
fn merge(votes: &[(usize, f64)], mapping: &[usize], out: &mut Vec<ColorVote>) {
    out.clear();
    for &(cluster, weight) in votes {
        let color = mapping[cluster] as u32 + 1;
        match out.binary_search_by_key(&color, |v| v.label.color) {
            Ok(i) => {
                let v = &mut out[i];
                v.weight += weight;
                let same = tied(weight, v.strongest_source_weight);
                if (same && cluster < v.label.cluster)
                    || (!same && weight > v.strongest_source_weight)
                {
                    v.label.cluster = cluster;
                    v.strongest_source_weight = weight;
                }
            }
            Err(i) => out.insert(
                i,
                ColorVote {
                    label: Label { color, cluster },
                    weight,
                    strongest_source_weight: weight,
                },
            ),
        }
    }
}

fn majority(votes: &[ColorVote]) -> Option<&ColorVote> {
    votes.iter().reduce(|a, b| {
        if b.weight > a.weight && !tied(a.weight, b.weight) {
            b
        } else {
            a
        }
    })
}

/// Sparse normalized coverages, never modified by stroke promotion.
struct Field {
    votes: Vec<ColorVote>,
    ends: Vec<usize>,
}

impl Field {
    fn new(raw: &Coverage, mapping: &[usize]) -> Result<Self, ConvertError> {
        let mut merged = Vec::new();
        let mut votes = reserved_vec(raw.votes.len().min(raw.ends.len()))?;
        let mut ends = reserved_vec(raw.ends.len())?;
        let mut start = 0;
        for &end in &raw.ends {
            merge(&raw.votes[start..end], mapping, &mut merged);
            let total: f64 = merged.iter().map(|v| v.weight).sum();
            for v in &mut merged {
                v.weight /= total;
            }
            votes
                .try_reserve(merged.len())
                .map_err(|_| ConvertError::GridTooLarge)?;
            votes.extend_from_slice(&merged);
            ends.push(votes.len());
            start = end;
        }
        Ok(Self { votes, ends })
    }

    fn cell(&self, i: usize) -> &[ColorVote] {
        let start = if i == 0 { 0 } else { self.ends[i - 1] };
        &self.votes[start..self.ends[i]]
    }
}

/// Only three target rows of subcell labels are resident, including the halo.
struct LabelRows {
    rows: [Vec<Label>; 3],
    source_votes: Vec<(usize, f64)>,
    color_votes: Vec<ColorVote>,
    width: usize,
}

impl LabelRows {
    fn new(width: usize) -> Result<Self, ConvertError> {
        let length = width
            .checked_mul(SUB * SUB)
            .ok_or(ConvertError::GridTooLarge)?;
        let mut rows = [Vec::new(), Vec::new(), Vec::new()];
        for row in &mut rows {
            row.try_reserve_exact(length)
                .map_err(|_| ConvertError::GridTooLarge)?;
            row.resize(length, Label::default());
        }
        Ok(Self {
            rows,
            source_votes: vec![],
            color_votes: vec![],
            width,
        })
    }

    fn sample(&mut self, source: &ClusterSource<'_>, raw: &Coverage, mapping: &[usize], y: usize) {
        let row = &mut self.rows[y % 3];
        for x in 0..self.width {
            let uniform = raw.uniform_label(y * self.width + x, mapping);
            for sy in 0..SUB {
                let start = (sy * self.width + x) * SUB;
                let strip = &mut row[start..start + SUB];
                if let Some(label) = uniform {
                    strip.fill(label);
                    continue;
                }
                for (sx, label) in strip.iter_mut().enumerate() {
                    let footprint = source.votes(x, y, Some((sx, sy)), &mut self.source_votes);
                    *label = if footprint.visible {
                        merge(&self.source_votes, mapping, &mut self.color_votes);
                        majority(&self.color_votes).unwrap().label
                    } else {
                        Label::default()
                    };
                }
            }
        }
    }
}

fn highlight(
    field: &Field,
    width: usize,
    index: usize,
    base: ColorVote,
    labs: &[[f64; 3]],
) -> bool {
    if base.weight < 0.70 && !tied(base.weight, 0.70) {
        return false;
    }
    let height = field.ends.len() / width;
    let (x, y) = (index % width, index / width);
    for ny in y.saturating_sub(1)..=(y + 1).min(height - 1) {
        for nx in x.saturating_sub(1)..=(x + 1).min(width - 1) {
            if let Some(other) = majority(field.cell(ny * width + nx)) {
                if other.label.color != base.label.color
                    && distance_squared(labs[base.label.cluster], labs[other.label.cluster])
                        >= 0.10_f64.powi(2)
                {
                    return true;
                }
            }
        }
    }
    false
}

pub(super) fn vote(
    source: &ClusterSource<'_>,
    raw: &Coverage,
    mapping: &[usize],
    colors: &[Lab],
    options: ConvertOptions,
    classic: Option<&[u32]>,
) -> Result<Vec<CellWinner>, ConvertError> {
    let protect_lines = classic.is_none() && options.protect_lines;
    let edge_enhancement = options.edge_enhancement;
    let postprocess = protect_lines && (options.dither || options.cleanup);
    let field = Field::new(raw, mapping)?;
    let mut winners = reserved_vec(field.ends.len())?;
    let mut mixed_cells = false;
    for i in 0..field.ends.len() {
        let votes = field.cell(i);
        mixed_cells |= votes.len() > 1;
        winners.push(
            majority(votes).map_or(CellWinner::default(), |v| CellWinner {
                color: v.label.color,
                cluster: v.label.cluster,
                ..CellWinner::default()
            }),
        );
    }
    if mapping.iter().all(|v| Some(v) == mapping.first()) {
        return Ok(winners);
    }
    let (width, height) = (source.grid.width as usize, source.grid.height as usize);
    let enlarge = source.crop.width < f64::from(source.grid.width)
        && source.crop.height < f64::from(source.grid.height);
    let contours = options.rot_sprite_contour && !enlarge;
    let mut sprites = rotsprite::Proposals::default();
    if options.rot_sprite_contour && enlarge {
        sprites.corners(source, mapping, colors, &winners)?;
    }
    let evidence = rotsprite::Evidence {
        field: &field,
        width,
        labs: &source.centers,
        colors,
        classic,
    };
    let protect_dots = options.dither || options.cleanup || options.fix_spurs;
    let points = options.rot_sprite_points && (mixed_cells || protect_dots);
    if !protect_lines && (!mixed_cells || !(edge_enhancement || contours)) && !points {
        sprites.apply(&mut winners, &evidence)?;
        return Ok(winners);
    }
    let mut edges = edge::EdgeVoting::default();
    let mut band = LabelRows::new(width)?;
    band.sample(source, raw, mapping, 0);
    for y in 0..height {
        if y + 1 < height {
            band.sample(source, raw, mapping, y + 1);
        }
        for x in 0..width {
            let i = y * width + x;
            let votes = field.cell(i);
            let Some(&base) = majority(votes) else {
                continue;
            };
            let winner = &mut winners[i];
            let check_edges = edge_enhancement && votes.len() > 1;
            let check_contour = contours && votes.len() > 1;
            let check_point = points && (votes.len() > 1 || protect_dots);
            // An ordinary winner only needs a protection flag if a later
            // filter can change it. Without a viable minority, keep its vote.
            if !postprocess
                && !check_edges
                && !check_contour
                && !check_point
                && !votes.iter().any(|v| {
                    v.label.color != base.label.color
                        && (v.weight >= MIN_INK || tied(v.weight, MIN_INK))
                })
            {
                continue;
            }
            winner.protected =
                postprocess && protect_lines && highlight(&field, width, i, base, &source.centers);
            let check_stroke = protect_lines
                && !(winner.protected
                    && base.weight > 1.0 - MIN_INK
                    && !tied(base.weight, 1.0 - MIN_INK));
            if !check_stroke && !check_edges && !check_contour && !check_point {
                continue;
            }
            let patch = Patch::from_band(&band, height, x, y);
            let mut best = 0.0;
            if check_stroke {
                for &candidate in votes {
                    if candidate.weight < MIN_INK && !tied(candidate.weight, MIN_INK) {
                        continue;
                    }
                    let contrast = patch
                        .compact_mark(candidate, base, &source.centers, &field, (x, y), width)
                        .unwrap_or_else(|| {
                            patch.stroke_contrast(candidate, &source.centers, &field, (x, y), width)
                        });
                    let score = candidate.weight * contrast;
                    if score > best && !tied(score, best) {
                        best = score;
                        winner.color = candidate.label.color;
                        winner.cluster = candidate.label.cluster;
                        winner.protected = true;
                        winner.promoted = candidate.label.color != base.label.color;
                    }
                }
            }
            if check_contour || check_point {
                sprites.inspect(&evidence, &patch, i, base, check_contour, check_point)?;
            }
            // A protected ordinary background may still contain a weak line.
            // A source-supported minority already chosen by line protection wins.
            if check_edges && !winner.promoted {
                edges.vote(&patch, &field, (i, width), &source.centers, winner)?;
            }
        }
    }
    edges.repair(&mut winners, width);
    sprites.apply(&mut winners, &evidence)?;
    Ok(winners)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{CropRect, GridSize, RgbaImage};

    #[test]
    fn uniform_shortcut_preserves_subcell_evidence_on_both_sides_of_alpha_threshold() {
        let pixels = [128, 255, 1, 127, 255, 1, 255, 0].map(|a| [33, 81, 174, a]);
        let source = ClusterSource::new(
            RgbaImage {
                width: 8,
                height: 1,
                rgba: pixels.as_flattened(),
            },
            CropRect {
                x: 0,
                y: 0,
                width: 8,
                height: 1,
            }
            .into(),
            GridSize {
                width: 4,
                height: 1,
            },
            0.06,
        )
        .unwrap();
        let raw = Coverage::new(&source, 4).unwrap().unwrap();
        let mapping = [0];
        assert_eq!(raw.uniform_label(0, &mapping).unwrap().color, 1);
        assert_eq!(raw.uniform_label(1, &mapping).unwrap().color, 0);
        assert!(raw.uniform_label(2, &mapping).is_none());
        assert!(raw.uniform_label(3, &mapping).is_none());
        let mut band = LabelRows::new(4).unwrap();
        band.sample(&source, &raw, &mapping, 0);
        let (rows, remainder) = band.rows[0].as_chunks::<{ 4 * SUB }>();
        assert!(remainder.is_empty());
        for row in rows {
            let expected = [1, 1, 0, 0, 1, 0, 1, 0];
            for (x, label) in row.iter().enumerate() {
                assert_eq!(label.color, expected[x / (SUB / 2)]);
            }
        }
    }
}

//! Weighted OKLab clustering and exact source evidence for both voting passes.

use crate::quantize::{distance_squared, to_oklab, Lab};
use crate::sampling::scaled_overlaps;
use crate::{ConvertError, CropRegion, GridSize, RgbaImage};
use std::{cell::RefCell, collections::HashMap};

type BucketKey = [i16; 3];

#[derive(Clone, Copy, Default)]
struct Moment {
    weight: f64,
    sum: Lab,
}

impl Moment {
    fn add(&mut self, lab: Lab, weight: f64) {
        self.weight += weight;
        for (sum, value) in self.sum.iter_mut().zip(lab) {
            *sum += value * weight;
        }
    }

    fn mean(self) -> Lab {
        self.sum.map(|s| s / self.weight)
    }
}

struct Bucket {
    key: BucketKey,
    slot: usize,
    weight: f64,
    center: Lab,
}

struct Leaf {
    first_key: BucketKey,
    weight: f64,
    representative: Lab,
}

fn record_leaf(
    buckets: &[Bucket],
    total: Moment,
    leaves: &mut Vec<Leaf>,
    membership: &mut [usize],
) {
    let id = leaves.len();
    let mut first_key = buckets[0].key;
    let mut representative = total.mean();
    for b in buckets {
        first_key = first_key.min(b.key);
        membership[b.slot] = id;
        // A bin carrying a strict majority is the weighted geometric median
        // of the binned colors. Sparse fringes should not tip a flat fill
        // across a swatch boundary. Gradients keep their weighted mean.
        if b.weight > total.weight * 0.5 {
            representative = b.center;
        }
    }
    leaves.push(Leaf {
        first_key,
        weight: total.weight,
        representative,
    });
}

fn split_tree(
    buckets: &mut [Bucket],
    radius_squared: f64,
    leaves: &mut Vec<Leaf>,
    bucket_to_leaf: &mut [usize],
) {
    let mut total = Moment::default();
    for b in buckets.iter() {
        total.add(b.center, b.weight);
    }
    let center = total.mean();
    let mut variance = [0.0; 3];
    for b in buckets.iter() {
        for i in 0..3 {
            variance[i] += b.weight * (b.center[i] - center[i]).powi(2);
        }
    }
    // The radius bounds outliers. Also bound RMS chromatic spread so two broad
    // pastel fills can separate even when both fit inside that radius. Sparse
    // JPEG fringes have little weight. Allow more variation in saturated ink,
    // where small a/b changes do not erase a tint against white.
    let chroma = center[1].hypot(center[2]);
    let chroma_rms_fraction = 0.12 + 0.16 * chroma / (0.04 + chroma);
    let compact = variance[1] + variance[2]
        <= total.weight * radius_squared * chroma_rms_fraction.powi(2)
        && buckets
            .iter()
            .all(|b| distance_squared(center, b.center) <= radius_squared);
    let scatter: f64 = variance.iter().sum();
    if buckets.len() == 1
        || (compact && scatter <= total.weight * radius_squared * 0.16_f64.powi(2))
    {
        record_leaf(buckets, total, leaves, bucket_to_leaf);
        return;
    }

    let mut axis = 0;
    for i in 1..3 {
        if variance[i] > variance[axis] {
            axis = i;
        }
    }
    buckets.sort_unstable_by(|a, b| {
        a.center[axis]
            .total_cmp(&b.center[axis])
            .then_with(|| a.key.cmp(&b.key))
    });

    // Maximizing the *three-dimensional* between-group sum of squares minimizes
    // the two children's SSE (their sum plus this gain is the constant node SSE).
    // Suffix sums keep a tiny weight at the right edge representable when it
    // is below one ulp of the full crop's weight.
    let mut suffix = vec![Moment::default(); buckets.len() + 1];
    for i in (1..buckets.len()).rev() {
        let mut tail = suffix[i + 1];
        tail.add(buckets[i].center, buckets[i].weight);
        suffix[i] = tail;
    }
    let mut left = Moment::default();
    let mut best_gain = -1.0;
    let mut cut = 0;
    for i in 1..buckets.len() {
        let b = &buckets[i - 1];
        left.add(b.center, b.weight);
        if b.center[axis] == buckets[i].center[axis] {
            continue;
        }
        let right = suffix[i];
        let gain = (left.weight / total.weight)
            * right.weight
            * distance_squared(left.mean(), right.mean());
        // Equivalent cuts retain the first sorted boundary despite roundoff.
        if gain > best_gain + 32.0 * f64::EPSILON * gain.abs() {
            cut = i;
            best_gain = gain;
        }
    }
    debug_assert!(cut > 0);
    drop(suffix);
    // Inside the radius, keep continuous shading together, but preserve two
    // populated, tightly grouped tones (e.g. a white ring around a cream fill).
    if compact && best_gain < 0.90 * scatter {
        record_leaf(buckets, total, leaves, bucket_to_leaf);
        return;
    }
    let (left, right) = buckets.split_at_mut(cut);
    split_tree(left, radius_squared, leaves, bucket_to_leaf);
    split_tree(right, radius_squared, leaves, bucket_to_leaf);
}

// A bounded RGB cache avoids repeating the sRGB transfer and cube roots on flat
// art, without building a second histogram proportional to the photo's RGB count.
#[derive(Clone, Copy)]
struct CachedColor {
    rgb: u32,
    lab: Lab,
    bucket: usize,
}

pub(super) struct ClusterSource<'a> {
    pub centers: Vec<Lab>,
    weights: Vec<f64>,
    pub grid: GridSize,
    image: RgbaImage<'a>,
    pub crop: CropRegion,
    source_x: usize,
    source_y: usize,
    width: usize,
    height: usize,
    pixel_clusters: Vec<u32>,
    // Only nonzero slots are written or cleared per footprint.
    tally: RefCell<Vec<f64>>,
}

pub(super) struct Footprint {
    pub visible: bool,
    /// Every contributing source pixel is on the same side of the alpha threshold.
    pub uniform_mask: bool,
}

impl<'a> ClusterSource<'a> {
    pub fn new(
        image: RgbaImage<'a>,
        crop: CropRegion,
        grid: GridSize,
        merge_radius: f64,
    ) -> Result<Self, ConvertError> {
        let source_x = crop.x.floor() as usize;
        let source_y = crop.y.floor() as usize;
        let width = (crop.x + crop.width).ceil() as usize - source_x;
        let height = (crop.y + crop.height).ceil() as usize - source_y;
        let count = width
            .checked_mul(height)
            .ok_or(ConvertError::GridTooLarge)?;
        let mut pixel_clusters = Vec::new();
        pixel_clusters
            .try_reserve_exact(count)
            .map_err(|_| ConvertError::GridTooLarge)?;
        pixel_clusters.resize(count, u32::MAX);
        let mut slots = HashMap::new();
        let mut buckets: Vec<(BucketKey, Moment)> = Vec::new();
        let cache_size = count.clamp(1, 4096).next_power_of_two();
        let mut cache = vec![
            CachedColor {
                rgb: u32::MAX,
                lab: [0.0; 3],
                bucket: 0
            };
            cache_size
        ];
        for (x, y, area) in crop.fragments() {
            let offset = (y * image.width as usize + x) * 4;
            let pixel = &image.rgba[offset..offset + 4];
            let weight = area * (f64::from(pixel[3]) / 255.0);
            if weight == 0.0 {
                continue;
            }
            let rgb = u32::from_be_bytes([0, pixel[0], pixel[1], pixel[2]]);
            let index =
                ((u64::from(rgb.wrapping_mul(2654435761)) * cache_size as u64) >> 32) as usize;
            let cached = &mut cache[index];
            if cached.rgb != rgb {
                let lab = to_oklab([pixel[0], pixel[1], pixel[2]].map(f64::from));
                let key = lab.map(|coordinate| (coordinate / 0.01).floor() as i16);
                let bucket = *slots.entry(key).or_insert_with(|| {
                    buckets.push((key, Moment::default()));
                    buckets.len() - 1
                });
                *cached = CachedColor { rgb, lab, bucket };
            }
            buckets[cached.bucket].1.add(cached.lab, weight);
            pixel_clusters[(y - source_y) * width + x - source_x] = cached.bucket as u32;
        }
        let mut buckets: Vec<_> = buckets
            .into_iter()
            .enumerate()
            .map(|(slot, (key, m))| Bucket {
                slot,
                key,
                weight: m.weight,
                center: m.mean(),
            })
            .collect();
        buckets.sort_unstable_by_key(|b| b.key);
        let mut bucket_to_leaf = vec![0; buckets.len()];
        let mut leaves = Vec::new();
        if !buckets.is_empty() {
            split_tree(
                &mut buckets,
                merge_radius.powi(2),
                &mut leaves,
                &mut bucket_to_leaf,
            );
        }
        // Source-only ties use the smallest constituent bucket key, regardless of
        // which variance axis happened to split first.
        let mut order: Vec<_> = (0..leaves.len()).collect();
        order.sort_unstable_by_key(|&leaf| leaves[leaf].first_key);
        let mut canonical_id = vec![0; leaves.len()];
        let mut centers = Vec::with_capacity(leaves.len());
        let mut weights = Vec::with_capacity(leaves.len());
        for (id, leaf) in order.into_iter().enumerate() {
            canonical_id[leaf] = id;
            centers.push(leaves[leaf].representative);
            weights.push(leaves[leaf].weight);
        }
        for pixel in &mut pixel_clusters {
            if *pixel != u32::MAX {
                *pixel = canonical_id[bucket_to_leaf[*pixel as usize]] as u32;
            }
        }
        Ok(Self {
            centers,
            weights,
            grid,
            image,
            crop,
            source_x,
            source_y,
            width,
            height,
            pixel_clusters,
            tally: RefCell::default(),
        })
    }

    /// Only the part of the source inside the crop may supply corner colors.
    pub fn pixel_cluster(&self, x: i64, y: i64) -> Option<usize> {
        let col = usize::try_from(x).ok()?.checked_sub(self.source_x)?;
        let row = usize::try_from(y).ok()?.checked_sub(self.source_y)?;
        if col >= self.width || row >= self.height {
            return None;
        }
        let cluster = self.pixel_clusters[row * self.width + col];
        let alpha = self.image.rgba[(y as usize * self.image.width as usize + x as usize) * 4 + 3];
        (alpha >= 128 && cluster != u32::MAX).then_some(cluster as usize)
    }

    /// Returns the alpha-mask decision and fills a reusable sparse list with the
    /// unthresholded area × alpha / 255 votes, even for a transparent footprint.
    pub fn votes(
        &self,
        x: usize,
        y: usize,
        sub: Option<(usize, usize)>,
        out: &mut Vec<(usize, f64)>,
    ) -> Footprint {
        out.clear();
        if self.centers.is_empty() {
            return Footprint {
                visible: false,
                uniform_mask: true,
            };
        }
        let (factor, sx, sy) = sub.map_or((1, 0, 0), |(sx, sy)| (8_u64, sx as u64, sy as u64));
        let cols = (u64::from(self.grid.width) * factor) as f64;
        let rows = (u64::from(self.grid.height) * factor) as f64;
        let columns = scaled_overlaps(
            self.crop.x.fract(),
            self.crop.width,
            cols,
            x as u64 * factor + sx,
            self.width,
        );
        let lines = scaled_overlaps(
            self.crop.y.fract(),
            self.crop.height,
            rows,
            y as u64 * factor + sy,
            self.height,
        );
        let mut tally = self.tally.borrow_mut();
        // An all-transparent source never needs a scratch tally.
        tally.resize(self.weights.len(), 0.0);
        let mut alpha_excess = 0.0;
        let (mut min_alpha, mut max_alpha) = (u8::MAX, 0);
        for (dy, h) in lines {
            let pixel_row = dy * self.width;
            let image_row = (dy + self.source_y) * self.image.width as usize + self.source_x;
            for (dx, w) in columns.clone() {
                let area = w * h;
                if area == 0.0 {
                    continue;
                }
                let alpha = self.image.rgba[(image_row + dx) * 4 + 3];
                min_alpha = min_alpha.min(alpha);
                max_alpha = max_alpha.max(alpha);
                alpha_excess += area * (f64::from(alpha) - 128.0);
                if alpha == 0 {
                    continue;
                }
                let id = self.pixel_clusters[pixel_row + dx];
                if id == u32::MAX {
                    continue; // No representable source weight in the clipped crop.
                }
                let id = id as usize;
                if tally[id] == 0.0 {
                    out.push((id, 0.0));
                }
                tally[id] += area * f64::from(alpha);
            }
        }
        let unit = 1.0 / (cols * rows * 255.0);
        for (id, weight) in out.iter_mut() {
            *weight = std::mem::take(&mut tally[*id]) * unit;
        }
        out.sort_unstable_by_key(|&(id, _)| id);
        Footprint {
            visible: !out.is_empty() && alpha_excess >= 0.0,
            uniform_mask: min_alpha >= 128 || max_alpha < 128,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_majority_bin_anchors_the_leaf_color_while_a_balanced_blend_keeps_its_mean() {
        for (weights, expected) in [([8.0, 2.0], 0.500), ([5.0, 5.0], 0.505)] {
            let mut buckets: [Bucket; 2] = std::array::from_fn(|slot| Bucket {
                key: [50 + slot as i16, 0, 0],
                slot,
                center: [[0.500, 0.510][slot], 0.0, 0.0],
                weight: weights[slot],
            });
            let mut leaves = Vec::new();
            split_tree(&mut buckets, 0.06_f64.powi(2), &mut leaves, &mut [0; 2]);
            assert_eq!(leaves.len(), 1);
            assert!((leaves[0].representative[0] - expected).abs() < 1e-12);
        }
    }

    #[test]
    fn split_uses_all_three_coordinates_when_sorting_on_lightness() {
        // Lightness-only SSE would cut after bucket 2. Joint SSE cuts after 3.
        let labs = [
            [0., 0., 0.],
            [0.15, 0., 0.],
            [0.25, 0., 0.],
            [0.41, 0., 0.23],
        ];
        let mut buckets: Vec<_> = labs
            .into_iter()
            .enumerate()
            .map(|(slot, center)| Bucket {
                key: [slot as i16, 0, 0],
                slot,
                center,
                weight: 1.0,
            })
            .collect();
        let mut membership = [usize::MAX; 4];
        let mut leaves = Vec::new();
        split_tree(&mut buckets, 0.14_f64.powi(2), &mut leaves, &mut membership);
        assert_eq!(membership, [0, 0, 0, 1]);
        assert_eq!(leaves[0].weight, 3.0);
    }

    #[test]
    fn true_oklab_means_determine_radius_pruning() {
        // 120 and 126 are ~0.02 apart, and 120 and 170 are ~0.17 apart.
        let rgba = [120, 126, 142, 151, 170, 200, 204, 235].map(|v| [v, v, v, 255]);
        let image = RgbaImage {
            width: 8,
            height: 1,
            rgba: rgba.as_flattened(),
        };
        let crop = CropRegion {
            x: 0.0,
            y: 0.0,
            width: 8.0,
            height: 1.0,
        };
        let grid = GridSize {
            width: 8,
            height: 1,
        };
        let counts: Vec<_> = (2..=12)
            .map(|step| {
                let source =
                    ClusterSource::new(image, crop, grid, f64::from(step) / 100.0).unwrap();
                assert_eq!(source.weights.iter().sum::<f64>(), 8.0);
                source.centers.len()
            })
            .collect();
        assert!(counts.windows(2).all(|w| w[1] <= w[0]));
        assert!(counts[0] > counts[10]);
    }

    #[test]
    fn fractional_crop_weights_all_visible_source_and_subcells_partition_it() {
        let rgba = [
            [0, 0, 0, 255],
            [255, 255, 255, 128],
            [255, 255, 255, 64],
            [255, 0, 0, 0],
        ];
        let image = RgbaImage {
            width: 2,
            height: 2,
            rgba: rgba.as_flattened(),
        };
        let crop = CropRegion {
            x: 0.25,
            y: 0.5,
            width: 1.5,
            height: 1.5,
        };
        let grid = GridSize {
            width: 1,
            height: 1,
        };
        let source = ClusterSource::new(image, crop, grid, 0.06).unwrap();
        let mut votes = Vec::new();
        assert!(!source.votes(0, 0, None, &mut votes).visible);
        let expected = [0.375, (0.375 * 128.0 + 0.75 * 64.0) / 255.0];
        assert_eq!(source.centers.len(), expected.len());
        let mut from_subcells = [0.0; 2];
        for (id, &weight) in expected.iter().enumerate() {
            assert!((votes[id].1 - weight).abs() < 1e-12);
            assert!((source.weights[id] - weight).abs() < 1e-12);
        }
        for y in 0..8 {
            for x in 0..8 {
                source.votes(0, 0, Some((x, y)), &mut votes);
                for &(id, w) in &votes {
                    from_subcells[id] += w;
                }
            }
        }
        for (actual, expected) in from_subcells.into_iter().zip(expected) {
            assert!((actual - expected).abs() < 1e-12);
        }
    }
}

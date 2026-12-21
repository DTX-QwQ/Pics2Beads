use crate::cluster_source::ClusterSource;
use crate::cluster_vote::{vote, Coverage};
use crate::quantize::{nearest, Lab};
use crate::{reserved_vec, ConvertError, ConvertOptions, CropRegion, GridSize, RgbaImage};

/// The classic strategy keeps its area-averaged samples. Only cells with
/// directional source evidence get a physical swatch from the edge vote.
pub(super) struct ClassicEdges<'a> {
    source: ClusterSource<'a>,
    coverage: Coverage,
}

impl<'a> ClassicEdges<'a> {
    pub fn new(
        image: RgbaImage<'a>,
        crop: CropRegion,
        grid: GridSize,
        len: usize,
    ) -> Result<Option<Self>, ConvertError> {
        // Use the finest supported merge radius for source evidence, independently
        // of the user's controls for the cluster-outline strategy.
        let source = ClusterSource::new(image, crop, grid, 0.02)?;
        if source.centers.len() < 2 {
            return Ok(None);
        }
        Ok(Coverage::new(&source, len)?.map(|coverage| Self { source, coverage }))
    }

    pub fn vote(
        &self,
        colors: &[Lab],
        candidates: impl Iterator<Item = usize> + Clone,
        options: ConvertOptions,
        base: &[u32],
    ) -> Result<Vec<u32>, ConvertError> {
        let mapping: Vec<_> = self
            .source
            .centers
            .iter()
            .map(|&center| nearest(center, colors, candidates.clone()))
            .collect();
        let winners = vote(
            &self.source,
            &self.coverage,
            &mapping,
            colors,
            options,
            Some(base),
        )?;
        let mut overrides = reserved_vec(winners.len())?;
        overrides.extend(
            winners
                .into_iter()
                .map(|winner| if winner.protected { winner.color } else { 0 }),
        );
        Ok(overrides)
    }
}

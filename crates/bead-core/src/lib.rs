//! 从原图 RGBA 和有序色卡生成可逐格摆放的拼豆矩阵。

mod classic_edges;
mod cleanup;
mod cluster_outline;
mod cluster_source;
mod cluster_vote;
mod quantize;
mod sampling;
mod spurs;

use std::fmt;

/// 从左上角起按行排列的 8 位 sRGB 像素，alpha 未预乘。
#[derive(Clone, Copy, Debug)]
pub struct RgbaImage<'a> {
    pub width: u32,
    pub height: u32,
    pub rgba: &'a [u8],
}

/// 原图像素坐标中的矩形，包含左、上边界，不包含右、下边界。
#[derive(Clone, Copy, Debug)]
pub struct CropRect {
    pub x: u32,
    pub y: u32,
    pub width: u32,
    pub height: u32,
}

/// 原图像素坐标，允许裁剪边界落在一个像素内部。
#[derive(Clone, Copy, Debug)]
pub struct CropRegion {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

impl From<CropRect> for CropRegion {
    fn from(rect: CropRect) -> Self {
        Self {
            x: rect.x.into(),
            y: rect.y.into(),
            width: rect.width.into(),
            height: rect.height.into(),
        }
    }
}

impl CropRegion {
    fn integer_rect(self) -> Option<CropRect> {
        [self.x, self.y, self.width, self.height]
            .iter()
            .all(|v| v.fract() == 0.0)
            .then_some(CropRect {
                x: self.x as u32,
                y: self.y as u32,
                width: self.width as u32,
                height: self.height as u32,
            })
    }

    fn fragments(self) -> impl Iterator<Item = (usize, usize, f64)> {
        let right = self.x + self.width;
        let bottom = self.y + self.height;
        (self.y.floor() as usize..bottom.ceil() as usize).flat_map(move |y| {
            let dy = bottom.min((y + 1) as f64) - self.y.max(y as f64);
            (self.x.floor() as usize..right.ceil() as usize).map(move |x| {
                let dx = right.min((x + 1) as f64) - self.x.max(x as f64);
                (x, y, dx * dy)
            })
        })
    }
}

/// 图纸的列数与行数，可分别指定。
#[derive(Clone, Copy, Debug)]
pub struct GridSize {
    pub width: u32,
    pub height: u32,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ColorLimit {
    Max(usize),
    All,
}

impl Default for ColorLimit {
    fn default() -> Self {
        Self::Max(32)
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum ConversionMode {
    Classic,
    #[default]
    ClusterOutline,
}

#[derive(Clone, Copy, Debug)]
pub struct ConvertOptions {
    pub max_colors: ColorLimit,
    pub dither: bool,
    pub cleanup: bool,
    pub mode: ConversionMode,
    pub merge_radius: f64,
    pub protect_lines: bool,
    /// Detect source boundaries, weight area votes and repair supported one-cell gaps.
    pub edge_enhancement: bool,
    /// Trace connected bends when reducing, or choose a neighboring pixel when enlarging.
    pub rot_sprite_contour: bool,
    /// Give a small, high-contrast mark straddling several cells one owner.
    pub rot_sprite_points: bool,
    pub fix_spurs: bool,
}

impl ConvertOptions {
    /// The area-averaging strategy used by existing documents and the original WASM API.
    pub fn classic() -> Self {
        Self {
            mode: ConversionMode::Classic,
            ..Self::default()
        }
    }
}

impl Default for ConvertOptions {
    fn default() -> Self {
        Self {
            max_colors: ColorLimit::default(),
            dither: false,
            cleanup: false,
            mode: ConversionMode::default(),
            merge_radius: 0.06,
            protect_lines: true,
            edge_enhancement: false,
            rot_sprite_contour: false,
            rot_sprite_points: false,
            fix_spurs: false,
        }
    }
}

#[derive(Debug, PartialEq, Eq)]
pub struct ConversionResult {
    pub matrix: Vec<u32>,
    /// 原图色簇的数量，与成品矩阵中用到的色号数量独立。
    pub source_cluster_count: Option<usize>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ConvertError {
    InvalidImage,
    InvalidCrop,
    EmptyGrid,
    GridTooLarge,
    EmptyPalette,
    PaletteTooLarge,
    ZeroColorLimit,
    InvalidMergeRadius,
    InvalidPaletteIndex,
}

impl fmt::Display for ConvertError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self {
            Self::InvalidImage => "原图宽高应为正整数，RGBA 长度应等于宽 × 高 × 4。",
            Self::InvalidCrop => "裁剪区应有正宽高，且完全位于原图内。",
            Self::EmptyGrid => "图纸的宽和高应为正整数格数。",
            Self::GridTooLarge => "转换所需空间超出可用容量。",
            Self::EmptyPalette => "色卡至少应包含一个可用色号。",
            Self::PaletteTooLarge => "色号数超出矩阵索引范围。",
            Self::ZeroColorLimit => "最多用色应为正整数。",
            Self::InvalidMergeRadius => "合并半径应为 0.02 到 0.12 之间的有限数。",
            Self::InvalidPaletteIndex => "可用色号索引必须指向作品色卡中的色号。",
        })
    }
}

impl std::error::Error for ConvertError {}

fn reserved_vec<T>(capacity: usize) -> Result<Vec<T>, ConvertError> {
    let mut buffer = Vec::new();
    buffer
        .try_reserve_exact(capacity)
        .map_err(|_| ConvertError::GridTooLarge)?;
    Ok(buffer)
}

/// 按色卡快照的原始顺序传入 RGB。返回矩阵按 `y * width + x` 寻址，
/// 0 表示空格，正整数是快照中从 1 开始的索引。
///
/// ```
/// use bead_core::{convert, ConvertOptions, CropRect, GridSize, RgbaImage};
///
/// let rgba = [255, 0, 0, 255, 0, 0, 255, 255, 255, 0, 0, 0, 0, 0, 255, 255];
/// let matrix = convert(
///     RgbaImage { width: 2, height: 2, rgba: &rgba },
///     CropRect { x: 0, y: 0, width: 2, height: 2 },
///     GridSize { width: 2, height: 2 },
///     &[[255, 0, 0], [0, 0, 255]],
///     ConvertOptions::default(),
/// )?;
/// assert_eq!(matrix, [1, 2, 0, 2]);
/// # Ok::<(), bead_core::ConvertError>(())
/// ```
pub fn convert(
    image: RgbaImage<'_>,
    crop: CropRect,
    grid: GridSize,
    palette: &[[u8; 3]],
    options: ConvertOptions,
) -> Result<Vec<u32>, ConvertError> {
    Ok(convert_with_details(image, crop, grid, palette, options)?.matrix)
}

/// 从同一份原图及有序可用色卡转换，额外返回本次源图聚类的统计。
pub fn convert_with_details(
    image: RgbaImage<'_>,
    crop: impl Into<CropRegion>,
    grid: GridSize,
    palette: &[[u8; 3]],
    options: ConvertOptions,
) -> Result<ConversionResult, ConvertError> {
    if !matches_rgba_size(image.width, image.height, image.rgba.len()) {
        return Err(ConvertError::InvalidImage);
    }
    let crop = crop.into();
    if !(crop.x >= 0.0
        && crop.y >= 0.0
        && crop.width > 0.0
        && crop.height > 0.0
        && crop.width.is_normal()
        && crop.height.is_normal()
        && (crop.width * crop.height).is_normal()
        && crop.x + crop.width > crop.x
        && crop.y + crop.height > crop.y
        && crop.x + crop.width <= f64::from(image.width)
        && crop.y + crop.height <= f64::from(image.height))
    {
        return Err(ConvertError::InvalidCrop);
    }
    if grid.width == 0 || grid.height == 0 {
        return Err(ConvertError::EmptyGrid);
    }
    if palette.is_empty() {
        return Err(ConvertError::EmptyPalette);
    }
    if palette.len() > u32::MAX as usize {
        return Err(ConvertError::PaletteTooLarge);
    }
    let max_colors = match options.max_colors {
        ColorLimit::Max(0) => return Err(ConvertError::ZeroColorLimit),
        ColorLimit::Max(k) => k.min(palette.len()),
        ColorLimit::All => palette.len(),
    };
    if !(0.02..=0.12).contains(&options.merge_radius) {
        return Err(ConvertError::InvalidMergeRadius);
    }
    match options.mode {
        ConversionMode::ClusterOutline => {
            cluster_outline::convert(image, crop, grid, palette, max_colors, options)
        }
        ConversionMode::Classic => convert_classic(image, crop, grid, palette, max_colors, options),
    }
}

fn convert_classic(
    image: RgbaImage<'_>,
    crop: CropRegion,
    grid: GridSize,
    palette: &[[u8; 3]],
    max_colors: usize,
    options: ConvertOptions,
) -> Result<ConversionResult, ConvertError> {
    let samples = match crop.integer_rect() {
        Some(rect) => sampling::sample(&image, rect, grid)?,
        None => sampling::sample_fractional(&image, crop, grid)?,
    };
    let sprite = options.rot_sprite_contour || options.rot_sprite_points;
    let edges = if (options.edge_enhancement || sprite)
        && palette.len() > 1
        && samples.iter().any(Option::is_some)
    {
        classic_edges::ClassicEdges::new(image, crop, grid, samples.len())?
    } else {
        None
    };
    let (mut matrix, protected) = quantize::map_colors(
        samples,
        palette,
        grid.width as usize,
        max_colors,
        options,
        edges,
    )?;
    if options.fix_spurs {
        spurs::refine(&mut matrix, image, crop, grid, palette, |i| {
            sprite && protected.get(i).is_some_and(|&c| c != 0)
        });
    }
    Ok(ConversionResult {
        matrix,
        source_cluster_count: None,
    })
}

/// 可用集合使用完整色卡中的一基索引。即使传入顺序不同，平票和成品索引
/// 也始终以作品的色卡快照为准。
pub fn convert_with_available(
    image: RgbaImage<'_>,
    crop: impl Into<CropRegion>,
    grid: GridSize,
    palette: &[[u8; 3]],
    available: &[u32],
    options: ConvertOptions,
) -> Result<ConversionResult, ConvertError> {
    if palette.len() > u32::MAX as usize {
        return Err(ConvertError::PaletteTooLarge);
    }
    let mut indices = available.to_vec();
    indices.sort_unstable();
    indices.dedup();
    let mut candidates = Vec::with_capacity(indices.len());
    for &i in &indices {
        let index = i.checked_sub(1).ok_or(ConvertError::InvalidPaletteIndex)?;
        candidates.push(
            *palette
                .get(index as usize)
                .ok_or(ConvertError::InvalidPaletteIndex)?,
        );
    }
    let mut result = convert_with_details(image, crop, grid, &candidates, options)?;
    for value in &mut result.matrix {
        if *value != 0 {
            *value = indices[*value as usize - 1];
        }
    }
    Ok(result)
}

/// 非空图像每个像素必须恰有四个字节。乘法溢出时不能构成有效缓冲区。
pub fn matches_rgba_size(width: u32, height: u32, byte_len: usize) -> bool {
    width != 0
        && height != 0
        && (width as usize)
            .checked_mul(height as usize)
            .and_then(|pixels| pixels.checked_mul(4))
            == Some(byte_len)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn checks_pixel_buffer_dimensions() {
        assert!(matches_rgba_size(400, 300, 480_000));
        assert!(!matches_rgba_size(400, 300, 479_999));
        assert!(!matches_rgba_size(0, 300, 0));
        assert!(!matches_rgba_size(u32::MAX, u32::MAX, 0));
    }

    #[test]
    fn subset_keeps_snapshot_order_indices_and_transparency_in_both_modes() {
        let pixels = [[0, 255, 0, 0], [250, 250, 250, 255], [0, 0, 0, 255]];
        let image = RgbaImage {
            width: 3,
            height: 1,
            rgba: pixels.as_flattened(),
        };
        let crop = CropRect {
            x: 0,
            y: 0,
            width: 3,
            height: 1,
        };
        let grid = GridSize {
            width: 3,
            height: 1,
        };
        let palette = [[1; 3], [255; 3], [255; 3], [0; 3]];
        for mode in [ConversionMode::Classic, ConversionMode::ClusterOutline] {
            let options = ConvertOptions {
                mode,
                ..Default::default()
            };
            let run = |indices: &[u32]| {
                convert_with_available(image, crop, grid, &palette, indices, options)
            };
            assert_eq!(run(&[4, 3, 2]).unwrap().matrix, [0, 2, 4]);
            assert_eq!(run(&[]), Err(ConvertError::EmptyPalette));
            assert_eq!(run(&[0]), Err(ConvertError::InvalidPaletteIndex));
            assert_eq!(run(&[5]), Err(ConvertError::InvalidPaletteIndex));
        }
    }

    #[test]
    fn rejects_invalid_inputs_before_conversion() {
        let image = RgbaImage {
            width: 1,
            height: 1,
            rgba: &[0; 4],
        };
        let crop = CropRect {
            x: 0,
            y: 0,
            width: 1,
            height: 1,
        };
        let grid = GridSize {
            width: 1,
            height: 1,
        };
        let palette = &[[0; 3]];
        let options = ConvertOptions::default();
        assert_eq!(
            convert(
                RgbaImage {
                    rgba: &[0; 3],
                    ..image
                },
                crop,
                grid,
                palette,
                options
            ),
            Err(ConvertError::InvalidImage),
        );
        for invalid in [
            CropRect {
                x: u32::MAX,
                ..crop
            },
            CropRect { height: 0, ..crop },
        ] {
            assert_eq!(
                convert(image, invalid, grid, palette, options),
                Err(ConvertError::InvalidCrop)
            );
        }
        assert_eq!(
            convert(image, crop, GridSize { width: 0, ..grid }, palette, options),
            Err(ConvertError::EmptyGrid)
        );
        assert_eq!(
            convert(image, crop, grid, &[], options),
            Err(ConvertError::EmptyPalette)
        );
        assert_eq!(
            convert(
                image,
                crop,
                grid,
                palette,
                ConvertOptions {
                    max_colors: ColorLimit::Max(0),
                    ..options
                }
            ),
            Err(ConvertError::ZeroColorLimit),
        );
        let enormous = GridSize {
            width: u32::MAX,
            height: u32::MAX,
        };
        assert_eq!(
            convert(image, crop, enormous, palette, options),
            Err(ConvertError::GridTooLarge)
        );
    }
}

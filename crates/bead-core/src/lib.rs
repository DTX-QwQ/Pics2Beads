//! 从原图 RGBA 和有序色卡生成可逐格摆放的拼豆矩阵。

mod cleanup;
mod quantize;
mod sampling;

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

#[derive(Clone, Copy, Debug, Default)]
pub struct ConvertOptions {
    pub max_colors: ColorLimit,
    pub dither: bool,
    pub cleanup: bool,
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
        })
    }
}

impl std::error::Error for ConvertError {}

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
    if !matches_rgba_size(image.width, image.height, image.rgba.len()) {
        return Err(ConvertError::InvalidImage);
    }
    if crop.width == 0
        || crop.height == 0
        || crop.width > image.width.saturating_sub(crop.x)
        || crop.height > image.height.saturating_sub(crop.y)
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

    let mut samples = sampling::sample(&image, crop, grid)?;
    let width = grid.width as usize;
    let matrix = quantize::map_colors(&mut samples, palette, width, max_colors, options.dither)?;
    if options.cleanup {
        drop(samples);
        return cleanup::clean_isolated(&matrix, width);
    }
    Ok(matrix)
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

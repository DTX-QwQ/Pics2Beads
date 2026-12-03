use bead_core::{convert, ColorLimit, ConvertOptions, CropRect, GridSize, RgbaImage};
use wasm_bindgen::prelude::*;

/// 供 JS 在传递原图像素之前核对缓冲区大小。
#[wasm_bindgen(js_name = matchesRgbaSize)]
pub fn matches_rgba_size(width: f64, height: f64, byte_len: f64) -> bool {
    let (Some(width), Some(height)) = (dimension(width), dimension(height)) else {
        return false;
    };
    byte_len.fract() == 0.0
        && (0.0..=f64::from(u32::MAX)).contains(&byte_len)
        && bead_core::matches_rgba_size(width, height, byte_len as usize)
}

// JS numbers must be checked before any wasm32 integer cast (which would truncate or wrap).
fn dimension(value: f64) -> Option<u32> {
    (value.fract() == 0.0 && (1.0..=f64::from(u32::MAX)).contains(&value)).then_some(value as u32)
}

/// 一张已解码的原图。在 Worker 中保留它可避免每次调参都搬运整张图。
#[wasm_bindgen]
pub struct BeadImage {
    width: u32,
    height: u32,
    rgba: Vec<u8>,
}

#[wasm_bindgen]
impl BeadImage {
    #[wasm_bindgen(constructor)]
    pub fn new(width: f64, height: f64, rgba: Vec<u8>) -> Result<BeadImage, JsError> {
        let width = dimension(width).ok_or_else(|| JsError::new("原图宽度应为有效的正整数。"))?;
        let height = dimension(height).ok_or_else(|| JsError::new("原图高度应为有效的正整数。"))?;
        if !bead_core::matches_rgba_size(width, height, rgba.len()) {
            return Err(JsError::new("原图 RGBA 长度应等于宽 × 高 × 4。"));
        }
        Ok(Self {
            width,
            height,
            rgba,
        })
    }

    /// RGB 三字节一组，顺序与色卡快照一致。省略 max_colors 表示全色。
    pub fn convert(
        &self,
        width: f64,
        height: f64,
        rgb: &[u8],
        dither: JsValue,
        cleanup: JsValue,
        max_colors: Option<f64>,
    ) -> Result<Vec<u32>, JsError> {
        let grid = GridSize {
            width: dimension(width).ok_or_else(|| JsError::new("图纸宽度应为有效的正整数。"))?,
            height: dimension(height).ok_or_else(|| JsError::new("图纸高度应为有效的正整数。"))?,
        };
        let (palette, remaining) = rgb.as_chunks::<3>();
        if !remaining.is_empty() {
            return Err(JsError::new("色卡 RGB 数组长度应为 3 的倍数。"));
        }
        let max_colors = match max_colors {
            None => ColorLimit::All,
            Some(k) if k.fract() == 0.0 && (1.0..=9_007_199_254_740_991.0).contains(&k) => {
                ColorLimit::Max(k.min(palette.len() as f64) as usize)
            }
            Some(_) => return Err(JsError::new("最多用色应为正的安全整数。")),
        };
        let options = ConvertOptions {
            max_colors,
            dither: dither
                .as_bool()
                .ok_or_else(|| JsError::new("抖动开关应为布尔值。"))?,
            cleanup: cleanup
                .as_bool()
                .ok_or_else(|| JsError::new("清理开关应为布尔值。"))?,
        };
        let image = RgbaImage {
            width: self.width,
            height: self.height,
            rgba: &self.rgba,
        };
        let crop = CropRect {
            x: 0,
            y: 0,
            width: image.width,
            height: image.height,
        };
        let matrix = convert(image, crop, grid, palette, options)
            .map_err(|error| JsError::new(&error.to_string()))?;
        if (grid.width as usize).checked_mul(grid.height as usize) != Some(matrix.len())
            || matrix.iter().any(|&index| index as usize > palette.len())
        {
            return Err(JsError::new("生成的图纸长度或色卡索引有误。"));
        }
        Ok(matrix)
    }
}

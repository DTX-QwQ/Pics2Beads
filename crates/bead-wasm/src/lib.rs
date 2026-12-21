use bead_core::{
    convert_with_available, convert_with_details, ColorLimit, ConversionMode, ConvertOptions,
    CropRegion, GridSize, RgbaImage,
};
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

// Check JS numbers before wasm32 integer casts, which would truncate or wrap.
fn dimension(value: f64) -> Option<u32> {
    (value.fract() == 0.0 && (1.0..=f64::from(u32::MAX)).contains(&value)).then_some(value as u32)
}

fn color_limit(value: Option<f64>) -> Result<ColorLimit, JsError> {
    match value {
        None => Ok(ColorLimit::All),
        Some(k) if k.fract() == 0.0 && (1.0..=9_007_199_254_740_991.0).contains(&k) => {
            Ok(ColorLimit::Max(k as usize))
        }
        Some(_) => Err(JsError::new("最多用色应为正的安全整数。")),
    }
}

fn flag(value: JsValue, name: &str) -> Result<bool, JsError> {
    value
        .as_bool()
        .ok_or_else(|| JsError::new(&format!("{name}开关应为布尔值。")))
}

fn optional_flag(value: JsValue, name: &str) -> Result<bool, JsError> {
    if value.is_undefined() {
        Ok(false)
    } else {
        flag(value, name)
    }
}

#[wasm_bindgen(typescript_custom_section)]
const SETTINGS_TYPE: &str = r#"
export interface ConversionSettings {
    mode: 'classic' | 'clusterOutline';
    mergeRadius: number;
    protectLines: boolean;
    edgeEnhancement?: boolean;
    rotSpriteContour?: boolean;
    rotSpritePoints?: boolean;
    fixSpurs?: boolean;
    dither: boolean;
    cleanup: boolean;
    maxColors: number | 'all';
    availableIndices?: Uint32Array;
}
"#;

#[wasm_bindgen]
extern "C" {
    #[wasm_bindgen(typescript_type = "ConversionSettings")]
    pub type ConversionSettings;

    #[wasm_bindgen(method, getter)]
    fn mode(settings: &ConversionSettings) -> JsValue;
    #[wasm_bindgen(method, getter, js_name = mergeRadius)]
    fn merge_radius(settings: &ConversionSettings) -> JsValue;
    #[wasm_bindgen(method, getter, js_name = protectLines)]
    fn protect_lines(settings: &ConversionSettings) -> JsValue;
    #[wasm_bindgen(method, getter, js_name = edgeEnhancement)]
    fn edge_enhancement(settings: &ConversionSettings) -> JsValue;
    #[wasm_bindgen(method, getter, js_name = rotSpriteContour)]
    fn rot_sprite_contour(settings: &ConversionSettings) -> JsValue;
    #[wasm_bindgen(method, getter, js_name = rotSpritePoints)]
    fn rot_sprite_points(settings: &ConversionSettings) -> JsValue;
    #[wasm_bindgen(method, getter, js_name = fixSpurs)]
    fn fix_spurs(settings: &ConversionSettings) -> JsValue;
    #[wasm_bindgen(method, getter, js_name = maxColors)]
    fn max_colors(settings: &ConversionSettings) -> JsValue;
    #[wasm_bindgen(method, getter, js_name = availableIndices)]
    fn available_indices(settings: &ConversionSettings) -> Option<Vec<u32>>;
    #[wasm_bindgen(method, getter)]
    fn dither(settings: &ConversionSettings) -> JsValue;
    #[wasm_bindgen(method, getter)]
    fn cleanup(settings: &ConversionSettings) -> JsValue;
}

#[wasm_bindgen]
pub struct WasmPattern {
    matrix: Vec<u32>,
    source_cluster_count: Option<usize>,
}

#[wasm_bindgen]
impl WasmPattern {
    #[wasm_bindgen(getter, js_name = sourceClusterCount)]
    pub fn source_cluster_count(&self) -> Option<usize> {
        self.source_cluster_count
    }

    /// 将矩阵所有权交给 JS 的 Uint32Array。
    #[wasm_bindgen(js_name = takeMatrix)]
    pub fn take_matrix(&mut self) -> Vec<u32> {
        std::mem::take(&mut self.matrix)
    }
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

    /// 经典转换入口。省略 max_colors 表示全色。
    pub fn convert(
        &self,
        width: f64,
        height: f64,
        rgb: &[u8],
        dither: JsValue,
        cleanup: JsValue,
        max_colors: Option<f64>,
    ) -> Result<Vec<u32>, JsError> {
        let options = ConvertOptions {
            max_colors: color_limit(max_colors)?,
            dither: flag(dither, "抖动")?,
            cleanup: flag(cleanup, "清理")?,
            ..ConvertOptions::classic()
        };
        let crop = CropRegion {
            x: 0.0,
            y: 0.0,
            width: f64::from(self.width),
            height: f64::from(self.height),
        };
        Ok(self.run(width, height, rgb, crop, options, None)?.matrix)
    }

    /// RGB 按完整快照顺序排列，crop 依次为像素坐标 x、y、宽、高，可带小数。
    #[wasm_bindgen(js_name = convertPattern)]
    pub fn convert_pattern(
        &self,
        width: f64,
        height: f64,
        rgb: &[u8],
        settings: &ConversionSettings,
        crop: &[f64],
    ) -> Result<WasmPattern, JsError> {
        let &[x, y, crop_width, crop_height] = crop else {
            return Err(JsError::new("裁剪区应包含起点与宽高四个数值。"));
        };
        let crop = CropRegion {
            x,
            y,
            width: crop_width,
            height: crop_height,
        };
        let limit = settings.max_colors();
        let max_colors = if limit.as_string().as_deref() == Some("all") {
            ColorLimit::All
        } else {
            color_limit(Some(
                limit
                    .as_f64()
                    .ok_or_else(|| JsError::new("最多用色应为正整数或全色。"))?,
            ))?
        };
        let mode = match settings.mode().as_string().as_deref() {
            Some("classic") => ConversionMode::Classic,
            Some("clusterOutline") => ConversionMode::ClusterOutline,
            _ => return Err(JsError::new("转换模式无效。")),
        };
        self.run(
            width,
            height,
            rgb,
            crop,
            ConvertOptions {
                mode,
                max_colors,
                merge_radius: settings
                    .merge_radius()
                    .as_f64()
                    .ok_or_else(|| JsError::new("合并半径应为数值。"))?,
                protect_lines: flag(settings.protect_lines(), "保护细线")?,
                edge_enhancement: optional_flag(settings.edge_enhancement(), "边缘增强")?,
                rot_sprite_contour: optional_flag(settings.rot_sprite_contour(), "RotSprite 轮廓")?,
                rot_sprite_points: optional_flag(
                    settings.rot_sprite_points(),
                    "RotSprite 单点恢复",
                )?,
                fix_spurs: optional_flag(settings.fix_spurs(), "修整边缘毛刺")?,
                dither: flag(settings.dither(), "抖动")?,
                cleanup: flag(settings.cleanup(), "清理")?,
            },
            settings.available_indices().as_deref(),
        )
    }
}

impl BeadImage {
    fn run(
        &self,
        width: f64,
        height: f64,
        rgb: &[u8],
        crop: CropRegion,
        options: ConvertOptions,
        available: Option<&[u32]>,
    ) -> Result<WasmPattern, JsError> {
        let grid = GridSize {
            width: dimension(width).ok_or_else(|| JsError::new("图纸宽度应为有效的正整数。"))?,
            height: dimension(height).ok_or_else(|| JsError::new("图纸高度应为有效的正整数。"))?,
        };
        let (palette, remaining) = rgb.as_chunks::<3>();
        if !remaining.is_empty() {
            return Err(JsError::new("色卡 RGB 数组长度应为 3 的倍数。"));
        }
        let image = RgbaImage {
            width: self.width,
            height: self.height,
            rgba: &self.rgba,
        };
        let result = match available {
            Some(indices) => convert_with_available(image, crop, grid, palette, indices, options),
            None => convert_with_details(image, crop, grid, palette, options),
        }
        .map_err(|error| JsError::new(&error.to_string()))?;
        if (grid.width as usize).checked_mul(grid.height as usize) != Some(result.matrix.len())
            || result
                .matrix
                .iter()
                .any(|&index| index as usize > palette.len())
        {
            return Err(JsError::new("生成的图纸长度或色卡索引有误。"));
        }
        Ok(WasmPattern {
            matrix: result.matrix,
            source_cluster_count: result.source_cluster_count,
        })
    }
}

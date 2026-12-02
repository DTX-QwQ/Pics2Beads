use wasm_bindgen::prelude::*;

/// 供 JS 在传递原图像素之前核对缓冲区大小。
#[wasm_bindgen(js_name = matchesRgbaSize)]
pub fn matches_rgba_size(width: u32, height: u32, byte_len: usize) -> bool {
    bead_core::matches_rgba_size(width, height, byte_len)
}

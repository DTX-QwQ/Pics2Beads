//! 与浏览器无关的拼豆图像数据校验。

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
    use super::matches_rgba_size;

    #[test]
    fn checks_pixel_buffer_dimensions() {
        assert!(matches_rgba_size(400, 300, 480_000));
        assert!(!matches_rgba_size(400, 300, 479_999));
        assert!(!matches_rgba_size(0, 300, 0));
        assert!(!matches_rgba_size(u32::MAX, u32::MAX, 0));
    }
}

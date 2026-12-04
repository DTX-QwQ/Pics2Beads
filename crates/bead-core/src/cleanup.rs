use super::ConvertError;

pub(super) fn clean_isolated(
    matrix: &[u32],
    width: usize,
    protected: impl Fn(usize) -> bool,
) -> Result<Vec<u32>, ConvertError> {
    let height = matrix.len() / width;
    let mut cleaned = Vec::new();
    cleaned
        .try_reserve_exact(matrix.len())
        .map_err(|_| ConvertError::GridTooLarge)?;
    // 所有邻域只看输入矩阵，避免前面一格的替换影响后面一格。
    for (index, &color) in matrix.iter().enumerate() {
        let replacement = if color == 0 || protected(index) {
            color
        } else {
            neighbor_majority(matrix, width, height, index, color)
        };
        cleaned.push(replacement);
    }
    Ok(cleaned)
}

fn neighbor_majority(matrix: &[u32], width: usize, height: usize, index: usize, color: u32) -> u32 {
    let (x, y) = (index % width, index / width);
    let mut neighbors = [0; 8];
    let mut count = 0;
    for row in y.saturating_sub(1)..=(y + 1).min(height - 1) {
        for col in x.saturating_sub(1)..=(x + 1).min(width - 1) {
            let i = row * width + col;
            if i == index || matrix[i] == 0 {
                continue;
            }
            if matrix[i] == color {
                return color;
            }
            neighbors[count] = matrix[i];
            count += 1;
        }
    }
    // 至少两颗邻豆支持同一色号，且该色占非空邻格的严格多数时才去掉孤点。
    let occupied = &mut neighbors[..count];
    if count >= 2 {
        occupied.sort_unstable();
        let candidate = occupied[count / 2];
        if occupied.iter().filter(|&&value| value == candidate).count() > count / 2 {
            return candidate;
        }
    }
    color
}

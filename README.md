# Pics2Beads · 图片转拼豆图

一个简体中文的拼豆制图工作台。项目目标是把本地图片转换成可逐格照着摆的拼豆图纸，并按色号汇总用量。一格放一颗豆，图片和色卡在浏览器本地处理。

## 当前进度

已完成第四阶段。浏览器工作台可以把本地图片生成拼豆图纸，在画布上查看网格、按色号核对材料，并下载带图例的完整 PNG。

图纸默认长边 52 格，保持原图方向与比例，实物尺寸暂按 2.6 mm/格估算。默认最多用 32 色，抖动与孤立杂点清理可分别开启。Web Worker 通过本地 WASM 调用 Rust 核心 `bead_core::convert`。首次生成后，调整最多用色、切换色卡或更换图片会自动更新图纸，同一张原图只需解码一次。

## 本地运行

准备 Node.js 24、pnpm 12.25.1、Rust 工具链和 `wasm-pack`。首次配置 Rust 时可用 `rustup target add wasm32-unknown-unknown` 添加 WASM 编译目标，用 `cargo install wasm-pack --locked` 安装构建工具。

```sh
git clone https://github.com/DTX-QwQ/Pics2Beads.git
cd Pics2Beads
pnpm install --frozen-lockfile
pnpm dev
```

打开终端中 Vite 显示的网址。在工作台点击「导入图片」，然后在「拼豆色卡」中选择 MARD 221，或点击「导入色卡」选择本地 JSON。可以用仓库里的[示例图片](tests/fixtures/红蓝对半.png)和[红蓝测试色卡](tests/fixtures/红蓝测试色卡.json)体验。

开发和生产构建都会先生成本地 WASM 绑定。运行 `pnpm build` 可构建到 `dist/`，再用 `pnpm preview` 预览构建结果。

运行 `pnpm test:model` 检查色卡与材料统计，运行 `cargo test -p bead-core` 检查转换算法。构建后可用 `node --test crates/bead-wasm/tests/bindings.test.mjs` 直接验证生成的 WASM 绑定及其错误处理。

### 复现第一张图纸

1. 导入上面的示例图片，再点击「导入色卡」选择红蓝测试色卡。保留默认的最多 32 色，关闭抖动和清理。
2. 点击「生成图纸」。图纸为 52 × 39 格，每行从左到右各有 26 格红色和 26 格蓝色。材料清单应显示 R、B 各 1,014 颗，共 2,028 颗，实际用色为 2 色。
3. 点击「导出图纸」，打开下载的 PNG。对照网格和图例，满幅参考尺寸应为 13.52 × 10.14 cm。
4. 将「最多用色」切到自定义并输入 1。这张图的红蓝命中数相同，按色卡顺序保留 R，清单应更新为 R 共 2,028 颗。切回全色可恢复两色。

## 自定义色卡

色卡包含 `id`、`name`、`version` 和有序的 `colors`。每个颜色的 `code` 必须是唯一字符串，`hex` 使用 `#RRGGBB` 格式，`name` 可省略。请将带前导零的色号写成字符串，例如 `"001"`。

```json
{
  "id": "my-palette",
  "name": "我的色卡",
  "version": "1",
  "colors": [
    { "code": "001", "hex": "#FF0000", "name": "红" },
    { "code": "002", "hex": "#0000FF", "name": "蓝" }
  ]
}
```

## 技术栈与色卡来源

界面使用 Vue 3、TypeScript、Vite 和 Pinia。图纸数据模型位于 `src/models/`，Rust 工作区包含核心包 `bead-core` 和 WebAssembly 绑定包 `bead-wasm`。

界面和 PNG 图例使用随项目提供的 Noto Sans SC 字体子集，自定义色卡中超出子集的字符由本机字体补足。[字体许可](public/fonts/OFL.txt)

内置 MARD 221 色卡是社区整理的屏幕参考色。本仓库采用数据版本 `2026-05-19`，保留上游 MIT 许可。[上游数据](https://github.com/HansBug/pindou-color-data/blob/178dafbc9e77d3de556550dbd058270200129186/mard-221-alfonse-doudou/colors.json) · [色卡数据许可](src/data/MARD-LICENSE.txt)

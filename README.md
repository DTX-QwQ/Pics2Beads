# Pics2Beads · 图片转拼豆图

一个简体中文的拼豆制图工作台。项目目标是把本地图片转换成可逐格照着摆的拼豆图纸，并按色号汇总用量。一格放一颗豆，图片和色卡在浏览器本地处理。

## 当前进度

已完成第二阶段，可以在浏览器导入并预览本地图片、查看原图像素尺寸，以及选择内置色卡或导入自己的 JSON 色卡。代码中已有图纸矩阵和用料统计模型。图片转图纸、画布编辑和文件导出将在后续阶段接入界面。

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

内置 MARD 221 色卡是社区整理的屏幕参考色。本仓库采用数据版本 `2026-05-19`，保留上游 MIT 许可。[上游数据](https://github.com/HansBug/pindou-color-data/blob/178dafbc9e77d3de556550dbd058270200129186/mard-221-alfonse-doudou/colors.json) · [色卡数据许可](src/data/MARD-LICENSE.txt)

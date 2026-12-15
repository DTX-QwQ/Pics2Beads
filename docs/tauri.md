# 拼豆工坊 · 多端构建与验收

网页与原生应用共用 Vue 工作台、转换 Worker 和 Rust 编译的 WASM。原生包内嵌 `dist/`，从包内加载色卡、字体和转换模块。只有 Web 生产版注册离线缓存。浏览器、开发窗口与发布版各自保存当前作品，跨端请用「保存作品」和「打开作品」传递 `.pics2beads.json`。

## 2026-12-15 实测范围

本机为 Windows x64，系统版本 10.0.26300。使用 Node.js 26.14.0、pnpm 12.25.1、Rust 1.100.1、Tauri CLI 2.13.1。所有样图均来自本地。

| 平台 | 编译 | 启动 | 实际导图、编辑与导出 |
| --- | --- | --- | --- |
| Web/PWA | `pnpm build` 通过 | Chrome 158.0.8127.109 在线启动、关闭浏览器后离线重开通过 | 通过。恢复 Windows 作品，离线换图、调格数和用色，导出 PNG、PDF、CSV |
| Windows x64 | 调试版、发布版和 NSIS 安装包构建通过 | 开发窗口和独立 EXE 均启动，WebView2 158.0.4370.61，关闭进程再开恢复成功 | 两个版本均通过系统对话框导图、导入色卡、编辑、保存、重开和三种导出 |
| macOS | 未编译，缺 macOS 和 Xcode 命令行工具 | 未启动 | 未验证 |
| Linux | 未编译，WSL Ubuntu 启动报 `HCS_E_HYPERV_NOT_INSTALLED` | 未启动 | 未验证 |
| Android | 初始化停在缺少 NDK，已装 SDK 34/35 | 未启动，ADB 无设备，无可用 AVD | 未验证 |
| iOS | 未编译，缺 macOS、完整 Xcode 和 iOS SDK | 未启动 | 未验证 |

Windows 实测直接运行 EXE。NSIS 安装包未签名，未执行安装或卸载。Web 测试使用浏览器窗口和模拟触屏视口，未安装独立 PWA。文件 URI 自动化测试模拟了原生调用返回值，移动端仍需真机或模拟器验收。

## 构建

按 [Tauri 2 环境准备](https://v2.tauri.app/start/prerequisites/) 配置目标平台，按 [README](../README.md#本地运行) 安装 pnpm、Rust、WASM 目标和 wasm-pack。在项目根目录运行以下检查。

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm test:model
cargo test -p bead-core --locked
cargo fmt -p pics2-beads --check
pnpm build
node --test tests/offline.test.mjs crates/bead-wasm/tests/bindings.test.mjs
pnpm preview --host 127.0.0.1 --port 5341 --strictPort
```

本次模型、编辑、文件与导出测试 36 项，核心测试 58 项（含文档测试），WASM 和离线测试 8 项，全部通过。打开 <http://127.0.0.1:5341/>，等「可离线使用」出现。用同一浏览器配置重新打开此地址验证离线缓存。

### 桌面端

Windows 配置 MSVC 桌面 C++ 工具、Windows SDK 和 WebView2。macOS 可运行 `xcode-select --install`。Linux 需要图形会话和 WebKitGTK 4.1 等依赖，Debian/Ubuntu 可参考[官方 Linux 依赖表](https://v2.tauri.app/start/prerequisites/#linux)。

三种系统都在目标机执行以下命令。退出开发窗口后再打包。

```sh
pnpm tauri info
pnpm tauri dev
pnpm tauri build
```

开发钩子运行 `pnpm dev --mode tauri`，使用 `127.0.0.1:1420`。发布钩子运行 `pnpm build`。Windows 可双击 `target/release/pics2-beads.exe`，安装包在 `target/release/bundle/nsis/`。各平台图标由 `pnpm tauri icon public/beads.svg` 生成。

Windows 的 `pnpm tauri dev` 和 `pnpm tauri dev --no-watch` 都启动成功。关闭开发窗口时，终端显示被停止的前端子进程退出码为 `-1`，外层命令返回 0。发布版不需要 Vite 服务。

### 移动端

Android 需 JDK、Android SDK、NDK、平台工具及设备或模拟器。配置 `JAVA_HOME`、`ANDROID_HOME` 和指向具体 NDK 版本目录的 `NDK_HOME`。下例构建 ARM64 调试 APK，x86_64 模拟器可将目标改成 `x86_64`。

```sh
pnpm tauri android init
pnpm tauri android dev
pnpm tauri android build --debug --apk --target aarch64
```

iOS 需 Mac、完整 Xcode、CocoaPods、相应 Rust 目标和模拟器或设备。真机和分发构建还需配置开发团队及签名。Vite 在移动调试时读取 CLI 提供的 `TAURI_DEV_HOST`，详见[移动端开发说明](https://v2.tauri.app/develop/)。

```sh
pnpm tauri ios init
pnpm tauri ios dev
pnpm tauri ios build
```

首次执行相应的 `init` 生成本机工程。`src-tauri/gen/` 未纳入版本控制。系统选择器返回的路径或 URI 原样交给文件插件，展示名与写入位置分开处理。主窗口只声明打开、保存对话框和文件读写权限，没有配置全盘路径通配符。移动端复测时还要检查在「文件」中选图、取消、保存到文档提供方，以及从该位置重开作品。

## 对照步骤与结果

1. 在网页和原生窗口各导入[红蓝对半](../tests/fixtures/红蓝对半.png)，点「管理色卡」导入[红蓝测试色卡](../tests/fixtures/红蓝测试色卡.json)，点「完成」。选长边 52 格、最多 32 色，关闭抖动和清理，生成后分别保存作品和导出三种文件。此版本新图默认宽 65 格，验收时需点预设。
2. 两端的 `pattern.matrix` 均为 39 行，每行 26 个 1 后接 26 个 2。共 2,028 颗，R、B 各 1,014 颗。按行把每格索引写为一个字节，SHA-256 均为 `96e88208926d36ee33cda7fe603d6dd7a465392c702a7d4af0c365e3b2d07e2e`。PNG 逐格取样、PDF 网格和图例、CSV 逐行核对一致。
3. 把格距从 2.6 改为 5 mm，满幅从 13.52 × 10.14 cm 变为 26 × 19.5 cm，矩阵和用量相同。切回 2.6 mm，擦掉左上角红豆，保存后撤销再打开文件。Windows 发布版重新导出时 R 为 1,013、B 为 1,014，共 2,027 颗。网页离线重启后同一作品仍为 2,027 颗。
4. 导入[一个空格](../tests/fixtures/一个空格.png)，锁定比例、输入宽 2 格。初始矩阵为 `[1,2,0,2]`。选红色画笔补左下角，撤销、重做、保存再打开，颗数依次为 3 → 4 → 3 → 4 → 4，最终红蓝各 2 颗。
5. [红蓝竖图](../tests/fixtures/红蓝竖图.png) 选长边 52 格得到 39 × 52 格。解锁后设为 29 × 16 格，PNG 上下各 232 颗。[全空图](../tests/fixtures/全空.png) 在相同格数下为 0 色、0 颗，PDF 标注「暂无用豆」，CSV 只有表头。
6. 打开[缺格距旧作品](../tests/fixtures/旧版无格距.pics2beads.json)，确认「暂按 2.6 mm/格估算」。改为 5 mm 后保存，仍是 2 × 2 格、红蓝各 2 颗。打开[越界作品](../tests/fixtures/矩阵越界.pics2beads.json) 提示第 1 行第 2 列错误，保留当前作品。
7. 在 1440 × 900 桌面与 390 × 844 触屏视口导入[近色色带](../tests/fixtures/四条相近色带.png)和[近色色卡](../tests/fixtures/四条近色色卡.json)，选长边 52 格、面积均色、全色。色号 001 至 004 各 507 颗。改为自定义 2 色，点「查看色号」，再擦掉一颗 001，实际 001 为 1,013 颗，004 为 1,014 颗。两种视口均能导出。

要独立核验第 1 步，分别把两份作品命名为 `web.pics2beads.json` 和 `app.pics2beads.json`。在所在目录执行以下命令，任一格不符合预期都会报错。

```sh
node -e "const fs=require('node:fs'),assert=require('node:assert/strict');for(const file of process.argv.slice(1)){const p=JSON.parse(fs.readFileSync(file,'utf8')).pattern;assert.deepEqual([p.width,p.height],[52,39]);assert.deepEqual(p.palette.colors.map(c=>c.code),['R','B']);assert.deepEqual(p.matrix,Array.from({length:2028},(_,i)=>i%52<26?1:2));console.log(file,'OK')}" web.pics2beads.json app.pics2beads.json
```

随包色卡为 MARD 221 屏幕参考色，标识 `mard-221-alfonse-doudou`，版本 `2026-05-19`。本次与 [HansBug 固定提交的数据](https://github.com/HansBug/pindou-color-data/blob/178dafbc9e77d3de556550dbd058270200129186/mard-221-alfonse-doudou/colors.json) 逐项比对 221 个色号、顺序和 HEX，结果一致。[本地 MIT 许可](../src/data/MARD-LICENSE.txt)与[同一提交的许可](https://github.com/HansBug/pindou-color-data/blob/178dafbc9e77d3de556550dbd058270200129186/LICENSE)内容一致。

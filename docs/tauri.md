# 拼豆工坊 · 多端构建与验收

网页与原生应用共用 Vue 工作台、转换 Worker 和 Rust 编译的 WASM。原生包内嵌 `dist/`，从包内加载色卡、字体和转换模块。只有 Web 生产版注册离线缓存。浏览器、开发窗口与发布版各自保存当前作品，跨端请用「保存作品」和「打开作品」传递 `.pics2beads.json`。

## 实测范围

本机为 Windows x64，系统版本 10.0.26300。使用 Node.js 26.14.0、pnpm 12.25.1、Rust 1.100.1、Tauri CLI 2.13.1。Web 和 Windows 交互记录来自 2026-12-15，Android 记录来自 2026-12-16。所有样图均来自本地。

| 平台 | 编译 | 启动 | 实际导图、编辑与导出 |
| --- | --- | --- | --- |
| Web/PWA | `pnpm build` 通过 | Chrome 158.0.8127.109 在线启动、关闭浏览器后离线重开通过 | 通过。恢复 Windows 作品，离线换图、调格数和用色，导出 PNG、PDF、CSV |
| Windows x64 | 调试版、发布版和 NSIS 安装包构建通过 | 开发窗口和独立 EXE 均启动，WebView2 158.0.4370.61，关闭进程再开恢复成功 | 两个版本均通过系统对话框导图、导入色卡、编辑、保存、重开和三种导出 |
| macOS | 未编译，缺 macOS 和 Xcode 命令行工具 | 未启动 | 未验证 |
| Linux | 未编译，WSL Ubuntu 启动报 `HCS_E_HYPERV_NOT_INSTALLED` | 未启动 | 未验证 |
| Android | ARM64 和 x86_64 双架构调试、发布 APK 均构建成功 | Android 16 x86_64 模拟器，WebView 133.0.6943.137，调试版与本地测试签名的发布版均启动 | 相册和文件导图、色卡、转换、编辑、保存重开、PNG/PDF/CSV 通过。飞行模式下复测发布版。未连接 ARM64 真机 |
| iOS | 未编译，缺 macOS、完整 Xcode 和 iOS SDK | 未启动 | 未验证 |

Windows 实测直接运行 EXE。NSIS 安装包未签名，未执行安装或卸载。Web 测试使用浏览器窗口和模拟触屏视口，未安装独立 PWA。文件 URI 单元测试模拟了原生调用返回值，Android 另用 ADB 在模拟器操作系统选择器并取回导出文件核对。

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

本次模型、编辑、文件与导出测试 38 项，核心测试 58 项（含文档测试），WASM 和离线测试 8 项，全部通过。打开 <http://127.0.0.1:5341/>，等「可离线使用」出现。用同一浏览器配置重新打开此地址验证离线缓存。若端口不可用，换用空闲端口。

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

#### Android

安装 Android Studio，在 SDK Manager 中安装 Android SDK Platform 36、37.0、Build-Tools 36.0.0、37.0.0、Platform-Tools 和 NDK (Side by side)。本项目锁定的 Tauri CLI 生成的应用使用 API 37，Tauri 库还需要 API 36。Windows 需要能创建符号链接，例如开启开发人员模式。真机开启 USB 调试，或在 Device Manager 创建 x86_64 模拟器。

在项目根目录执行。下面的 PowerShell 路径仅为本机示例，可按实际安装位置调整。

```powershell
$env:ANDROID_HOME = 'D:\Android-Studio-SDK'
$env:Path = "$env:ANDROID_HOME\platform-tools;$env:ANDROID_HOME\emulator;$env:Path"
pnpm install --frozen-lockfile
rustup target add aarch64-linux-android x86_64-linux-android
pnpm tauri android init --ci --skip-targets-install
pnpm tauri android build --debug --apk --target aarch64 x86_64
adb devices -l
adb install -r src-tauri/gen/android/app/build/outputs/apk/universal/debug/app-universal-debug.apk
adb shell am start -W -n io.github.dtxqwq.pics2beads/.MainActivity
```

首次生成工程才需要 `init`。只连接一台设备时可以直接执行上述 ADB 命令，多台设备请给 `adb` 加上 `-s 设备序列号`。只需手机包时使用 `--target aarch64`，只需模拟器包时使用 `--target x86_64`。调试 APK 已内嵌生产前端和 WASM，安装后不需要运行 Vite。

`pnpm tauri` 通过 [项目入口](../scripts/tauri.mjs) 调用本地 CLI。Android 构建优先使用已有的 `JAVA_HOME` 和 `NDK_HOME`，未指定时在 Windows 尝试 Android Studio 自带的 JBR，并在 SDK 的 `ndk` 下查找已装版本。若 Windows 仓库路径含中文，默认将 Cargo 输出放在 `%LOCALAPPDATA%\Pics2Beads\target`，避开 NDK 链接器的路径编码问题。如果该路径也含中文，请将 `CARGO_TARGET_DIR` 设为纯英文绝对路径。以上设置仅对构建进程生效。

Android 工程的 `src-tauri/gen/` 是生成目录。在 `pnpm tauri android init` 后及 `build`、`dev`、`open` 前，入口会把 [应用名称与原生窗口代码](../src-tauri/android/) 和 [Android 图标](../src-tauri/icons/android/) 同步到生成工程。请修改这些源文件，避免重新初始化时丢失改动。Android 系统负责提供状态栏、导航栏、刘海和软键盘的可用边界。系统返回键优先按网页弹窗的取消逻辑处理。

调试开发和生成未签名发布包可分别运行以下命令。发布前需用自己的发行密钥签名。

```sh
pnpm tauri android dev
pnpm tauri android build --apk --target aarch64 x86_64
```

本机复测使用 Android Studio 默认安装目录、JDK 22.0.1、NDK 30.0.16248370 和 Gradle 9.9.2。以下命令使用构建调试包时生成的 Android 默认调试证书，给发布版的副本签名，仅供本机测试。保留原始未签名包。若要在其他机器重现，按本机配置替换构建工具版本与证书路径。

```powershell
$bt = "$env:ANDROID_HOME\build-tools\37.0.0"
$apk = 'src-tauri/gen/android/app/build/outputs/apk/universal/release/app-universal-release-unsigned.apk'
$test = 'target/android/Pics2Beads-0.1.0-android-test.apk'
New-Item -ItemType Directory -Force target/android | Out-Null
& "$bt\apksigner.bat" sign --ks "$HOME\.android\debug.keystore" --ks-key-alias androiddebugkey --out $test $apk
& "$bt\apksigner.bat" verify -v $test
& "$bt\zipalign.exe" -c -P 16 -v 4 $test
& "$bt\aapt.exe" dump badging $test | Select-String 'application-label:|native-code|targetSdkVersion'
adb install -r --no-incremental $test
adb shell am start -W -n io.github.dtxqwq.pics2beads/.MainActivity
```

**Android 16 验收记录**

- 模拟器为 Pixel 6 配置的 `Pics2Beads_API36`，使用 `system-images;android-36;default;x86_64`。可在 Device Manager 启动，或在 PowerShell 运行 `emulator.exe -avd Pics2Beads_API36`。安装包包含 `arm64-v8a` 和 `x86_64`，最低 API 24，目标 API 37。测试签名 v2、v3 和 16 KB 对齐检查均通过。实际运行的 ABI 仅为 x86_64。构建日志包含上游 Gradle 和 Java 弃用警告。
- 用 `adb push tests/fixtures/红蓝对半.png /sdcard/Download/` 将样图放进模拟器，色卡和作品同理。照片选择器可能提供编号文件名。点菜单里的「浏览」可从「下载」选择原名文件。通过系统文件选择器保存作品及 PNG、PDF、CSV。未请求全盘存储权限。选择「取消」后当前图纸及已有文件不变。
- 飞行模式下重开、转换、编辑和导出通过。按下方步骤核对 52 × 39 红蓝矩阵、PNG 格色、PDF 色块及 CSV，均为红蓝各 1,014 颗。改成 5 mm 后作品矩阵哈希不变。竖图选 52 格得到 39 × 52 格，解锁后 29 × 16 格 PNG 上下各 232 颗。全空图 PDF 显示「暂无用豆」，CSV 只有表头。
- 2 × 2 图补豆、撤销、重做、保存重开，结果为红蓝各 2 颗。旧作品校正格距后为 1 × 1 cm，矩阵仍为 `[1,2,1,2]`。越界作品定位到第 1 行第 2 列，未替换当前作品。
- 竖屏 390 × 844 dp，展开色卡和导出弹窗，检查系统栏不遮挡按钮。旋转后工作台切换为左右两栏。四条近色色带每色 507 颗，最多用 2 色时放大可看清 001 和 004。擦除一格后，作品、PNG、PDF 和 CSV 对应 001 为 1,013 颗，004 为 1,014 颗。新保存作品在「下载」列表显示 6.08 kB，取回核对为 6,083 字节，能重开。

#### iOS

iOS 需 Mac、完整 Xcode、CocoaPods、相应 Rust 目标和模拟器或设备。真机和分发构建还需配置开发团队及签名。Vite 在移动调试时读取 CLI 提供的 `TAURI_DEV_HOST`，详见[移动端开发说明](https://v2.tauri.app/develop/)。

```sh
pnpm tauri ios init
pnpm tauri ios dev
pnpm tauri ios build
```

首次执行 `init` 生成本机工程。iOS 仍需验证在「文件」中选图、取消、保存到文档提供方，以及从该位置重开作品。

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

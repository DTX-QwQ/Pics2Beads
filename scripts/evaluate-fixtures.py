"""Evaluate the local fixture directory using the production WebAssembly binding."""

import argparse
import base64
import hashlib
import io
import json
import re
import statistics
import subprocess
from html import escape
from pathlib import Path

import numpy as np
from PIL import Image, ImageCms, ImageOps

ROOT = Path(__file__).resolve().parents[1]
FIXTURES = ROOT / "tests/fixtures/测试图片"
PALETTE = ROOT / "src/data/mard-221.json"


def digest(data):
    return hashlib.sha256(data).hexdigest()


def decode(path):
    with Image.open(path) as image:
        profile = image.info.get("icc_profile")
        rgba = ImageOps.exif_transpose(image).convert("RGBA")
        if profile:
            rgba = ImageCms.profileToProfile(
                rgba, ImageCms.ImageCmsProfile(io.BytesIO(profile)),
                ImageCms.createProfile("sRGB"), outputMode="RGBA",
            )
        return rgba


def oklab(rgb):
    srgb = rgb.astype(np.float32) / 255
    linear = np.where(srgb <= 0.04045, srgb / 12.92, ((srgb + 0.055) / 1.055) ** 2.4)
    lms = np.array([
        [0.4122214708, 0.5363325363, 0.0514459929],
        [0.2119034982, 0.6806995451, 0.1073969566],
        [0.0883024619, 0.2817188376, 0.6299787005],
    ], dtype=np.float32)
    lab = np.array([
        [0.2104542553, 0.7936177850, -0.0040720468],
        [1.9779984951, -2.4285922050, 0.4505937099],
        [0.0259040371, 0.7827717662, -0.8086757660],
    ], dtype=np.float32)
    return np.cbrt(linear @ lms.T) @ lab.T


def area_sum(values, count, axis):
    # Integrate the piecewise-constant pixels at exact rational cell boundaries.
    a = np.moveaxis(values, axis, 0)
    index, fraction = np.divmod(np.arange(count + 1) * len(a), count)
    dtype = np.int64 if np.issubdtype(a.dtype, np.integer) else np.float64
    integral = np.zeros((len(a) + 1, *a.shape[1:]), dtype=dtype)
    np.cumsum(a, axis=0, dtype=dtype, out=integral[1:])
    fraction = fraction.reshape((-1,) + (1,) * (a.ndim - 1))
    at = integral[index] * count + a[index.clip(max=len(a) - 1)] * fraction
    return np.moveaxis(np.diff(at, axis=0), 0, axis)


def grid_reference(lab, alpha, width, height):
    def grid_sum(values):
        return area_sum(area_sum(values, width, 1), height, 0)

    weight = grid_sum(alpha)
    denominator = np.maximum(weight, 1)
    mean = grid_sum(lab * alpha[..., None]) / denominator[..., None]
    squared = grid_sum(np.sum(lab * lab, axis=2) * alpha) / denominator
    visible = weight >= 128 * alpha.size
    flat = visible & (squared - np.sum(mean * mean, axis=2) < 0.02 ** 2)
    dark_area = grid_sum((lab[..., 0] < 0.55) * alpha) / denominator
    minority_ink = visible & (dark_area >= 1 / 8) & (dark_area < 0.5)
    return mean, visible, flat, minority_ink


def measure(case, reference, swatches):
    mean, visible, flat, minority_ink = reference
    matrix = np.asarray(case["matrix"]).reshape(visible.shape)
    if np.any(matrix < 0) or np.any(matrix >= len(swatches)) or not np.array_equal(matrix > 0, visible):
        raise ValueError("矩阵色号或透明格与原图不一致")
    counts = np.bincount(matrix.ravel(), minlength=len(swatches))[1:]
    actual = int(np.count_nonzero(counts))
    total = int(counts.sum())
    if actual != case["actualColors"] or actual > case["maxColors"] or total != visible.sum():
        raise ValueError("实际色数、色数上限或备料颗数不一致")
    delta = swatches[matrix] - mean
    error = np.linalg.norm(delta, axis=2)
    padded = np.pad(matrix, 1)
    h, w = matrix.shape
    isolated = visible.copy()
    for y in range(3):
        for x in range(3):
            if (y, x) != (1, 1):
                isolated &= matrix != padded[y:y + h, x:x + w]
    return {
        "isolated": int(isolated.sum()),
        "flatError": float(error[flat].mean()) if flat.any() else None,
        "chromaError": float(np.linalg.norm(delta[flat, 1:], axis=1).mean()) if flat.any() else None,
        "allError": float(error[visible].mean()) if visible.any() else None,
        "inkHits": int(np.count_nonzero(minority_ink & (swatches[matrix, 0] < 0.55))),
        "inkCells": int(minority_ink.sum()), "beads": total,
    }


def picture(image, pixelated=False):
    buf = io.BytesIO()
    if not pixelated:
        image = image.copy()
        image.thumbnail((252, 252), Image.Resampling.LANCZOS)
    image.save(buf, format="PNG")
    data = base64.b64encode(buf.getvalue()).decode()
    style = ' class="grid"' if pixelated else ""
    return f'<img{style} width="{image.width}" height="{image.height}" alt="" src="data:image/png;base64,{data}">'


def grid_picture(case, rgba):
    indices = np.asarray(case["matrix"]).reshape(case["height"], case["width"])
    return picture(Image.fromarray(rgba[indices]), pixelated=True)


def show(case):
    def number(key):
        return "—" if case[key] is None else f'{case[key]:.4f}'

    return (f'{case["actualColors"]} 色 · {case["beads"]:,} 颗<br>'
            f'平坦区 {number("flatError")} · 色度 {number("chromaError")}<br>'
            f'全图 {number("allError")} · 暗线 {case["inkHits"]}/{case["inkCells"]}<br>'
            f'孤点 {case["isolated"]} · {case["milliseconds"]:.1f} ms')


def summary(cases):
    def average(key):
        values = [c[key] for c in cases if c[key] is not None]
        return f"{statistics.mean(values):.4f}" if values else "—"

    hit, ink = (sum(c[key] for c in cases) for key in ("inkHits", "inkCells"))
    return (f'平坦区 {average("flatError")} · 色度 {average("chromaError")} · 全图 {average("allError")} · '
            f'暗线 {hit:,}/{ink:,} · 孤点 {sum(c["isolated"] for c in cases):,} · '
            f'耗时中位数 {statistics.median(c["milliseconds"] for c in cases):.1f} ms')


def write_report(path, records, previous, thumbnails, rgba):
    sections = []
    for n, profile in enumerate(next(iter(records.values()))["cases"]):
        current_cases = [v["cases"][n] for v in records.values()]
        label = f'长边 {profile["longEdge"]} 格 · 最多 {profile["maxColors"]} 色'
        totals = f'<p>{profile.get("variant", "本次")}　{summary(current_cases)}</p>'
        for k, variant in enumerate(profile.get("alternatives", [])):
            choices = [c["alternatives"][k] for c in current_cases]
            totals += (f'<p>{variant["variant"]}　{summary(choices)}'
                       f' · 改变 {sum(c["changed"] for c in choices):,} 格</p>')
        if previous:
            totals = f'<p>基线　{summary([v["cases"][n] for v in previous.values()])}</p>' + totals
        rows = []
        for name, record in records.items():
            case = record["cases"][n]
            figures = [f'<figure>{thumbnails[name]}<figcaption>原图</figcaption></figure>']
            versions = [(case.get("variant", "本次"), case)]
            for variant in case.get("alternatives", []):
                versions.append((f'{variant["variant"]} · 改变 {variant["changed"]} 格', variant))
            if previous:
                versions.insert(0, ("基线", previous[name]["cases"][n]))
            for title, version in versions:
                figures.append(f'<figure>{grid_picture(version, rgba)}<figcaption><b>{title}</b><br>{show(version)}</figcaption></figure>')
            rows.append(f'<article><h3>{escape(name)}　<small>{case["width"]} × {case["height"]} 格</small></h3>'
                        f'<div class="panels">{"".join(figures)}</div></article>')
        opened = " open" if n == 0 else ""
        sections.append(f'<details{opened}><summary>{label}</summary>{totals}{"".join(rows)}</details>')
    intro = ""
    if "alternatives" in profile:
        intro = ('<p>各列在默认设置上分别增加 RotSprite 轮廓、单点恢复或两项处理。最后一列同时打开原有增强。'
                 '变化格数均与同一行的默认图纸比较。点击图纸可放大。</p>')
    path.write_text('''<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>拼豆样图转换对照</title>
<style>*{box-sizing:border-box}body{font:16px/1.6 system-ui,sans-serif;color:#18334e;background:#f7faff;max-width:1700px;margin:auto;padding:24px}
h1{margin-bottom:0}p{margin:.5em 0}summary{cursor:pointer;font-size:1.3rem;font-weight:700}details,article{border-top:1px solid #ccd0d0;padding:16px 0}
.panels{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,224px),1fr));gap:18px;align-items:start}
figure{margin:0;min-width:0}img{display:block;width:100%;height:auto;max-width:380px;
background:repeating-conic-gradient(#e8e8e8 0% 25%,white 0% 50%) 0 0 / 12px 12px}.grid{image-rendering:pixelated}
figcaption,small{font-size:.84rem;color:#474c52;font-weight:400;font-variant-numeric:tabular-nums}figcaption{margin-top:6px}
b{color:#174e80}h3{margin:.2em 0 .7em}article:last-child{padding-bottom:0}
img{cursor:zoom-in}dialog{border:0;border-radius:12px;background:#fff;padding:14px}dialog img{max-width:none;width:min(80vw,78vh);cursor:zoom-out}
dialog::backdrop{background:#102438bb}</style>
<h1>拼豆样图转换对照</h1><p>全图裁剪，MARD 221 屏幕参考色。默认使用聚类半径 0.06，开启原有保护细线，关闭边缘增强、抖动和清理。</p>
<p>孤点指相邻八格里没有同色豆的有豆格。高光、独立装饰和噪点都可能计入，请对照原图判断。</p>
<p>逐格以原图面积和透明度加权计算 OKLab 均值。平坦区指格内颜色的均方根离差小于 0.02。色差按 OKLab 欧氏距离计算，色度只取 a、b 两轴，数值越小越接近原图。各图等权平均。</p>
<p>暗线栏统计原图 L 小于 0.55 的像素占该格有效面积 12.5% 至不足 50% 时，有多少格输出了深色豆。此项反映少数深色笔画的保留程度，也会计入深浅色块交界。全图均色误差会随描边加深而升高。</p>
<p>计时使用本机 Node.js 的 WebAssembly 转换入口。每组预热一次，再取三次转换的中位数，逐次核对完整矩阵。解码、绘图和导出单独进行。</p>'''
                    + intro + "".join(sections) + '''<dialog aria-label="放大查看"></dialog>
<script>const viewer=document.querySelector('dialog')
document.querySelectorAll('figure img').forEach(img=>{
  img.tabIndex=0
  img.alt=img.nextElementSibling.innerText.split('\\n')[0]
  img.onclick=()=>{viewer.replaceChildren(img.cloneNode(),img.nextElementSibling.cloneNode(true));viewer.showModal()}
  img.onkeydown=e=>{if(e.key==='Enter')img.click()}
})
viewer.onclick=()=>viewer.close()</script></html>''', encoding="utf-8")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--wasm", type=Path, default=ROOT / "public/wasm")
    parser.add_argument("--output", type=Path, default=ROOT / "target/样图评估")
    parser.add_argument("--baseline", type=Path, help="同一批图片的基线 JSON")
    parser.add_argument("--assert-equal", action="store_true", help="要求默认矩阵与基线逐格一致")
    parser.add_argument("--compare-rotsprite", action="store_true", help="附加 RotSprite 轮廓、单点与叠加对照")
    parser.add_argument("--extra-image", type=Path, action="append", default=[], help="附加本地样图，可重复使用")
    args = parser.parse_args()
    if args.assert_equal and not args.baseline:
        parser.error("--assert-equal 需要 --baseline")
    snapshot_path = args.output / "样图矩阵.json"
    if args.baseline and args.baseline.resolve() == snapshot_path.resolve():
        parser.error("输出会覆盖基线矩阵，请用 --output 指定另一个目录")
    palette_bytes = PALETTE.read_bytes()
    colors = json.loads(palette_bytes)["colors"]
    rgb = np.array([[0, 0, 0]] + [list(bytes.fromhex(c["hex"][1:])) for c in colors], dtype=np.uint8)
    rgba = np.column_stack((rgb, np.array([0] + [255] * len(colors), dtype=np.uint8)))
    swatches = oklab(rgb)
    paths = sorted((f for f in FIXTURES.iterdir() if f.suffix.lower() in {".png", ".jpg", ".jpeg", ".webp"}),
                   key=lambda f: (f.suffix.lower(), [int(s) if s.isdigit() else s for s in re.split(r"(\d+)", f.stem)]))
    paths.extend(args.extra_image)
    if len({p.name for p in paths}) != len(paths):
        parser.error("附加图片与另一张样图同名")
    if not paths:
        parser.error(f"没有找到样图　{FIXTURES}")
    previous = {}
    if args.baseline:
        baseline = json.loads(args.baseline.read_text(encoding="utf-8"))
        previous = baseline["files"]
        if baseline["palette"] != digest(palette_bytes) or set(previous) != {f.name for f in paths}:
            parser.error("色卡或样图集合与基线不同")
    records, thumbnails = {}, {}
    for path in paths:
        image = decode(path)
        raw = image.tobytes()
        signature = digest(raw)
        thumbnails[path.name] = picture(image)
        process = subprocess.run(
            ["node", str(ROOT / "scripts/fixture-wasm.mjs"), str(args.wasm.resolve()),
             str(image.width), str(image.height)] + (["--compare-rotsprite"] if args.compare_rotsprite else []),
            input=raw, stdout=subprocess.PIPE, check=True,
        )
        cases = json.loads(process.stdout)
        prior = previous.get(path.name)
        if prior and (prior["rgba"] != signature or prior["size"] != list(image.size)
                      or len(prior["cases"]) != len(cases)):
            parser.error(f"解码像素、尺寸或测试档位与基线不同　{path.name}")
        pixels = np.asarray(image)
        lab = oklab(pixels[..., :3])
        references = {}
        for n, case in enumerate(cases):
            grid = (case["width"], case["height"])
            if grid not in references:
                references[grid] = grid_reference(lab, pixels[..., 3], *grid)
            case.update(measure(case, references[grid], swatches))
            for alternative in case.get("alternatives", []):
                alternative.update(measure(alternative, references[grid], swatches))
                alternative["changed"] = sum(a != b for a, b in zip(case["matrix"], alternative["matrix"], strict=True))
            if prior:
                old = prior["cases"][n]
                if any(old[key] != case[key] for key in ("longEdge", "maxColors", "width", "height", "settings")):
                    parser.error(f"测试档位与基线不同　{path.name}")
                old.update(measure(old, references[grid], swatches))
                if args.assert_equal and old["matrix"] != case["matrix"]:
                    pos = next(i for i, (a, b) in enumerate(zip(old["matrix"], case["matrix"])) if a != b)
                    parser.error(f'{path.name} 长边 {case["longEdge"]} 格 / {case["maxColors"]} 色'
                                 f' 第 {pos // grid[0] + 1} 行第 {pos % grid[0] + 1} 列与基线不同')
        records[path.name] = {"rgba": signature, "size": image.size, "cases": cases}
        print(f'{path.name}　' + " / ".join(f'{c["actualColors"]} 色' for c in cases), flush=True)
    args.output.mkdir(parents=True, exist_ok=True)
    snapshot = {"palette": digest(palette_bytes), "wasm": digest((args.wasm / "bead_wasm_bg.wasm").read_bytes()),
                "files": records}
    snapshot_path.write_text(json.dumps(snapshot, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    write_report(args.output / "转换对照.html", records, previous, thumbnails, rgba)
    if args.assert_equal:
        print(f'{sum(len(r["cases"]) for r in records.values())} 组默认矩阵均与基线逐格一致')
    print(f'{len(records)} 张样图已完成　{args.output.resolve()}')


if __name__ == "__main__":
    main()

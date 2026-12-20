<script setup lang="ts">
import { ref } from 'vue'
import palette from './data/mard-221.json'

const repo = 'https://github.com/DTX-QwQ/Pics2Beads'
const download = repo + '/releases/download/v0.1.0/'
const chart = ref(false)
const codes: Record<string, string> = {
  s: 'B12', g: 'B7', l: 'B13', r: 'F2', d: 'F8', p: 'F14', w: 'H1',
}
const cells = [
  '         ss',
  '     ggggss',
  '   gllgggsss',
  '  ggggss s ss',
  '  sss   ss  ss',
  '       ss    s',
  '      ss     ss',
  '     ss       s',
  '   rrssr     rssrr',
  '  rpprrrd   rpprrrd',
  ' rpwrrrrrd rpwrrrrrd',
  ' rprrrrrrd rprrrrrrd',
  ' rrrrrrrdd rrrrrrrdd',
  ' drrrrrddd drrrrrddd',
  '  drrrddd   drrrddd',
  '   ddddd     ddddd',
].flatMap(row => [...row.padEnd(21)].map(key => palette.colors.find(c => c.code === codes[key])))
</script>

<template>
  <div class="studio-background"></div>
  <div class="page">
    <header>
      <strong><img src="/beads.svg" width="36" height="36" alt="">拼豆工坊</strong>
      <a :href="repo">GitHub ↗</a>
    </header>
    <main>
      <section>
        <h1>把喜欢的图片<br>变成拼豆图纸</h1>
        <p>选好格数和色卡，自动生成逐格图纸，<br>算清每个色号需要多少颗豆子。</p>
        <nav aria-label="选择平台">
          <a class="web" href="/Pics2Beads">打开网页版 <span>→</span></a>
          <a :href="download + 'Pics2Beads_0.1.0_x64-setup.exe'">
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M1 1h8v8H1zm10 0h8v8h-8zM1 11h8v8H1zm10 0h8v8h-8z"/></svg>
            下载 Windows 版
          </a>
          <a :href="download + 'Pics2Beads-release.apk'">
            <svg viewBox="0 0 20 20" aria-hidden="true"><path fill-rule="evenodd" d="M0 15a10 10 0 0 1 20 0ZM5 11a1 1 0 1 0 2 0 1 1 0 1 0-2 0m8 0a1 1 0 1 0 2 0 1 1 0 1 0-2 0"/><path stroke="currentColor" d="m4 3 2 4m10-4-2 4"/></svg>
            下载安卓版
          </a>
        </nav>
        <small>两个安装包均由 GitHub 提供，国内访问或下载可能有延迟。</small>
      </section>
      <figure>
        <div class="board" :class="{ chart }" role="img" aria-label="一对红樱桃拼豆示例">
          <div v-for="(color, i) in cells" :key="i">
            <b v-if="color" :style="{ backgroundColor: color.hex }">{{ chart ? color.code : '' }}</b>
          </div>
        </div>
        <figcaption>
          <span>{{ palette.name }} · {{ cells.filter(Boolean).length }} 颗</span>
          <button :aria-pressed="chart" @click="chart = !chart">{{ chart ? '查看拼豆' : '查看色号' }}</button>
        </figcaption>
      </figure>
    </main>
    <footer>图片在本机处理，无需上传。支持导出 PNG、PDF 和 CSV。</footer>
  </div>
</template>

<style scoped>
.page { width: min(1100px, 89%); margin: auto; min-height: 100svh; display: flex; flex-direction: column; }
header, strong, main, figcaption, a { display: flex; align-items: center; justify-content: space-between; }
header, footer { padding: 26px 0; }
strong { gap: 10px; font-size: 21px; }
a, button { color: var(--active-ink); text-decoration: none; font-weight: 650; }
main { flex: 1; gap: 5%; padding: 36px 0; }
h1 { font-size: clamp(44px, 5vw, 70px); line-height: 1.2; letter-spacing: .02em; }
p, small, footer, figcaption { color: var(--secondary); line-height: 1.8; }
p { margin: 22px 0 32px; font-size: clamp(16px, 1.5vw, 19px); }
nav { display: grid; grid-template-columns: 1.15fr 1fr; gap: 12px; }
nav a, button, figure { background: var(--glass); box-shadow: var(--glass-shadow); border: 1px solid white; }
nav a, button { justify-content: center; gap: 9px; border-radius: 30px; min-height: 50px; transition: transform .26s var(--spring); }
svg { width: 18px; fill: currentColor; }
.web { grid-column: 1/-1; min-height: 58px; font-size: 18px; color: white; background: linear-gradient(#3687cd, #2166a5); box-shadow: var(--button-edge), 0 5px 15px #23669e30; }
.web span { font-size: 24px; }
small { display: block; margin-top: 14px; font-size: 13px; }
figure { margin: 0; width: 48%; padding: 4% 3% 2%; border-radius: 36px; container-type: inline-size; }
.board { display: grid; grid-template-columns: repeat(21, 1fr); }
.board div { aspect-ratio: 1; background: radial-gradient(circle, white 8%, #b2cbe0 16%, transparent 22%); }
b { display: grid; place-items: center; height: 100%; font-size: 2.2cqw; color: #111; text-shadow: 0 0 2px white, 0 0 3px white; }
.board:not(.chart) b { border-radius: 50%; background-image: radial-gradient(circle, #f8fbff 17%, #0005 21%, transparent 30%), linear-gradient(150deg,#fff6,transparent 52%,#0002); box-shadow: inset 0 -2px 2px #0002, 0 2px 2px #18334e42; }
.chart b { border: .5px solid #18334e30; }
figcaption { margin-top: 7%; font-size: 14px; }
button { min-height: 40px; padding: 0 18px; background: var(--tint); }
footer { text-align: center; font-size: 14px; }
@media (prefers-reduced-motion: no-preference) {
  nav a:hover, button:hover { transform: translateY(-3px); }
  nav a:active, button:active { transform: scale(.96); }
}
@media (max-width: 860px) {
  .page { width: min(92%, 440px); }
  header { padding: 14px 0; }
  main { flex-direction: column; justify-content: center; gap: 24px; padding: 18px 0; }
  section, figure { width: 100%; }
  section { text-align: center; }
  h1 { font-size: min(10vw, 42px); }
  p { margin: 12px 0 20px; font-size: 15px; }
  nav { font-size: clamp(12px, 3.7vw, 16px); gap: 8px; }
  figure { padding: 7% 4% 4%; border-radius: 24px; }
  footer { font-size: 12px; }
}
</style>

<script setup lang="ts">
import { ref, useTemplateRef } from 'vue'
import WorkbenchIcon from './components/WorkbenchIcon.vue'
import CherryPreview from './home/CherryPreview.vue'
import HomeGuide from './home/HomeGuide.vue'
import { pattern, usage } from './home/cherries'
import { useShowcase } from './home/useShowcase'
import { defaultPitchMm, fullSizeCm } from './models/dimensions'
import { exportFile } from './render/patternExport'
import { saveFile } from './platform/files'

const repo = 'https://github.com/DTX-QwQ/Pics2Beads'
const download = repo + '/releases/download/v0.1.3/'
const web = '/Pics2Beads/'
const installer = useTemplateRef('installer')
const { progress, active, scrolled, manual, select } = useShowcase()
const busy = ref(false)
const error = ref('')

async function downloadExample(format: 'png' | 'csv') {
  busy.value = true
  error.value = ''
  try {
    const sheet = { pattern, usage, pitchMm: defaultPitchMm, majorGridLines: true }
    const { name, blob } = await exportFile(format, sheet, '红樱桃')
    await saveFile(blob, name)
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '示例下载失败，请重试。'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="home">
    <header :class="{ scrolled }">
      <nav class="wrap" aria-label="首页导航">
        <a class="logo" href="#top" @click.prevent="select(0, true)">
          <img src="/beads.svg" width="36" height="36" alt="">拼豆工坊
        </a>
        <button class="demo" type="button" @click="select(1, true)">功能演示</button>
        <a href="#guide">使用文档</a>
        <a class="github" :href="repo">GitHub
          <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
            <path d="M3 13 13 3M4 3h9v9" fill="none" stroke="currentColor" stroke-width="1.6"/>
          </svg>
        </a>
        <a class="action quick" :href="web" :inert="!active && !(scrolled && manual)">打开网页版</a>
      </nav>
    </header>
    <main>
      <div id="top" ref="story" class="story" :class="{ manual }">
        <div ref="stage" class="stage">
          <div class="wrap showcase">
            <div class="copy" :style="{ '--progress': progress }">
              <section :inert="active !== 0">
                <h1>把喜欢的图片<br>变成拼豆图纸</h1>
                <p>选好尺寸和色卡，自动生成逐格图纸，<br>算清每个色号需要多少颗豆子。</p>
                <div class="actions">
                  <a class="action" :href="web">打开网页版
                    <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
                      <path d="M2 10h15m-6-6 6 6-6 6" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8"/>
                    </svg>
                  </a>
                  <button type="button" class="action secondary" aria-haspopup="dialog" @click="installer?.showModal()">
                    <WorkbenchIcon name="export" :size="19"/>下载客户端
                  </button>
                </div>
                <small><WorkbenchIcon name="shield" :size="16" />图片在本机处理，无需上传</small>
              </section>
              <section :inert="active !== 1">
                <h2>一格一颗，<br>照着色号摆。</h2>
                <p>图纸为 {{ pattern.width }} × {{ pattern.height }} 格，白底小点留空。<br>格距 {{ defaultPitchMm }} mm 时，满幅约 {{ fullSizeCm(pattern.width, pattern.height) }}。</p>
                <button type="button" class="action" :disabled="busy" @click="downloadExample('png')">
                  <WorkbenchIcon name="export" />下载示例图纸
                </button>
                <small>{{ usage.paletteName }} · PNG 图纸</small>
              </section>
              <section :inert="active !== 2">
                <h2>{{ usage.actualColors }} 个色号，<br>{{ usage.totalBeads }} 颗拼豆。</h2>
                <p>按色号备齐这对樱桃的用量。<br>在工作台改一格，清单也会跟着更新。</p>
                <button type="button" class="action" :disabled="busy" @click="downloadExample('csv')">
                  <WorkbenchIcon name="export" />下载示例清单
                </button>
                <small>{{ usage.paletteName }} · CSV 备料清单</small>
              </section>
              <div v-if="error" class="error" role="alert">{{ error }}</div>
            </div>
            <CherryPreview :progress="progress" @select="select" />
          </div>
          <a class="explore" v-if="manual || active === 2" href="#guide">
            阅读使用文档 <WorkbenchIcon name="chevron" :size="18" />
          </a>
          <button class="explore" v-else type="button" @click="select(active + 1)">
            向下滚动探索 <WorkbenchIcon name="chevron" :size="18" />
          </button>
        </div>
      </div>
      <HomeGuide>
        <a :href="web" class="action">打开网页版</a>
      </HomeGuide>
    </main>
    <footer class="wrap">
      <span>拼豆工坊</span>
      <a :href="repo">GitHub</a>
      <button type="button" @click="select(0, true)">回到顶部 <WorkbenchIcon name="chevron" :size="15"/></button>
    </footer>
    <dialog ref="installer" aria-labelledby="download-title" @click.self="installer?.close()">
      <div class="downloads">
        <h2 id="download-title">下载客户端</h2>
        <button type="button" aria-label="关闭" @click="installer?.close()"><WorkbenchIcon name="close" /></button>
        <a :href="download + 'Pics2Beads_0.1.3_x64-setup.exe'">
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M1 1h8v8H1zm10 0h8v8h-8zM1 11h8v8H1zm10 0h8v8h-8z"/></svg>
          下载 Windows 版 <span>x64 · EXE</span><WorkbenchIcon name="export" />
        </a>
        <a :href="download + 'Pics2Beads-release.apk'">
          <svg viewBox="0 0 20 20" aria-hidden="true"><path fill-rule="evenodd" d="M0 15a10 10 0 0 1 20 0ZM5 11a1 1 0 1 0 2 0 1 1 0 1 0-2 0m8 0a1 1 0 1 0 2 0 1 1 0 1 0-2 0"/><path stroke="currentColor" d="m4 3 2 4m10-4-2 4"/></svg>
          下载安卓版 <span>APK</span><WorkbenchIcon name="export" />
        </a>
        <small>安装包由 GitHub 提供，国内访问或下载可能有延迟。</small>
      </div>
    </dialog>
  </div>
</template>

<style scoped>
.home {
  --blue: #0665d7;
  --black: #10243b;
  --nav-height: 78px;
  --width: min(84%, 1220px);
  background: #fff;
  color: var(--black);
  font-family: 'PingFang SC', 'Microsoft YaHei', var(--workbench-font);
}
.wrap { width: var(--width); margin-inline: auto; }
a, button {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  text-decoration: none; color: inherit; font-weight: 550;
}
button { padding: 0; border: 0; background: transparent; }
a:hover, button:hover { color: var(--blue); }
header {
  position: fixed; z-index: 4; inset: 0 0 auto; transition: background-color .3s, box-shadow .3s;
}
header.scrolled {
  background: #f9fcffcf; box-shadow: 0 1px 0 #3c6c9817;
  -webkit-backdrop-filter: var(--frost); backdrop-filter: var(--frost);
}
nav { --space: clamp(24px, 3vw, 46px); height: var(--nav-height); display: flex; align-items: center; gap: var(--space); font-size: 15px; }
nav > * { min-height: 40px; }
.logo { margin-right: auto; gap: 10px; font-weight: 750; font-size: 21px; }
.logo img { box-shadow: 0 2px 5px #23598621; border-radius: 12px; }
.github { font-family: system-ui, sans-serif; }
main { padding: 0; }
.story::after { content: ''; display: block; height: 185svh; }
.manual::after { height: 0; }
.stage {
  position: sticky; top: 0; min-height: 100svh; padding: var(--nav-height) 0 0;
  display: flex; flex-direction: column; isolation: isolate;
  background: radial-gradient(ellipse 56% 70% at 78% 49%, #daedff 5%, transparent 92%),
    linear-gradient(115deg, #fff, #f5faff 52%, #eaf5ff);
}
.stage::before {
  content: ''; position: absolute; inset: 0; z-index: -1;
  background: radial-gradient(circle, #6491ba42 .95px, transparent 1.25px) center / 23px 23px;
  mask-image: radial-gradient(ellipse 48% 64% at 82% 48%, #000b, transparent);
}
.showcase {
  flex: 1; display: grid; grid-template-columns: 46% 54%; align-items: center;
  padding: clamp(20px, 3svh, 40px) 0;
}
.copy { display: grid; align-items: center; position: relative; }
.copy section {
  grid-area: 1 / 1;
  translate: 0 calc((var(--index, 0) - var(--progress)) * 12%);
  transition: opacity .26s .1s ease-out;
}
.copy section:nth-child(2) { --index: 1; }
.copy section:nth-child(3) { --index: 2; }
.copy section[inert] { opacity: 0; transition: opacity .14s ease-out; pointer-events: none; }
h1, .copy h2 {
  display: block; font-size: clamp(42px, min(5.65vw, 9.8svh), 84px); font-weight: 800; line-height: 1.18;
  letter-spacing: -.012em; margin-left: -.042em; color: var(--black);
}
p {
  margin: clamp(20px, 3.3svh, 38px) 0 clamp(28px, 4.7svh, 50px);
  font-size: clamp(16px, 1.46vw, 21px); color: #4b6076; line-height: 1.72;
}
.actions { display: flex; gap: 14px; align-items: center; }
.action {
  padding: 0 26px; min-height: 54px; gap: 10px; font-size: 17px;
  color: white; background: linear-gradient(175deg, #157afa, var(--blue)); border-radius: 40px;
  font-weight: 600; box-shadow: inset 0 1px 2px #fff6, 0 6px 16px #0665d72b;
  transition: transform .36s var(--elastic), box-shadow .22s;
}
.action:hover { transform: translateY(-2px); color: white; box-shadow: 0 7px 22px #0665d746; }
.action:active { transform: scale(.96); }
.action.secondary { color: var(--black); background: #ffffffc2; box-shadow: inset 0 0 0 1px #23497430, 0 3px 8px #3350710a; }
.secondary:hover { box-shadow: inset 0 0 0 1px #23497460, var(--glass-shadow); }
.quick {
  min-height: 38px; font-size: 14px; padding-inline: 19px; white-space: nowrap;
  transition: margin .35s ease, opacity .2s, transform .35s var(--elastic);
}
.quick[inert] { margin-left: calc(-5em - 38px - var(--space)); opacity: 0; transform: scale(.7); }
small, .explore {
  display: flex; align-items: center; gap: 6px; color: #566c83; font-size: 14px; margin-top: 20px;
}
.error { color: #88332c; position: absolute; top: 100%; }
.explore {
  flex-direction: column; gap: 2px; align-self: center; padding: 8px 10px 22px;
  margin: 0; font-weight: 500; font-size: 13px;
}
footer {
  display: flex; align-items: center; gap: 28px; border-top: 1px solid var(--line);
  min-height: 88px; color: var(--secondary); font-size: 14px;
}
footer span { margin-right: auto; }
footer svg { transform: rotate(180deg); }
:global(html:has(.home dialog[open])) { overflow: hidden; }
dialog {
  border: 1px solid white; border-radius: 26px; padding: 0;
  width: min(92vw, 440px); background: var(--floating-glass); color: inherit;
  box-shadow: 0 20px 70px #0a253633;
}
dialog::backdrop { background: #11315240; backdrop-filter: blur(9px); }
.downloads { padding: 26px; }
.downloads h2 { font-size: 22px; margin-bottom: 24px; }
.downloads button {
  position: absolute; top: 21px; right: 21px; width: 40px; height: 40px;
  border-radius: 50%; background: #e9f1fb;
}
.downloads a {
  display: flex; gap: 12px; background: white; box-shadow: var(--glass-shadow); border-radius: 16px;
  margin-block: 12px; padding: 20px 16px; font-size: 16px;
}
.downloads a svg:first-child { width: 18px; fill: currentColor; }
.downloads span { margin-left: auto; color: var(--secondary); font-size: 13px; }
.downloads small { line-height: 1.65; font-size: 13px; }
@media (max-width: 1040px) {
  .home { --width: 91%; }
  .action { padding-inline: 20px; min-height: 48px; font-size: 15px; }
  .quick { min-height: 36px; font-size: 13px; padding-inline: 19px; }
}
@media (max-height: 820px) {
  .home { --nav-height: 62px; }
  .showcase { padding: 10px 0; }
  .explore { padding: 4px 0 12px; }
}
@media (max-width: 760px), (max-width: 1024px) and (orientation: portrait) {
  .home { --nav-height: 62px; --width: 91%; }
  nav { --space: 18px; font-size: 14px; }
  .logo { gap: 6px; font-size: 17px; }
  .logo img { width: 29px; height: 29px; border-radius: 9px; }
  .demo { display: none; }
  .stage {
    background: radial-gradient(ellipse 92% 46% at 50% 75%, #d8edff, transparent),
      linear-gradient(#fff, #eff7ff);
  }
  .stage::before { mask-image: radial-gradient(ellipse 85% 43% at 50% 73%, #0008, transparent); }
  .showcase {
    grid-template-columns: 100%; justify-items: center; align-content: center;
    padding: 14px 0; gap: clamp(8px, 1.7svh, 24px);
  }
  .copy { text-align: center; }
  h1, .copy h2 { font-size: clamp(36px, min(11.5vw, 6.2svh), 54px); }
  p { font-size: clamp(14px, 3.8vw, 17px); margin: 14px 0 20px; line-height: 1.65; }
  small, .actions { justify-content: center; }
  small { font-size: 12px; margin-top: 12px; }
  .explore { padding: 0 0 12px; font-size: 12px; gap: 0; }
  .downloads { padding: 22px 16px; }
  .downloads a { font-size: 14px; padding: 18px 12px; }
  footer { min-height: 70px; gap: 16px; font-size: 13px; }
}
@media (max-width: 490px) {
  nav:has(.quick:not([inert])) .github, .quick[inert] { display: none; }
  .quick { padding-inline: 13px; }
}
@media (max-width: 760px) and (max-height: 790px) {
  .home { --nav-height: 54px; }
  .showcase { gap: 4px; padding-block: 6px; }
  h1, .copy h2 { font-size: clamp(33px, 5.6svh, 41px); }
  p { margin: 9px 0 14px; font-size: 14px; }
  .copy .action { min-height: 44px; }
  small { margin-top: 8px; }
  .explore { padding-bottom: 5px; flex-direction: row; }
}
@media (max-width: 360px) {
  nav { --space: 10px; }
  .logo { font-size: 15px; }
  .actions { gap: 8px; }
  .action { font-size: 14px; gap: 6px; padding-inline: 14px; }
  .quick { padding-inline: 10px; font-size: 12px; }
  .downloads a svg:last-child { display: none; }
}
@media (max-width: 315px) {
  .logo img { display: none; }
  .actions .action { padding-inline: 9px; }
}
@media (prefers-reduced-motion: reduce) {
  .action:is(:hover,:active) { transform: none; }
  .copy section { translate: none; }
}
</style>

<script setup lang="ts">
import BeadCamera from './BeadCamera.vue'
import GlassOptics from './GlassOptics.vue'
import WorkbenchIcon from './WorkbenchIcon.vue'
import PalettePanel from './PalettePanel.vue'
import { vSheen } from '../ui/sheen'
defineProps<{ busy: boolean; notice: string }>()
defineEmits<{ choose: [] }>()
</script>

<template>
  <div v-sheen class="import-area">
    <section class="drop-zone" aria-labelledby="drop-title">
      <GlassOptics :rim="22" :radius="38" :blur="12" />
      <div class="pegboard" aria-hidden="true"></div>
      <BeadCamera />
      <h1 id="drop-title"><span class="pointer-copy">拖放图片到这里</span><span class="touch-copy">把图片变成拼豆图纸</span></h1>
      <button v-sheen type="button" class="import-button" :disabled="busy" @click="$emit('choose')">
        <svg width="0" height="0" aria-hidden="true">
          <filter id="join-bead" x="-20%" y="-50%" width="140%" height="200%" color-interpolation-filters="sRGB">
            <feGaussianBlur stdDeviation="5" />
            <feColorMatrix values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 19 -8" />
            <feComposite in="SourceGraphic" operator="over" />
          </filter>
        </svg>
        <span class="liquid" aria-hidden="true"></span>
        <span class="import-icon"><WorkbenchIcon name="import" :size="21" /></span>
        <span class="import-label">{{ busy ? '读取中…' : '导入图片' }}</span>
      </button>
      <p class="import-hint">PNG、JPEG、WebP 等<span><WorkbenchIcon name="shield" :size="16" />仅在本机处理</span></p>
      <p v-if="notice" class="error-note" role="alert"><WorkbenchIcon name="warning" :size="17" />{{ notice }}</p>
    </section>
    <PalettePanel compact />
  </div>
</template>

<style scoped>
.import-area { position: relative; width: min(680px, 100%); margin: auto; }
.drop-zone {
  position: relative; isolation: isolate;
  display: flex; flex-direction: column; align-items: center; justify-content: center;
  min-height: clamp(414px, 59dvh, 548px); padding: 24px 16px 42px; text-align: center;
  border: 1px solid #ffffffd6; border-radius: 38px;
  box-shadow: 0 28px 66px -18px #30699f3d, 0 5px 14px #365d8a12, 0 0 1px 1px #5d91bf29;
}
.drop-zone .glass-optics { z-index: -2; }
.drop-zone::before, .pegboard {
  position: absolute; inset: 0; z-index: -1; border-radius: inherit; pointer-events: none;
}
.drop-zone::before {
  content: '';
  background: radial-gradient(ellipse 58% 55% at var(--light-x, 20%) var(--light-y, 0%), #ffffff61, transparent),
    linear-gradient(147deg, #ffffff59, #fafdffb8 48%, #eff8ff99);
  box-shadow: var(--glass-edge), inset -3px -5px 14px #99c8f552, inset 0 0 20px #ffffffa6;
}
.pegboard {
  inset: 9px; border-radius: 30px;
  background: radial-gradient(circle, #fff 1px, #4876a64a 1.5px, transparent 2px) center / 19px 19px;
  mask-image: radial-gradient(ellipse, transparent 26%, #000b 85%);
}
.bead-camera { width: min(93%, clamp(244px, 37dvh, 336px)); }
h1 { margin: 10px 0 23px; font-size: clamp(24px, 2.25vw, 30px); letter-spacing: .025em; font-weight: 700; }
.import-button {
  --diameter: 52px; --join: 3px; --inset: 3px; --icon: 59px; --label: 113px;
  position: relative; width: 196px; height: var(--diameter); background: none; padding: 0;
  border: 0; border-radius: 99px; font-size: 17px; font-weight: 670;
  transition: transform .42s var(--elastic);
}
.import-button > svg { position: absolute; }
/* Filter the two glass shapes together while keeping the label and icon sharp. */
.liquid { position: absolute; inset: 0; filter: url(#join-bead) drop-shadow(0 5px 6px #3580bf42); }
.liquid::before, .liquid::after {
  content: ''; position: absolute; top: 0; bottom: 0; border-radius: 99px;
  background: var(--button-glass); box-shadow: var(--button-edge);
  transition: left .42s var(--elastic), right .42s var(--elastic);
}
.liquid::before { left: var(--inset); width: var(--diameter); }
.liquid::after { left: var(--join); right: var(--inset); }
.import-icon, .import-label {
  position: absolute; top: 50%; translate: -50% -50%; transition: left .42s var(--elastic);
  display: flex; align-items: center; white-space: nowrap;
}
.import-icon { left: var(--icon); }
.import-label { left: var(--label); }
@media (prefers-reduced-motion: no-preference) {
  .import-button:is(:hover, :focus-visible) {
    --inset: -3px; --join: 62px; --icon: 23px; --label: 130px;
    transform: scale(1.04);
  }
  .import-button:is(:active, :disabled) {
    --inset: 4px; --join: 4px; --icon: 58px; --label: 112px;
    transform: scale(1.07, 1.11);
  }
  .import-button:active :is(.import-icon, .import-label),
  .import-button:active .liquid::before, .import-button:active .liquid::after { transition-duration: .16s; }
}
@media (forced-colors: active) {
  .liquid { display: none; }
  .import-button { border: 1px solid ButtonText; }
}
.import-hint, .import-hint span { display: flex; align-items: center; gap: 5px; }
.import-hint {
  flex-wrap: wrap; justify-content: center; gap: 6px 14px;
  margin-top: 18px; color: var(--secondary); font-size: 13px;
}
.import-hint span { padding-left: 13px; border-left: 1px solid var(--line); }
.error-note { margin-top: 14px; max-width: min(96%, 560px); border-radius: 10px; text-align: left; }
@media (prefers-reduced-transparency: reduce) { .drop-zone { background: #f6faff; } }
@media (max-width: 600px) {
  .import-area { width: calc(100% - 12px); }
  .drop-zone { min-height: clamp(360px, 53dvh, 490px); padding-inline: 10px; }
  h1 { font-size: clamp(20px, 5.7vw, 24px); }
  .import-button { font-size: 16px; }
  .import-hint { font-size: 12px; gap: 6px; }
  .import-hint span { padding-left: 6px; }
}
@media (max-height: 525px) {
  .drop-zone { min-height: 0; padding-block: 12px 20px; }
  .bead-camera { width: 160px; }
  h1 { font-size: 20px; margin-block: 0 12px; }
}
@media (max-width: 300px) {
  .import-hint span { border-left: none; }
}
@media (min-width: 550px) and (max-height: 480px) {
  .drop-zone {
    display: grid; grid-template-columns: 40% 1fr; justify-items: center; align-content: center;
    min-height: 0; padding: 18px; border-radius: 28px;
  }
  .bead-camera { width: min(100%, 245px); grid-row: 1 / 4; }
  .import-hint { margin-top: 12px; gap: 6px; font-size: 12px; }
  .error-note { grid-column: 1 / -1; }
}
</style>

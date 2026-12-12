<script setup lang="ts">
import BeadCamera from './BeadCamera.vue'
import WorkbenchIcon from './WorkbenchIcon.vue'
import PalettePanel from './PalettePanel.vue'
defineProps<{ busy: boolean; notice: string }>()
defineEmits<{ choose: [] }>()
</script>

<template>
  <div class="import-area">
    <section class="drop-zone" aria-labelledby="drop-title">
      <BeadCamera />
      <h1 id="drop-title">拖放图片到这里</h1>
      <button type="button" class="primary-button" :disabled="busy" @click="$emit('choose')">
        <WorkbenchIcon name="import" :size="19" />{{ busy ? '读取中…' : '导入图片' }}
      </button>
      <p class="import-hint">PNG、JPEG、WebP 等<span><WorkbenchIcon name="shield" :size="16" />仅在本机处理</span></p>
      <p v-if="notice" class="error-note" role="alert"><WorkbenchIcon name="warning" :size="17" />{{ notice }}</p>
    </section>
    <PalettePanel compact />
  </div>
</template>

<style scoped>
.import-area { width: min(880px, 100%); margin: auto; }
.drop-zone {
  display: flex; flex-direction: column; align-items: center; justify-content: center;
  min-height: clamp(410px, 62dvh, 590px); padding: 32px 14px 48px; text-align: center;
  border: 2px dashed #c6c2e4; border-radius: 28px; background-color: #fdfdff;
  background-image: radial-gradient(ellipse at 50% 52%, #fdfdff 4%, #fdfdffbe 30%, transparent 70%), var(--dots);
  background-size: auto, 16px 16px; background-position: center;
  transition: border-color .18s;
}
.drop-zone:focus-within, .drop-zone:hover { border-color: #9a8cd9; }
.bead-camera { width: min(85%, clamp(230px, 38dvh, 326px)); height: auto; aspect-ratio: 326 / 218; }
h1 { margin: 8px 0 22px; font-size: clamp(23px, 2.2vw, 30px); letter-spacing: .015em; font-weight: 720; }
.primary-button { min-height: 48px; min-width: 176px; font-size: 16px; }
.import-hint, .import-hint span { display: flex; align-items: center; gap: 5px; }
.import-hint {
  flex-wrap: wrap; justify-content: center; gap: 6px 14px;
  margin-top: 18px; color: var(--secondary); font-size: 13px;
}
.import-hint span { padding-left: 13px; border-left: 1px solid var(--line); }
.error-note { margin-top: 14px; max-width: min(96%, 560px); border-radius: 10px; text-align: left; }
@media (max-width: 600px) {
  .drop-zone { min-height: clamp(360px, 60dvh, 500px); border-radius: 22px; }
  .import-hint { font-size: 12px; gap: 6px; }
  .import-hint span { padding-left: 6px; }
}
@media (max-height: 570px) {
  .drop-zone { min-height: 0; padding-block: 12px 20px; }
  .bead-camera { width: 160px; }
  h1 { font-size: 20px; margin-block: 0 12px; }
}
</style>

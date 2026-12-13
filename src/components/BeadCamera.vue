<script setup lang="ts">
import { onMounted, ref } from 'vue'
import GlassOptics from './GlassOptics.vue'

// A camera assembled from individual fuse beads, including the hollow centers.
const canvas = ref<HTMLCanvasElement>()
const pattern = [
  '          KKKKKK       ',
  '   rrr   KiiiiiiK      ',
  '  KRRRK KLiKKKKiLK     ',
  ' KiiiiiiiiiiKKKKKiiiiK ',
  'KiiiiiiiiiiKLLLLLKimmLK',
  'KLLLLLLLLLKLiiiiiLKmmLK',
  'KpprympppKLibbbbbiLKppK',
  'KpprympppKLibhhbbiLKpPK',
  'KpprympppKLibhkkbiLKpPK',
  'KpprympppKLibkkkbiLKpPK',
  'KpprympppKLibbbhbiLKpPK',
  'KpprymppppKLiiiiiLKppPK',
  'KPPRymPPPPPKLLLLLKPPPPK',
  ' KiLLLLLLLLLKKKKKLLLLK ',
  '  KKKKKKKKKKKKKKKKKKK  ',
]
const colors: Record<string, string> = {
  r: '#f3ba6c', R: '#c07f43', y: '#fff1cf', L: '#bdd7ee', i: '#fbfdff', p: '#88caff',
  P: '#508fcb', K: '#254c72', k: '#102d4f', m: '#b9e8ff', b: '#3d81bc', h: '#eafaff',
}

function drawCamera() {
  if (!canvas.value) return
  const scale = Math.max(2, Math.min(window.devicePixelRatio || 1, 3))
  const width = 326, height = 218
  canvas.value.width = width * scale
  canvas.value.height = height * scale
  const ctx = canvas.value.getContext('2d')
  if (!ctx) return
  ctx.scale(scale, scale)

  function bead(c: CanvasRenderingContext2D, x: number, y: number, color: string) {
    const radius = 5.05
    c.save()
    c.translate(x, y)
    c.fillStyle = '#1a3b5c'
    c.beginPath()
    c.ellipse(.9, 3.6, radius, radius * .94, 0, 0, Math.PI * 2)
    c.fill()
    c.fillStyle = color
    c.globalAlpha = .63
    c.beginPath()
    c.ellipse(.5, 2, radius, radius * .94, 0, 0, Math.PI * 2)
    c.fill()
    c.globalAlpha = 1
    const face = c.createLinearGradient(-3, -5, 3, 5)
    face.addColorStop(0, '#ffffff')
    face.addColorStop(.18, color)
    face.addColorStop(.82, color)
    face.addColorStop(1, '#6a87a1')
    c.fillStyle = face
    c.beginPath()
    c.ellipse(0, 0, radius, radius * .94, 0, 0, Math.PI * 2)
    c.fill()
    c.fillStyle = '#183955'
    c.globalAlpha = .68
    c.beginPath()
    c.ellipse(.1, -.1, radius * .32, radius * .31, 0, 0, Math.PI * 2)
    c.fill()
    c.restore()
  }

  ctx.translate(160, 112)
  ctx.rotate(-.117)
  const shadow = ctx.createRadialGradient(3, 145, 10, 3, 145, 116)
  shadow.addColorStop(0, 'rgba(35, 88, 137, .38)')
  shadow.addColorStop(1, 'rgba(35, 88, 137, 0)')
  ctx.save()
  ctx.scale(1, .38)
  ctx.fillStyle = shadow
  ctx.fillRect(-114, 28, 234, 234)
  ctx.restore()
  pattern.forEach((row, y) => Array.from(row).forEach((code, x) => {
    if (colors[code]) bead(ctx, (x - 11) * 10, (y - 7) * 9.45, colors[code])
  }))
}

onMounted(drawCamera)
</script>

<template>
  <div class="bead-camera" aria-hidden="true">
    <canvas ref="canvas" />
    <span class="camera-lens"><GlassOptics :rim="8" /></span>
  </div>
</template>

<style scoped>
.bead-camera {
  position: relative; aspect-ratio: 326 / 218;
  animation: settle .65s var(--elastic);
}
canvas { display: block; width: 100%; }
.camera-lens {
  position: absolute; width: 20.8%; aspect-ratio: 1; left: 48.1%; top: 38.5%; border-radius: 50%;
  box-shadow: 0 2px 5px #0c386755;
}
.camera-lens::after {
  content: ''; position: absolute; inset: 0; border-radius: inherit;
  background: radial-gradient(circle at calc(18% + var(--light-x, 30%) * .4) calc(18% + var(--light-y, 30%) * .32), white 4%, #d6f5ff8c 9%, transparent 30%),
    linear-gradient(135deg, #ffffff9e, #91d6ff30 38%, #275b8d36 62%, #b6e6ff9c);
  box-shadow: var(--glass-edge), inset 0 -4px 8px #b5e6ffac;
}
@keyframes settle {
  from { transform: translateY(-16px) scale(.91) rotate(-4deg); }
  to { transform: none; }
}
</style>

<script setup lang="ts">
import { onMounted, ref } from 'vue'

// A camera assembled from individual fuse beads, including the hollow centers.
const canvas = ref<HTMLCanvasElement>()
const pattern = [
  '   rrr     pppppp      ',
  '  LLLLiiipppPPPPpp     ',
  ' LLiiiiiiiiiiiiiiiiii  ',
  ' LLiiiiiiiipppppiiimmL ',
  ' PpppppppppkLLLLLpiiiP ',
  ' PpPPPPppkLLiiiiLLkppP ',
  ' PpPPPPpkLiibbbbiLLkpP ',
  ' PpPPPPpkLibbhhbbiLkpP ',
  ' PpPPPPpkLibhkkkbiLkpP ',
  ' PpPPPPpkLibbkkbbiLkpP ',
  ' PpPPPPppkLibbbbiLkppP ',
  ' PpPPPPpppkLiiiLLkpppP ',
  ' PPppppppppkkLLLkpppPP ',
  '  KKKKKKKKKKKKKKKKKKK  ',
]
const colors: Record<string, string> = {
  r: '#f88770', L: '#a092d6', i: '#f5eee9', p: '#9a85ef', P: '#7966cd',
  K: '#584a94', k: '#4d477b', m: '#a3dbc9', b: '#797bb1', h: '#b2e1e0',
}

function drawCamera() {
  if (!canvas.value) return
  const scale = Math.min(window.devicePixelRatio || 1, 3)
  const width = 326, height = 218
  canvas.value.width = width * scale
  canvas.value.height = height * scale
  const ctx = canvas.value.getContext('2d')
  if (!ctx) return
  ctx.scale(scale, scale)

  function bead(c: CanvasRenderingContext2D, x: number, y: number, color: string, radius = 5.05) {
    c.save()
    c.translate(x, y)
    c.fillStyle = '#51436d'
    c.beginPath()
    c.ellipse(.6, 2.2, radius, radius * .94, 0, 0, Math.PI * 2)
    c.fill()
    const face = c.createLinearGradient(-3, -5, 3, 5)
    face.addColorStop(0, '#ffffff')
    face.addColorStop(.18, color)
    face.addColorStop(.82, color)
    face.addColorStop(1, '#796c90')
    c.fillStyle = face
    c.beginPath()
    c.ellipse(0, 0, radius, radius * .94, 0, 0, Math.PI * 2)
    c.fill()
    c.fillStyle = '#30233f'
    c.globalAlpha = .66
    c.beginPath()
    c.ellipse(.1, -.1, radius * .34, radius * .33, 0, 0, Math.PI * 2)
    c.fill()
    c.restore()
  }

  ctx.translate(157, 116)
  ctx.rotate(-.117)
  const shadow = ctx.createRadialGradient(3, 33, 8, 3, 33, 112)
  shadow.addColorStop(0, 'rgba(82, 65, 138, .22)')
  shadow.addColorStop(1, 'rgba(82, 65, 138, 0)')
  ctx.save()
  ctx.scale(1, .65)
  ctx.fillStyle = shadow
  ctx.fillRect(-114, -80, 230, 230)
  ctx.restore()
  pattern.forEach((row, y) => Array.from(row).forEach((code, x) => {
    if (colors[code]) bead(ctx, (x - 11.5) * 9.55, (y - 6.9) * 9.35, colors[code])
  }))
  const sparkle = [[0, -1], [-1, 0], [0, 0], [1, 0], [0, 1]]
  sparkle.forEach(([x, y]) => bead(ctx, 115 + x * 8.5, -65 + y * 8.5, '#f3c95d', 4.5))
  bead(ctx, -133, 8, '#9bcfbe', 5.3)
  bead(ctx, -123, 31, '#eb9d85', 4.4)
  bead(ctx, 126, 51, '#a79ad8', 4.8)
}

onMounted(drawCamera)
</script>

<template><canvas ref="canvas" class="bead-camera" aria-hidden="true" /></template>

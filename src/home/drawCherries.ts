import { cellSize, paintGrid } from '../render/patternCanvas'
import { materials, pattern } from './cherries'

// All three views use the same 640 × 560 drawing space. One dot in the
// materials view is one bead, with an extra gap after every group of five.
const { width, height } = pattern
const taken = materials.map(() => 0)
const beads = pattern.matrix.flatMap((index, i) => {
  if (!index) return []
  const row = materials.findIndex(color => color.index === index)
  const { hex, count } = materials[row]
  const slot = taken[row]++
  const column = slot % 20
  return [{
    hex,
    x: i % width - (width - 1) / 2,
    y: Math.floor(i / width) - (height - 1) / 2,
    listX: 101 + column * 21 + Math.floor(column / 5) * 6,
    listY: (row + .5) * 560 / materials.length + (Math.floor(slot / 20) - Math.floor((count - 1) / 20) / 2) * 18,
  }]
})

function ease(value: number) {
  const t = Math.max(0, Math.min(value, 1))
  return t * t * (3 - 2 * t)
}

// Project a hollow cylinder. Its side wall gets shorter as the camera moves
// overhead. Render just one sprite per colour and angle, even for a full row.
function cylinder(hex: string, angle: number, sprite = document.createElement('canvas')) {
  if (sprite.width !== 104) {
    sprite.width = 104
    sprite.height = 180
  }
  const ctx = sprite.getContext('2d')!
  ctx.clearRect(0, 0, 104, 180)
  ctx.save()
  const top = -43 * Math.sin(angle)
  const radius = 49 * Math.cos(angle)
  ctx.translate(52, 90)
  ctx.beginPath()
  ctx.ellipse(0, -top, 49, radius, 0, 0, Math.PI)
  ctx.lineTo(-49, top)
  ctx.lineTo(49, top)
  ctx.closePath()
  ctx.fillStyle = hex
  ctx.fill()
  const side = ctx.createLinearGradient(-49, 0, 49, 0)
  side.addColorStop(0, '#20032b80')
  side.addColorStop(.18, '#ffffff30')
  side.addColorStop(.45, '#38062333')
  side.addColorStop(.85, '#29042588')
  side.addColorStop(1, '#2d091652')
  ctx.fillStyle = side
  ctx.fill()

  ctx.translate(0, top)
  ctx.scale(1, radius / 49)
  ctx.beginPath()
  ctx.arc(0, 0, 49, 0, Math.PI * 2)
  ctx.fillStyle = hex
  ctx.fill()
  const face = ctx.createLinearGradient(-21, -45, 23, 44)
  face.addColorStop(0, '#fff9')
  face.addColorStop(.06, '#fff3')
  face.addColorStop(.44, '#fff0')
  face.addColorStop(.89, '#36042f0c')
  face.addColorStop(1, '#58052262')
  ctx.fillStyle = face
  ctx.fill()
  ctx.beginPath()
  ctx.arc(0, 0, 45, 3.72, 4.74)
  ctx.lineWidth = 2.5
  ctx.strokeStyle = '#ffffff99'
  ctx.stroke()

  ctx.beginPath()
  ctx.arc(0, 0, 20, 0, Math.PI * 2)
  ctx.clip()
  const core = ctx.createLinearGradient(5, -20, -5, 21)
  core.addColorStop(0, '#1c0423eb')
  core.addColorStop(.64, '#29042492')
  core.addColorStop(1, '#42041b39')
  ctx.fillStyle = core
  ctx.fill()
  ctx.beginPath()
  ctx.arc(0, -2 * top * 49 / radius, 20, 0, Math.PI * 2)
  ctx.fillStyle = '#edf6ff'
  ctx.fill()
  ctx.restore()
  return sprite
}

export function cherryRenderer(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d')!
  ctx.setTransform(canvas.width / 640, 0, 0, canvas.height / 560, 0, 0)
  const sprites = new Map<string, HTMLCanvasElement>()
  let previousAngle: number
  const grid = document.createElement('canvas')
  grid.width = width * cellSize * 2
  grid.height = height * cellSize * 2
  const pen = grid.getContext('2d')!
  pen.scale(2, 2)
  paintGrid(pen, pattern, true, true)

  // The loose beads tumble out of view independently of the mounted ones.
  const loose = [
    { x: 87, y: 115, color: 'F2', size: 42, tilt: .68, spin: -.8 },
    { x: 514, y: 105, color: 'F14', size: 31, tilt: .38, spin: .45 },
    { x: 587, y: 213, color: 'B7', size: 53, tilt: 1.02, spin: .68 },
    { x: 65, y: 477, color: 'F14', size: 36, tilt: .33, spin: -.3 },
    { x: 592, y: 461, color: 'F8', size: 29, tilt: .86, spin: -1.2 },
  ].map(item => ({ ...item, sprite: cylinder(materials.find(m => m.code === item.color)!.hex, item.tilt) }))

  return (progress: number) => {
    ctx.clearRect(0, 0, 640, 560)
    const align = ease(progress / .66)
    const reveal = ease((progress - .49) / .37)
    const separate = ease((progress - 1.04) / .32)
    const angle = .52 * (1 - align) + .23 * separate
    const roll = -.19 * (1 - align)
    const pitch = 25.8 + 2.2 * align

    if (reveal > 0 && separate < 1) {
      ctx.globalAlpha = reveal * (1 - separate)
      ctx.drawImage(grid, 26, 56, width * 28, height * 28)
      ctx.globalAlpha = 1
    }
    if (progress < .6) {
      const drift = ease(progress / .6)
      for (const { x, y, spin, sprite, size } of loose) {
        ctx.save()
        ctx.translate(x + (x - 320) * drift * .22, y + (y - 280) * drift * .55)
        ctx.rotate(spin * (1 + drift * 3))
        ctx.scale(1 - drift, 1 - drift)
        ctx.drawImage(sprite, -.52 * size, -.9 * size, 1.04 * size, 1.8 * size)
        ctx.restore()
      }
    }
    if (progress >= .98 && progress <= 1.04) return
    if (angle !== previousAngle) {
      for (const { hex } of materials) sprites.set(hex, cylinder(hex, angle, sprites.get(hex)))
      previousAngle = angle
    }
    for (const { x, y, hex, listX, listY } of beads) {
      // Sweep diagonally across the sheet, then sort the very same cells into rows.
      const delay = (x + y + 18) / 36
      const show = progress < 1
        ? 1 - ease((progress - .45 - delay * .3) / .23)
        : ease((progress - 1.04 - delay * .12) / .18)
      if (!show) continue
      const sort = ease((progress - 1.15 - delay * .29) / .52)
      const lift = Math.sin(align * Math.PI) * Math.sin(delay * Math.PI * 3) * 32
      const bx = 320 + (x * Math.cos(roll) - y * Math.sin(roll)) * pitch
      const by = 280 + (x * Math.sin(roll) + y * Math.cos(roll)) * pitch * Math.cos(angle) - lift
      const cx = bx + (listX - bx) * sort
      const cy = by + (listY - by) * sort - 58 * Math.sin(sort * Math.PI)
      const size = (pitch + (18 - pitch) * sort) * show
      ctx.drawImage(sprites.get(hex)!, cx - .52 * size, cy - .9 * size, 1.04 * size, 1.8 * size)
    }
  }
}

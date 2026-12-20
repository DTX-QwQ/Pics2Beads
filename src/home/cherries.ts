import palette from '../data/mard-221.json'
import { countMaterials, createPattern } from '../models/pattern'

// Keep the Home sample in the same one-based palette indices as an editable sheet.
const codes: Record<string, string> = {
  s: 'B12', g: 'B7', l: 'B13', r: 'F2', d: 'F8', p: 'F14', w: 'H1',
}
const rows = [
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
]
const width = 21
const indices = new Map(palette.colors.map(({ code }, i) => [code, i + 1]))
export const pattern = createPattern({
  palette, width, height: rows.length,
  matrix: rows.flatMap(row => [...row.padEnd(width)].map(key => indices.get(codes[key]) ?? 0)),
})
export const usage = countMaterials(pattern)
export const materials = [...usage.materials].sort((a, b) => b.count - a.count)

import { seededRng } from '../rng'

// Each character here occupies one cell, including a placeholder for the
// second half of a wide glyph. Text never leaves the snapshot builder.
export interface TextRow { left: number; y: number; cell: number; text: string; red?: boolean }
export interface Edge { x: number; y: number; end: number }
export interface Wall { x: number; top: number; bottom: number }
export interface Ledge extends Edge { word: boolean; hot: boolean; label: string }
export interface Peg { x: number; y: number; ledge: number }
export interface Level {
  width: number; height: number; floor: number
  ledges: Ledge[]; walls: Wall[]; beads: Peg[]; pegs: Peg[]; lines: Edge[]; starts: Edge[]
}

const furniture = ['[___________]', '|__|  |__|', '   /---\\   ', '============', '[___] [___]']

export function buildLevel(width: number, height: number, rows: TextRow[], edges: Edge[] = [], walls: Wall[] = [], seed = 1): Level {
  const random = seededRng(seed)
  const floor = height - 4
  const ledges: Ledge[] = [], lines: Edge[] = [], starts: Edge[] = []
  const beads: Peg[] = [], pegs: Peg[] = []
  for (const row of rows) {
    if (row.y < 34 || row.y >= floor) continue
    const hot = !!row.red || /error|failed/i.test(row.text)
    const first = ledges.length
    for (const match of row.text.matchAll(/\S+/g)) {
      const left = row.left + match.index! * row.cell
      const x = Math.max(0, left), end = Math.min(width, left + match[0].length * row.cell)
      if (x < end) ledges.push({ x, end, y: row.y, hot, word: true, label: '' })
    }
    if (!hot && ledges.length > first) {
      const x = ledges[first].x, end = ledges[ledges.length - 1].end
      if (end - x >= 150) lines.push({ x, end, y: row.y })
    }
  }
  // Add shelves only in empty bands, so a short prompt still makes a level.
  for (let y = floor - 78; y > 60; y -= 88) {
    if (ledges.some(l => Math.abs(l.y - y) < 44 && l.end - l.x >= 24)) continue
    for (let left = 0; left < width - 100; left += 260) {
      const label = furniture[Math.floor(random() * furniture.length)]
      const span = label.length * 9
      const x = Math.max(0, Math.min(width - span, left + 24 + random() * 100))
      const end = Math.min(width, x + span)
      ledges.push({ x, y, end, label, hot: false, word: false })
      if (lines.length === 0) lines.push({ x, y, end })
    }
  }
  for (const edge of edges) {
    if (edge.y >= 32 && edge.y < floor && edge.end > edge.x) ledges.push({ ...edge, word: false, hot: false, label: '' })
  }
  ledges.sort((a, b) => b.y - a.y || a.x - b.x)
  let lastPeg = Infinity, lastBead = Infinity
  for (let i = 0; i < ledges.length; i++) {
    const l = ledges[i]
    if (!l.hot && (l.word || l.label) && starts[starts.length - 1]?.y !== l.y) starts.push(l)
    // Use the space just beyond each lip, away from the next word.
    const next = ledges[i + 1]
    const gap = (next?.y === l.y ? next.x : width) - l.end
    if (l.y > 64 && !l.hot && gap >= 32 && (lastBead === l.y || lastBead - l.y > 46)) {
      const x = l.end + Math.min(gap / 2, 110)
      if (lastBead !== l.y || x - beads[beads.length - 1].x > 180) {
        beads.push({ x, y: l.y - 12, ledge: i })
        lastBead = l.y
      }
    }
    if (l.y < 70 || l.y > floor - 95 || (lastPeg - l.y < 52 && lastPeg !== l.y)) continue
    const prev = pegs[pegs.length - 1]
    for (let x = l.x + Math.min(30, (l.end - l.x) / 2); x < l.end; x += 94) {
      if (x < 20 || x > width - 20 || (prev?.y === l.y && x - prev.x < 70)) continue
      pegs.push({ x, y: l.y, ledge: i })
      lastPeg = l.y
    }
  }
  for (const wall of walls) {
    for (let y = Math.max(86, wall.top + 20); y < Math.min(floor - 95, wall.bottom); y += 80) {
      if (!pegs.some(p => Math.abs(p.y - y) < 32 && Math.abs(p.x - wall.x) < 40)) pegs.push({ x: wall.x, y, ledge: -1 })
    }
  }
  return { width, height, floor, ledges, walls, beads, pegs, lines, starts }
}

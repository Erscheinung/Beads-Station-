// Idle ASCII scenes. Each scene is a deterministic frame generator: give it a
// size and a seeded random source, call `step()` once per frame, read
// `render()`. No DOM, no clock. Sizes are clamped so a frame is always small.
// Our own designs; nothing here copies an existing animation.

import { between, pick, seededRng, type Rng } from './rng'
import { SCENE_IDS, type SceneId } from '../state/charmPreferences'

export const SCENE_FPS = 12
export const MIN_COLS = 24
export const MAX_COLS = 140
export const MIN_ROWS = 8
export const MAX_ROWS = 48

export interface Scene {
  id: SceneId
  cols: number
  rows: number
  /** True for a few frames while lightning lights the sky. */
  flash: boolean
  step(): void
  /** `rows` lines of exactly `cols` characters, joined by newlines. */
  render(): string
}

class Grid {
  readonly cells: string[][]
  constructor(readonly cols: number, readonly rows: number) {
    this.cells = Array.from({ length: rows }, () => Array<string>(cols).fill(' '))
  }
  clear() { for (const row of this.cells) row.fill(' ') }
  put(x: number, y: number, ch: string) {
    const column = Math.round(x), row = Math.round(y)
    if (column >= 0 && column < this.cols && row >= 0 && row < this.rows) this.cells[row][column] = ch
  }
  text(x: number, y: number, text: string) { for (let i = 0; i < text.length; i++) this.put(x + i, y, text[i]) }
  toString() { return this.cells.map(row => row.join('')).join('\n') }
}

function clampSize(cols: number, rows: number): [number, number] {
  const safe = (value: number, low: number, high: number) => Math.min(high, Math.max(low, Number.isFinite(value) ? Math.floor(value) : low))
  return [safe(cols, MIN_COLS, MAX_COLS), safe(rows, MIN_ROWS, MAX_ROWS)]
}

// ---------- aquarium ----------

const FISH_RIGHT = ['><>', '><))>', '><(((>', '>=>']
const FISH_LEFT = ['<><', '<((><', '<)))><', '<=<']

function aquarium(cols: number, rows: number, rng: Rng): Scene {
  const grid = new Grid(cols, rows)
  const floor = rows - 2
  interface Fish { x: number; y: number; speed: number; kind: number }
  const fish: Fish[] = Array.from({ length: Math.max(3, Math.min(9, Math.floor(cols / 14))) }, () => ({
    x: between(rng, 0, cols), y: between(rng, 2, floor - 3), speed: pick(rng, [-1, 1]) * between(rng, 0.15, 0.6), kind: Math.floor(rng() * FISH_RIGHT.length),
  }))
  const bubbles: { x: number; y: number; speed: number }[] = []
  const weed = Array.from({ length: Math.max(3, Math.floor(cols / 12)) }, () => ({ x: Math.floor(between(rng, 1, cols - 2)), height: Math.floor(between(rng, 2, 5)), phase: rng() * 6 }))
  let frame = 0
  const scene: Scene = {
    id: 'aquarium', cols, rows, flash: false,
    step() {
      frame++
      for (const f of fish) {
        f.x += f.speed
        const width = FISH_RIGHT[f.kind].length
        if (f.speed > 0 && f.x > cols + 1) { f.x = -width; f.y = between(rng, 2, floor - 3) }
        if (f.speed < 0 && f.x < -width - 1) { f.x = cols; f.y = between(rng, 2, floor - 3) }
        if (rng() < 0.02) bubbles.push({ x: f.x + (f.speed > 0 ? width : 0), y: f.y, speed: between(rng, 0.2, 0.5) })
      }
      if (rng() < 0.08) bubbles.push({ x: between(rng, 0, cols), y: floor, speed: between(rng, 0.2, 0.5) })
      for (const b of bubbles) { b.y -= b.speed; b.x += (rng() - 0.5) * 0.3 }
      for (let i = bubbles.length - 1; i >= 0; i--) if (bubbles[i].y < 0) bubbles.splice(i, 1)
      if (bubbles.length > 40) bubbles.splice(0, bubbles.length - 40)
    },
    render() {
      grid.clear()
      for (let x = 0; x < cols; x++) { grid.put(x, rows - 1, x % 3 === 0 ? '.' : ','); grid.put(x, rows - 2, x % 5 === 0 ? ':' : ' ') }
      for (const w of weed) for (let h = 0; h < w.height; h++) grid.put(w.x + Math.sin(frame / 8 + w.phase + h) * 0.9, floor - h, h % 2 ? '(' : ')')
      for (const f of fish) grid.text(f.x, f.y, (f.speed > 0 ? FISH_RIGHT : FISH_LEFT)[f.kind])
      for (const b of bubbles) grid.put(b.x, b.y, b.y > rows * 0.5 ? '.' : b.y > rows * 0.25 ? 'o' : 'O')
      return grid.toString()
    },
  }
  return scene
}

// ---------- rain ----------

function rain(cols: number, rows: number, rng: Rng): Scene {
  const grid = new Grid(cols, rows)
  const ground = rows - 1
  interface Drop { x: number; y: number; speed: number }
  const drops: Drop[] = []
  const splashes: { x: number; life: number }[] = []
  let bolt: { x: number; points: [number, number, string][] } | null = null
  let boltFrames = 0
  const scene: Scene = {
    id: 'rain', cols, rows, flash: false,
    step() {
      const spawn = Math.max(1, Math.floor(cols / 14))
      for (let i = 0; i < spawn; i++) drops.push({ x: between(rng, 0, cols + rows / 3), y: 0, speed: between(rng, 1, 2.2) })
      for (const drop of drops) { drop.y += drop.speed; drop.x -= drop.speed * 0.35 }
      for (let i = drops.length - 1; i >= 0; i--) {
        if (drops[i].y >= ground) {
          if (splashes.length < 60) splashes.push({ x: drops[i].x, life: 3 })
          drops.splice(i, 1)
        }
      }
      for (const s of splashes) s.life--
      for (let i = splashes.length - 1; i >= 0; i--) if (splashes[i].life <= 0) splashes.splice(i, 1)
      if (boltFrames > 0) { boltFrames--; if (boltFrames === 0) { bolt = null; scene.flash = false } }
      else if (rng() < 0.012) {
        let x = between(rng, cols * 0.15, cols * 0.85)
        const points: [number, number, string][] = []
        for (let y = 0; y < ground; y++) {
          const drift = pick(rng, [-1, 0, 0, 1])
          points.push([x, y, drift < 0 ? '/' : drift > 0 ? '\\' : '|'])
          x += drift
        }
        bolt = { x, points }
        boltFrames = 3
        scene.flash = true
      }
    },
    render() {
      grid.clear()
      for (let x = 0; x < cols; x++) grid.put(x, ground, '_')
      for (const drop of drops) grid.put(drop.x, drop.y, drop.speed > 1.7 ? '|' : '\'')
      for (const s of splashes) { grid.put(s.x - 1, ground - 1, s.life > 1 ? '.' : ' '); grid.put(s.x + 1, ground - 1, s.life > 1 ? '.' : ' '); grid.put(s.x, ground - 1, '_') }
      if (bolt) for (const [x, y, ch] of bolt.points) grid.put(x, y, ch)
      return grid.toString()
    },
  }
  return scene
}

// ---------- night sky ----------

const STAR_CHARS = ['.', '.', '+', '*', '`']

function stars(cols: number, rows: number, rng: Rng): Scene {
  const grid = new Grid(cols, rows)
  const field = Array.from({ length: Math.floor((cols * rows) / 22) }, () => ({ x: Math.floor(rng() * cols), y: Math.floor(rng() * rows), ch: pick(rng, STAR_CHARS), phase: Math.floor(rng() * 40), period: 20 + Math.floor(rng() * 40) }))
  const moonX = Math.floor(cols * 0.8), moonY = 2
  let shooting: { x: number; y: number; vx: number; vy: number; life: number } | null = null
  let frame = 0
  const scene: Scene = {
    id: 'stars', cols, rows, flash: false,
    step() {
      frame++
      if (shooting) {
        shooting.x += shooting.vx; shooting.y += shooting.vy; shooting.life--
        if (shooting.life <= 0 || shooting.x >= cols + 6 || shooting.y >= rows) shooting = null
      } else if (rng() < 0.01) {
        shooting = { x: between(rng, 0, cols * 0.5), y: between(rng, 0, rows * 0.3), vx: between(rng, 2, 3), vy: between(rng, 0.5, 1), life: 18 }
      }
    },
    render() {
      grid.clear()
      for (const s of field) if ((frame + s.phase) % s.period < s.period - 5) grid.put(s.x, s.y, s.ch)
      grid.text(moonX, moonY, '.-.'); grid.text(moonX - 1, moonY + 1, '( ) )'); grid.text(moonX, moonY + 2, "'-'")
      if (shooting) {
        grid.put(shooting.x, shooting.y, '*')
        for (let t = 1; t <= 5; t++) grid.put(shooting.x - shooting.vx * t * 0.8, shooting.y - shooting.vy * t * 0.8, t < 3 ? '=' : '-')
      }
      return grid.toString()
    },
  }
  return scene
}

// ---------- bonsai ----------

const GROW_EVERY_FRAMES = 3
const BONSAI_HOLD_FRAMES = SCENE_FPS * 40

function bonsai(cols: number, rows: number, rng: Rng): Scene {
  const grid = new Grid(cols, rows)
  const baseX = Math.floor(cols / 2)
  const baseY = rows - 3
  interface Tip { x: number; y: number; dx: number; dy: number; life: number }
  let tips: Tip[] = []
  let drawn: [number, number, string][] = []
  let frame = 0
  let held = 0
  const leaves: { x: number; y: number }[] = []
  const falling: { x: number; y: number }[] = []
  const reset = () => {
    drawn = []; leaves.length = 0; falling.length = 0; held = 0
    tips = [{ x: baseX, y: baseY - 1, dx: 0, dy: -1, life: Math.min(10, Math.floor(rows * 0.45)) }]
  }
  reset()
  const glyph = (dx: number, dy: number) => (dx === 0 ? '|' : dx * dy < 0 ? '/' : '\\')
  const scene: Scene = {
    id: 'bonsai', cols, rows, flash: false,
    step() {
      frame++
      if (tips.length > 0 && frame % GROW_EVERY_FRAMES === 0) {
        const next: Tip[] = []
        for (const tip of tips) {
          if (drawn.length > 260) { leaves.push({ x: tip.x, y: tip.y }); continue }
          drawn.push([tip.x, tip.y, glyph(tip.dx, tip.dy)])
          const x = tip.x + tip.dx, y = tip.y + tip.dy
          if (tip.life <= 0 || y < 2 || x < 3 || x > cols - 4) { leaves.push({ x: tip.x, y: tip.y }); continue }
          next.push({ x, y, dx: tip.dx, dy: tip.dy, life: tip.life - 1 })
          if (tip.life > 2 && tip.life % 3 === 0 && rng() < 0.75) {
            const side = pick(rng, [-1, 1])
            next.push({ x, y, dx: side, dy: rng() < 0.5 ? -1 : 0, life: Math.max(1, tip.life - 3) })
          }
        }
        tips = next
      } else if (tips.length === 0) {
        held++
        if (held % 20 === 0 && leaves.length > 0 && falling.length < 6) { const leaf = pick(rng, leaves); falling.push({ x: leaf.x, y: leaf.y }) }
        for (const leaf of falling) { leaf.y += 0.3; leaf.x += (rng() - 0.5) * 0.6 }
        for (let i = falling.length - 1; i >= 0; i--) if (falling[i].y >= baseY + 1) falling.splice(i, 1)
        if (held > BONSAI_HOLD_FRAMES) reset()
      }
    },
    render() {
      grid.clear()
      for (let x = -6; x <= 6; x++) grid.put(baseX + x, baseY + 2, x === -6 || x === 6 ? '\\' : '_')
      grid.text(baseX - 5, baseY + 1, '\\_________/')
      grid.text(baseX - 1, baseY, '|||')
      for (const [x, y, ch] of drawn) grid.put(x, y, ch)
      for (const leaf of leaves) { grid.put(leaf.x, leaf.y, '&'); grid.put(leaf.x - 1, leaf.y, '~'); grid.put(leaf.x + 1, leaf.y, '~') }
      for (const leaf of falling) grid.put(leaf.x, leaf.y, '&')
      return grid.toString()
    },
  }
  return scene
}

const BUILDERS: Record<SceneId, (cols: number, rows: number, rng: Rng) => Scene> = { aquarium, rain, stars, bonsai }

export function createScene(id: SceneId, cols: number, rows: number, seed: number): Scene {
  const [c, r] = clampSize(cols, rows)
  return BUILDERS[id](c, r, seededRng(seed))
}

/** The scene for this appearance: the chosen one, or the next in rotation. */
export function chooseScene(choice: SceneId | 'rotate', appearance: number): SceneId {
  return choice === 'rotate' ? SCENE_IDS[((appearance % SCENE_IDS.length) + SCENE_IDS.length) % SCENE_IDS.length] : choice
}

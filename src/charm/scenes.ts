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
  /** After `render()`: the same shape, one tone letter per cell (see TONES); a space is the base colour. */
  tones(): string
}

/** Tone letters: w warm, c cool, g green, m accent, d dim. Anything else (a space) is the base colour. */
export const TONES = 'wcgmd'

class Grid {
  readonly cells: string[][]
  readonly toneCells: string[][]
  constructor(readonly cols: number, readonly rows: number) {
    this.cells = Array.from({ length: rows }, () => Array<string>(cols).fill(' '))
    this.toneCells = Array.from({ length: rows }, () => Array<string>(cols).fill(' '))
  }
  clear() { for (const row of this.cells) row.fill(' '); for (const row of this.toneCells) row.fill(' ') }
  put(x: number, y: number, ch: string, tone = ' ') {
    const column = Math.round(x), row = Math.round(y)
    if (column >= 0 && column < this.cols && row >= 0 && row < this.rows) { this.cells[row][column] = ch; this.toneCells[row][column] = tone }
  }
  text(x: number, y: number, text: string, tone = ' ') { for (let i = 0; i < text.length; i++) this.put(x + i, y, text[i], tone) }
  toString() { return this.cells.map(row => row.join('')).join('\n') }
  toneString() { return this.toneCells.map(row => row.join('')).join('\n') }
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
  // A jellyfish drifting up and down, and a crab sidling along the sand.
  const jelly = { x: between(rng, cols * 0.2, cols * 0.8), y: between(rng, 3, floor - 5), phase: rng() * 6 }
  const crab = { x: between(rng, 2, cols - 8), dir: pick(rng, [-1, 1]), pause: 0 }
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
      jelly.y += Math.sin(frame / 14 + jelly.phase) * 0.18
      jelly.x += Math.sin(frame / 31 + jelly.phase) * 0.12
      if (crab.pause > 0) crab.pause--
      else {
        crab.x += crab.dir * 0.35
        if (crab.x < 1 || crab.x > cols - 8) crab.dir = crab.dir === 1 ? -1 : 1
        if (rng() < 0.015) crab.pause = 30 + Math.floor(rng() * 40)
      }
      for (const b of bubbles) { b.y -= b.speed; b.x += (rng() - 0.5) * 0.3 }
      for (let i = bubbles.length - 1; i >= 0; i--) if (bubbles[i].y < 0) bubbles.splice(i, 1)
      if (bubbles.length > 40) bubbles.splice(0, bubbles.length - 40)
    },
    render() {
      grid.clear()
      for (let x = 0; x < cols; x++) { grid.put(x, rows - 1, x % 3 === 0 ? '.' : ',', 'd'); grid.put(x, rows - 2, x % 5 === 0 ? ':' : ' ', 'd') }
      for (const w of weed) for (let h = 0; h < w.height; h++) grid.put(w.x + Math.sin(frame / 8 + w.phase + h) * 0.9, floor - h, h % 2 ? '(' : ')', 'g')
      const bell = Math.floor(frame / 10) % 2 === 0
      grid.text(jelly.x, jelly.y, bell ? '.-"-.' : '.-=-.', 'm')
      grid.text(jelly.x, jelly.y + 1, bell ? '/|/|\\' : ' |/| ', 'm')
      grid.text(crab.x, floor, Math.floor(frame / 6) % 2 === 0 ? '(\\_/)' : '(/_\\)', 'w')
      for (const f of fish) grid.text(f.x, f.y, (f.speed > 0 ? FISH_RIGHT : FISH_LEFT)[f.kind], f.kind % 2 ? 'c' : 'w')
      for (const b of bubbles) grid.put(b.x, b.y, b.y > rows * 0.5 ? '.' : b.y > rows * 0.25 ? 'o' : 'O', 'c')
      return grid.toString()
    },
    tones() { return grid.toneString() },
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
  let gust = 0
  let frame = 0
  const scene: Scene = {
    id: 'rain', cols, rows, flash: false,
    step() {
      const spawn = Math.max(1, Math.floor(cols / 14))
      for (let i = 0; i < spawn; i++) drops.push({ x: between(rng, 0, cols + rows / 3), y: 0, speed: between(rng, 1, 2.2) })
      frame++
      gust = Math.max(0, Math.sin(frame / 90) * 1.6)
      for (const drop of drops) { drop.y += drop.speed; drop.x -= drop.speed * (0.35 + gust * 0.5) }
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
      for (let x = 0; x < cols; x++) grid.put(x, ground, '_', 'd')
      for (const drop of drops) grid.put(drop.x, drop.y, gust > 0.8 ? '/' : drop.speed > 1.7 ? '|' : '\'', 'c')
      for (const s of splashes) { grid.put(s.x - 1, ground - 1, s.life > 1 ? '.' : ' ', 'c'); grid.put(s.x + 1, ground - 1, s.life > 1 ? '.' : ' ', 'c'); grid.put(s.x, ground - 1, '_', 'c') }
      if (bolt) for (const [x, y, ch] of bolt.points) grid.put(x, y, ch, 'w')
      return grid.toString()
    },
    tones() { return grid.toneString() },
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
      for (const s of field) if ((frame + s.phase) % s.period < s.period - 5) grid.put(s.x, s.y, s.ch, s.ch === '*' ? 'w' : s.ch === '+' ? 'c' : ' ')
      grid.text(moonX, moonY, '.-.', 'w'); grid.text(moonX - 1, moonY + 1, '( ) )', 'w'); grid.text(moonX, moonY + 2, "'-'", 'w')
      // A thin cloud drifting past the moon.
      const cloudX = ((frame / 6) % (cols + 20)) - 10
      grid.text(cloudX, moonY + 1, '_.--~~--._', 'd')
      if (shooting) {
        grid.put(shooting.x, shooting.y, '*', 'w')
        for (let t = 1; t <= 5; t++) grid.put(shooting.x - shooting.vx * t * 0.8, shooting.y - shooting.vy * t * 0.8, t < 3 ? '=' : '-', 'c')
      }
      return grid.toString()
    },
    tones() { return grid.toneString() },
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
  // Each regrowth is a new season: green, green, amber, then bare with snow.
  let season = 0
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
        if (held > BONSAI_HOLD_FRAMES) { season = (season + 1) % 4; reset() }
      }
    },
    render() {
      grid.clear()
      for (let x = -6; x <= 6; x++) grid.put(baseX + x, baseY + 2, x === -6 || x === 6 ? '\\' : '_', 'w')
      grid.text(baseX - 5, baseY + 1, '\\_________/', 'w')
      grid.text(baseX - 1, baseY, '|||', 'w')
      for (const [x, y, ch] of drawn) grid.put(x, y, ch)
      const leafTone = season === 2 ? 'w' : season === 3 ? 'c' : 'g'
      const leafGlyph = season === 3 ? '*' : '&'
      if (season === 3) { for (const leaf of leaves) grid.put(leaf.x, leaf.y - 1, '.', 'c') }
      else for (const leaf of leaves) { grid.put(leaf.x, leaf.y, leafGlyph, leafTone); grid.put(leaf.x - 1, leaf.y, '~', leafTone); grid.put(leaf.x + 1, leaf.y, '~', leafTone) }
      for (const leaf of falling) grid.put(leaf.x, leaf.y, leafGlyph, leafTone)
      return grid.toString()
    },
    tones() { return grid.toneString() },
  }
  return scene
}

// ---------- warp ----------

function warp(cols: number, rows: number, rng: Rng): Scene {
  const grid = new Grid(cols, rows)
  const cx = (cols - 1) / 2, cy = (rows - 1) / 2
  interface Star { a: number; r: number; v: number }
  const fresh = (): Star => ({ a: rng() * Math.PI * 2, r: between(rng, 0.3, 2), v: between(rng, 0.04, 0.16) })
  const field: Star[] = Array.from({ length: Math.min(140, Math.max(30, Math.floor((cols * rows) / 14))) }, () => ({ ...fresh(), r: between(rng, 0.3, rows * 0.5) }))
  let surge = 0
  const scene: Scene = {
    id: 'warp', cols, rows, flash: false,
    step() {
      if (surge > 0) surge--
      else if (rng() < 0.004) surge = 36
      const boost = surge > 0 ? 3 : 1
      for (const star of field) {
        star.r += star.v * boost * (1 + star.r * 0.16)
        const x = cx + Math.cos(star.a) * star.r * 2.1, y = cy + Math.sin(star.a) * star.r
        if (x < -2 || x > cols + 1 || y < -1 || y > rows) Object.assign(star, fresh())
      }
    },
    render() {
      grid.clear()
      for (const star of field) {
        const cos = Math.cos(star.a), sin = Math.sin(star.a)
        const x = cx + cos * star.r * 2.1, y = cy + sin * star.r
        const glyph = star.r < 3 ? '.' : star.r < 7 ? '+' : '*'
        const tone = star.r < 3 ? 'd' : star.r < 9 ? 'c' : ' '
        if (star.r > rows * 0.3) {
          const streak = Math.abs(cos * 0.45) > Math.abs(sin) ? '-' : Math.abs(sin) > Math.abs(cos * 0.45) * 2.4 ? '|' : cos * sin > 0 ? '\\' : '/'
          const tail = Math.min(3, Math.floor(star.r / 5)) * (surge > 0 ? 2 : 1)
          for (let t = 1; t <= tail; t++) grid.put(x - cos * t * 2.1 * 0.7, y - sin * t * 0.7, streak, 'c')
        }
        grid.put(x, y, glyph, tone)
      }
      return grid.toString()
    },
    tones() { return grid.toneString() },
  }
  return scene
}

// ---------- falling-bead rain ----------

function beadRain(cols: number, rows: number, rng: Rng): Scene {
  const grid = new Grid(cols, rows)
  const count = Math.floor(cols / 2)
  interface Stream { x: number; y: number; speed: number; length: number }
  const spawn = (x: number, early: boolean): Stream => ({ x, y: early ? -between(rng, 0, rows * 1.2) : -between(rng, 0, rows * 0.6), speed: between(rng, 0.2, 0.8), length: Math.floor(between(rng, 4, Math.max(5, rows * 0.7))) })
  const streams = Array.from({ length: count }, (_, i) => spawn(i * 2 + 1, true))
  const pool = new Array<number>(cols).fill(0)
  const scene: Scene = {
    id: 'beadrain', cols, rows, flash: false,
    step() {
      for (let i = 0; i < pool.length; i++) if (pool[i] > 0) pool[i]--
      for (let i = 0; i < streams.length; i++) {
        const stream = streams[i]
        const before = Math.floor(stream.y)
        stream.y += stream.speed
        if (Math.floor(stream.y) >= rows - 1 && before < rows - 1) pool[stream.x] = 8
        if (stream.y - stream.length > rows) streams[i] = spawn(stream.x, false)
      }
    },
    render() {
      grid.clear()
      for (const stream of streams) {
        for (let k = 0; k < stream.length; k++) {
          const y = Math.floor(stream.y) - k
          if (y < 0 || y >= rows - 1) continue
          const glyph = k === 0 ? 'O' : k < 3 ? 'o' : k < stream.length * 0.65 ? ':' : '.'
          grid.put(stream.x, y, glyph, k === 0 ? 'w' : k < 3 ? 'g' : 'd')
        }
      }
      for (let x = 0; x < cols; x++) if (pool[x] > 0) grid.put(x, rows - 1, pool[x] > 5 ? '*' : pool[x] > 2 ? 'o' : '.', pool[x] > 5 ? 'w' : 'g')
      return grid.toString()
    },
    tones() { return grid.toneString() },
  }
  return scene
}

// ---------- life ----------

function life(cols: number, rows: number, rng: Rng): Scene {
  const grid = new Grid(cols, rows)
  let age = new Uint8Array(cols * rows)
  let next = new Uint8Array(cols * rows)
  const ghost = new Uint8Array(cols * rows)
  let generation = 0
  let frame = 0
  const history: number[] = []
  const seed = () => {
    age.fill(0); ghost.fill(0); history.length = 0; generation = 0
    for (let i = 0; i < age.length; i++) if (rng() < 0.27) age[i] = 1
    // A glider or two, so a quiet board gets moving again.
    for (let g = 0; g < 2; g++) {
      const gx = Math.floor(between(rng, 2, cols - 4)), gy = Math.floor(between(rng, 2, rows - 4))
      for (const [dx, dy] of [[1, 0], [2, 1], [0, 2], [1, 2], [2, 2]]) age[(gy + dy) * cols + gx + dx] = 1
    }
  }
  seed()
  const scene: Scene = {
    id: 'life', cols, rows, flash: false,
    step() {
      frame++
      if (frame % 2 !== 0) return
      let population = 0
      for (let y = 0; y < rows; y++) {
        const up = ((y + rows - 1) % rows) * cols, mid = y * cols, down = ((y + 1) % rows) * cols
        for (let x = 0; x < cols; x++) {
          const l = (x + cols - 1) % cols, r = (x + 1) % cols
          const n = (age[up + l] ? 1 : 0) + (age[up + x] ? 1 : 0) + (age[up + r] ? 1 : 0) + (age[mid + l] ? 1 : 0) + (age[mid + r] ? 1 : 0) + (age[down + l] ? 1 : 0) + (age[down + x] ? 1 : 0) + (age[down + r] ? 1 : 0)
          const i = mid + x
          const alive = age[i] > 0
          if (alive && (n === 2 || n === 3)) { next[i] = Math.min(200, age[i] + 1); population++ }
          else if (!alive && n === 3) { next[i] = 1; population++ }
          else { next[i] = 0; ghost[i] = alive ? 5 : Math.max(0, ghost[i] - 1) }
        }
      }
      ;[age, next] = [next, age]
      generation++
      history.push(population)
      if (history.length > 40) history.shift()
      const flat = history.length === 40 && Math.max(...history) - Math.min(...history) <= 3
      if (population === 0 || flat || generation > 700) seed()
    },
    render() {
      grid.clear()
      for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
        const i = y * cols + x
        const a = age[i]
        if (a === 1) grid.put(x, y, 'O', 'w')
        else if (a > 1) grid.put(x, y, a < 6 ? 'o' : '#', a < 6 ? 'g' : ' ')
        else if (ghost[i] > 2) grid.put(x, y, ':', 'd')
        else if (ghost[i] > 0) grid.put(x, y, '.', 'd')
      }
      return grid.toString()
    },
    tones() { return grid.toneString() },
  }
  return scene
}

// ---------- night city ----------

function city(cols: number, rows: number, rng: Rng): Scene {
  const grid = new Grid(cols, rows)
  const ground = rows - 1
  interface Building { x: number; w: number; top: number; lit: boolean[]; antenna: boolean }
  const buildings: Building[] = []
  for (let x = 0; x < cols;) {
    const w = Math.floor(between(rng, 5, 11))
    const top = Math.floor(rows - 2 - between(rng, rows * 0.22, rows * 0.58))
    const windowsAcross = Math.max(1, Math.floor((w - 2) / 2)), windowsDown = Math.max(1, Math.floor((ground - top - 2) / 2))
    buildings.push({ x, w, top, lit: Array.from({ length: windowsAcross * windowsDown }, () => rng() < 0.45), antenna: rng() < 0.3 })
    x += w
  }
  const moonX = Math.floor(cols * between(rng, 0.15, 0.85)), moonY = 1
  const sky = Array.from({ length: Math.floor(cols / 7) }, () => ({ x: Math.floor(rng() * cols), y: Math.floor(rng() * rows * 0.45), phase: Math.floor(rng() * 30) }))
  let plane: { x: number; y: number; dir: 1 | -1 } | null = null
  let frame = 0
  const scene: Scene = {
    id: 'city', cols, rows, flash: false,
    step() {
      frame++
      for (const building of buildings) if (rng() < 0.04) { const i = Math.floor(rng() * building.lit.length); building.lit[i] = !building.lit[i] }
      if (plane) { plane.x += plane.dir * 0.6; if (plane.x < -6 || plane.x > cols + 6) plane = null }
      else if (rng() < 0.006) { const dir = pick(rng, [1, -1] as const); plane = { x: dir === 1 ? -4 : cols + 4, y: Math.floor(between(rng, 1, Math.max(2, rows * 0.25))), dir } }
    },
    render() {
      grid.clear()
      for (const star of sky) if ((frame + star.phase) % 30 < 24) grid.put(star.x, star.y, '.', 'd')
      grid.text(moonX, moonY, '.--.', 'w'); grid.text(moonX - 1, moonY + 1, '( o  )', 'w'); grid.text(moonX, moonY + 2, "'--'", 'w')
      if (plane) { grid.text(plane.x, plane.y, plane.dir === 1 ? '-=>' : '<=-', 'd'); if (Math.floor(frame / 5) % 2 === 0) grid.put(plane.x + 1, plane.y - 1, '*', 'm') }
      for (const b of buildings) {
        grid.text(b.x, b.top, '_'.repeat(b.w), 'd')
        for (let y = b.top + 1; y <= ground; y++) { grid.put(b.x, y, '|', 'd'); grid.put(b.x + b.w - 1, y, '|', 'd') }
        const across = Math.max(1, Math.floor((b.w - 2) / 2))
        b.lit.forEach((on, i) => { const wx = b.x + 1 + (i % across) * 2, wy = b.top + 2 + Math.floor(i / across) * 2; if (wy < ground) grid.put(wx, wy, on ? '#' : '.', on ? 'w' : 'd') })
        if (b.antenna) { grid.put(b.x + Math.floor(b.w / 2), b.top - 1, '|', 'd'); grid.put(b.x + Math.floor(b.w / 2), b.top - 2, Math.floor(frame / 8) % 2 === 0 ? '*' : ' ', 'm') }
      }
      for (let x = 0; x < cols; x++) grid.put(x, ground, '=', 'd')
      return grid.toString()
    },
    tones() { return grid.toneString() },
  }
  return scene
}

// ---------- lighthouse and sea ----------

function lighthouse(cols: number, rows: number, rng: Rng): Scene {
  const grid = new Grid(cols, rows)
  const horizon = Math.floor(rows * 0.5)
  const towerX = Math.floor(cols * between(rng, 0.72, 0.88)), towerBase = horizon + 2
  const lampY = towerBase - 7
  const phase = rng() * Math.PI * 2
  const sky = Array.from({ length: Math.floor(cols / 6) }, () => ({ x: Math.floor(rng() * cols), y: Math.floor(rng() * Math.max(1, horizon - 2)), phase: Math.floor(rng() * 30) }))
  let boat: { x: number; dir: 1 | -1 } | null = null
  let frame = 0
  const scene: Scene = {
    id: 'lighthouse', cols, rows, flash: false,
    step() {
      frame++
      if (boat) { boat.x += boat.dir * 0.12; if (boat.x < -8 || boat.x > cols + 8) boat = null }
      else if (rng() < 0.004) { const dir = pick(rng, [1, -1] as const); boat = { x: dir === 1 ? -6 : cols + 6, dir } }
    },
    render() {
      grid.clear()
      for (const star of sky) if ((frame + star.phase) % 30 < 24) grid.put(star.x, star.y, '.', 'd')
      // The beam: sweeps toward the sea on the left, then swings away behind the tower.
      const turn = frame * 0.06 + phase
      const facing = Math.cos(turn)
      if (facing > 0.15) {
        const tilt = Math.sin(turn * 0.5) * 0.12
        for (let t = 2; t < cols; t++) {
          const y = lampY + 1 + t * (0.16 + tilt)
          if (y >= rows) break
          const glyph = t < cols * 0.18 ? '=' : t < cols * 0.4 ? '-' : '.'
          grid.put(towerX - t, y, glyph, 'w'); grid.put(towerX - t, y - 1, t < cols * 0.3 ? '-' : '.', 'w')
        }
      }
      for (let y = horizon; y < rows; y++) for (let x = 0; x < cols; x++) {
        const wave = Math.sin(x * 0.33 + frame * 0.18 + y * 1.4) + Math.sin(x * 0.11 - frame * 0.07 + y)
        if (wave > 1.15) grid.put(x, y, y === horizon ? '_' : '~', 'c')
        else if (wave > 0.55 && (x + y) % 2 === 0) grid.put(x, y, '-', 'c')
        else if (wave < -1.5) grid.put(x, y, '.', 'd')
      }
      if (boat) { const sail = boat.dir === 1 ? '|\\' : '/|'; grid.text(boat.x, horizon - 2, ' ' + sail, 'w'); grid.text(boat.x, horizon - 1, ' |__', ' '); grid.text(boat.x - 1, horizon, '\\___/', ' ') }
      grid.text(towerX - 3, towerBase, '/=====\\', 'd')
      for (let h = 0; h < 5; h++) grid.text(towerX - 1 + (h < 3 ? 0 : 0), towerBase - 1 - h, h % 2 ? '|#|' : '|=|', ' ')
      grid.text(towerX - 2, lampY, '[' + (facing > 0.15 ? '@' : 'o') + ']'.padStart(2, ' '), 'w')
      grid.text(towerX - 1, lampY - 1, '/_\\', ' ')
      return grid.toString()
    },
    tones() { return grid.toneString() },
  }
  return scene
}

// ---------- fireflies ----------

function fireflies(cols: number, rows: number, rng: Rng): Scene {
  const grid = new Grid(cols, rows)
  const ground = rows - 5
  interface Fly { x: number; y: number; vx: number; vy: number; phase: number; rate: number }
  const flies: Fly[] = Array.from({ length: Math.min(44, Math.max(8, Math.floor(cols / 3))) }, () => ({
    x: between(rng, 0, cols), y: between(rng, 2, rows - 5), vx: 0, vy: 0, phase: rng() * 6.28, rate: between(rng, 0.08, 0.2),
  }))
  const tufts = Array.from({ length: cols }, () => pick(rng, ['"', "'", ',', '|', '`']))
  const hills = Array.from({ length: cols }, (_, x) => Math.round(ground - 2 + Math.sin(x * 0.09 + rng() * 0.02) * 1.6 + Math.sin(x * 0.04) * 1.2))
  let frame = 0
  const scene: Scene = {
    id: 'fireflies', cols, rows, flash: false,
    step() {
      frame++
      for (const fly of flies) {
        fly.vx = fly.vx * 0.9 + (rng() - 0.5) * 0.16
        fly.vy = fly.vy * 0.9 + (rng() - 0.5) * 0.08
        fly.x += fly.vx; fly.y += fly.vy
        if (fly.x < 0) fly.x += cols
        if (fly.x > cols) fly.x -= cols
        fly.y = Math.min(rows - 3, Math.max(1, fly.y))
      }
    },
    render() {
      grid.clear()
      for (let x = 0; x < cols; x++) grid.put(x, hills[x], '.', 'd')
      for (let y = ground; y < rows; y++) for (let x = 0; x < cols; x++) {
        const sway = Math.sin(frame / 14 + x * 0.35 + y) > 0.55
        grid.put(x, y, sway ? '/' : tufts[(x + y * 7) % cols], y === ground ? 'g' : 'd')
      }
      for (const fly of flies) {
        const glow = Math.sin(frame * fly.rate + fly.phase)
        if (glow > 0.7) grid.put(fly.x, fly.y, '*', 'w')
        else if (glow > 0.2) grid.put(fly.x, fly.y, '.', 'g')
      }
      return grid.toString()
    },
    tones() { return grid.toneString() },
  }
  return scene
}

// ---------- orbits ----------

function orbits(cols: number, rows: number, rng: Rng): Scene {
  const grid = new Grid(cols, rows)
  const cx = (cols - 1) / 2, cy = (rows - 1) / 2
  const maxRadius = Math.max(2.5, Math.min(rows / 2 - 1, cols / 4.4))
  const GLYPHS = ['o', 'O', '@', '0', 'o']
  const planets = Array.from({ length: 5 }, (_, i) => {
    const radius = 2.2 + ((maxRadius - 2.2) * i) / 4
    return { radius, angle: rng() * Math.PI * 2, speed: (0.09 / Math.pow(radius, 1.4)) * between(rng, 0.8, 1.2), glyph: GLYPHS[i], tone: i % 2 ? 'g' : 'c', ringed: i === 3, moon: i === 2 ? rng() * 6 : -1 }
  })
  const ringDots: [number, number][] = []
  for (const planet of planets) for (let k = 0; k < 72; k++) { const a = (k / 72) * Math.PI * 2; ringDots.push([cx + Math.cos(a) * planet.radius * 2.1, cy + Math.sin(a) * planet.radius]) }
  let frame = 0
  const scene: Scene = {
    id: 'orbits', cols, rows, flash: false,
    step() { frame++; for (const planet of planets) planet.angle += planet.speed; for (const planet of planets) if (planet.moon >= 0) planet.moon += 0.35 },
    render() {
      grid.clear()
      for (const [x, y] of ringDots) grid.put(x, y, '.', 'd')
      const pulse = Math.floor(frame / 9) % 2 === 0
      grid.put(cx, cy, '@', 'w'); grid.put(cx - 1, cy, pulse ? '(' : ' ', 'w'); grid.put(cx + 1, cy, pulse ? ')' : ' ', 'w')
      for (const planet of planets) {
        const x = cx + Math.cos(planet.angle) * planet.radius * 2.1, y = cy + Math.sin(planet.angle) * planet.radius
        if (planet.ringed) { grid.put(x - 2, y, '-', 'm'); grid.put(x + 2, y, '-', 'm') }
        grid.put(x, y, planet.glyph, planet.tone)
        if (planet.moon >= 0) grid.put(x + Math.cos(planet.moon) * 3.2, y + Math.sin(planet.moon) * 1.4, '.', 'w')
      }
      return grid.toString()
    },
    tones() { return grid.toneString() },
  }
  return scene
}

const BUILDERS: Record<SceneId, (cols: number, rows: number, rng: Rng) => Scene> = { aquarium, rain, stars, bonsai, warp, beadrain: beadRain, life, city, lighthouse, fireflies, orbits }

export function createScene(id: SceneId, cols: number, rows: number, seed: number): Scene {
  const [c, r] = clampSize(cols, rows)
  return BUILDERS[id](c, r, seededRng(seed))
}

/** The scene for this appearance: the chosen one, or the next in rotation. */
export function chooseScene(choice: SceneId | 'rotate', appearance: number): SceneId {
  return choice === 'rotate' ? SCENE_IDS[((appearance % SCENE_IDS.length) + SCENE_IDS.length) % SCENE_IDS.length] : choice
}

/**
 * One frame as HTML: the text, with runs of toned cells wrapped in a span
 * (`bs-idle__t-<tone>`). Text is escaped; untoned runs carry no markup, so a
 * frame has only a handful of elements.
 */
export function frameHtml(text: string, tones: string): string {
  const escape = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  let out = ''
  let run = ''
  let runTone = ' '
  const flush = () => {
    if (run === '') return
    out += runTone === ' ' || !TONES.includes(runTone) ? escape(run) : `<span class="bs-idle__t-${runTone}">${escape(run)}</span>`
    run = ''
  }
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    // A blank cell takes the tone of its run so spaces never split a span.
    const tone = ch === '\n' ? runTone : ch === ' ' ? runTone : tones[i] ?? ' '
    if (tone !== runTone) { flush(); runTone = tone }
    run += ch
  }
  flush()
  return out
}

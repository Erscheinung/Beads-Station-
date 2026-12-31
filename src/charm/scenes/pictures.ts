import type { Scene } from '../scenes'
import { pick, type Rng } from '../rng'
import { Grid } from './grid'

// Freeze the background once. Moving parts always paint onto the same scratch grid.
function picture(id: Scene['id'], base: Grid, paint: (grid: Grid, frame: number) => void): Scene {
  const { cols, rows } = base
  const grid = new Grid(cols, rows)
  let frame = 0
  return {
    id, cols, rows, flash: false,
    step() { frame++ },
    render() {
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
          grid.cells[y][x] = base.cells[y][x]
          grid.toneCells[y][x] = base.toneCells[y][x]
        }
      }
      paint(grid, frame)
      return grid.toString()
    },
    tones() { return grid.toneString() },
  }
}

function sky(base: Grid, height: number, rng: Rng) {
  for (let i = 0; i < base.cols * height / 48; i++) {
    base.put(rng() * (base.cols - 1), rng() * (height - 1), pick(rng, ['.', '.', '+', '*']), 'd')
  }
}

export function city(cols: number, rows: number, rng: Rng) {
  const base = new Grid(cols, rows)
  sky(base, rows / 2, rng)
  base.text(cols * 0.68, 1, ' ( ) ', 'w')
  const lights: { x: number; y: number; phase: number; period: number }[] = []
  for (let depth = 0; depth < 3; depth++) {
    for (let x = -2; x < cols;) {
      const width = 4 + depth * 2 + Math.floor(rng() * (4 + depth))
      const valley = Math.sin(Math.PI * x / cols)
      const top = Math.floor(rows * (0.22 + depth * 0.17 + valley * 0.18 + rng() * 0.22))
      if (depth && rng() < 0.5) base.put(x + 2, top - 1, '|', 'c')
      for (let y = top; y < rows; y++) {
        for (let dx = 0; dx < width; dx++) {
          const edge = dx === 0 || dx === width - 1
          const window = depth > 0 && !edge && dx % 2 === 0 && (y - top) % 2 === 1
          const glyph = y === top ? edge ? '+' : '-' : edge ? '|' : window ? ':' : depth ? ' ' : '.'
          base.put(x + dx, y, glyph, depth === 2 && !window ? 'c' : 'd')
        }
      }
      x += width + Math.floor(rng() * (depth * 3 + 2))
    }
  }
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    if (base.cells[y][x] === ':' && rng() < 0.55) {
      lights.push({ x, y, phase: Math.floor(rng() * 140), period: 70 + Math.floor(rng() * 80) })
    }
  }
  return picture('city', base, (grid, t) => {
    for (const light of lights) {
      if ((t + light.phase) % light.period < light.period * 0.62) grid.put(light.x, light.y, '#', 'w')
    }
    grid.text((cols * 0.21 + t / 7) % (cols + 6) - 3, rows * 0.18, t % 18 < 4 ? '-*>' : '->', 'm')
  })
}

export function crossing(cols: number, rows: number, rng: Rng) {
  const base = new Grid(cols, rows)
  const rail = rows - Math.max(2, Math.round(rows * 0.22))
  const pole = Math.floor(cols * 0.19)
  sky(base, rail - 3, rng)
  base.text(cols * 0.74, 0, ' ( )', 'w')
  for (let x = 0; x < cols; x++) {
    const ridge = rail - 4 - Math.round((rail - 5) * (0.26 + 0.18 * Math.sin(x / 5) + rng() * 0.08))
    base.put(x, ridge, '_', 'd')
    if (x % 4 === 0 && rng() < 0.54) base.text(x, rail - 3, '/|\\', 'g')
    base.put(x, rail, '=', 'c')
    base.put(x, rail + 1, x % 3 ? '-' : '|', 'd')
  }
  for (let y = rail + 2; y < rows; y++) {
    base.put(pole + 4 - (y - rail) * 2, y, '/', 'd')
    base.put(pole + 12 + (y - rail) * 2, y, '\\', 'd')
    base.put(pole + 8, y, '|', 'w')
  }
  const cars = Math.ceil(cols / 14) + 1
  return picture('crossing', base, (g, t) => {
    const nose = Math.floor((cols * 0.58 + t / 2) % (cols + cars * 14 + 40))
    for (let i = 0; i < cars; i++) {
      const x = nose - 14 * (i + 1)
      g.text(x, rail - 3, i ? ' .-----------.' : ' .---------.  ', 'c')
      g.text(x, rail - 2, i ? ' | [] [] [] | ' : ' | [] [] |  \\*', 'w')
      g.text(x, rail - 1, i ? '-o---------o-=' : '-o--------o-\\_', 'c')
    }
    for (let y = rail - 4; y < rows; y++) g.put(pole, y, '|', 'w')
    g.text(pole - 1, rail - 6, '\\ /', 'w')
    g.text(pole - 1, rail - 5, '/ \\', 'w')
    g.text(pole - 2, rail - 4, t % 16 < 8 ? '(O o)' : '(o O)', 'm')
    g.text(pole, rail, '+-//--//--//--//-', 'w')
  })
}

export function rooftop(cols: number, rows: number, rng: Rng) {
  const base = new Grid(cols, rows)
  const roof = Math.floor(rows * 0.76)
  const cat = Math.floor(cols * 0.27)
  sky(base, roof - 1, rng)
  for (let x = 0; x < cols; x += 6) {
    const y = roof - Math.floor(rng() * rows * 0.21)
    base.text(x, y, '.----.', 'd')
    for (let j = y + 1; j < roof; j++) base.text(x, j, '| :  |', 'd')
  }
  for (let x = 0; x < cols; x++) {
    base.put(x, roof, '=', 'c')
    for (let y = roof + 1; y < rows; y++) base.put(x, y, (x + y * 2) % 6 ? '_' : '/', 'd')
  }
  const trails = Array.from({ length: Math.max(5, Math.floor(cols / 15)) }, (_, i) => ({
    x: cols * (0.4 + rng() * 0.64), y: rng() * roof * 0.25, delay: i * 15,
  }))
  return picture('rooftop', base, (g, t) => {
    for (const star of trails) {
      const age = (t + star.delay + 10) % 73
      if (age > 30) continue
      const x = star.x - age * cols / 85, y = star.y + age * roof / 65
      for (let j = 1; j <= 5; j++) g.put(x + j, y - j / 2, j < 3 ? '/' : '.', 'c')
      g.put(x, y, '*', 'w')
    }
    g.text(cat, roof - 4, '/\\_/\\', 'w')
    g.text(cat, roof - 3, '(   )', 'w')
    g.text(cat - 1, roof - 2, ' /   \\ ', 'w')
    g.text(cat - 1, roof - 1, t % 76 < 38 ? '(_____)~-' : '(_____)~^', 'w')
  })
}

export function lighthouse(cols: number, rows: number, rng: Rng) {
  const base = new Grid(cols, rows)
  const sea = Math.floor(rows * 0.7)
  const lamp = Math.max(1, Math.floor(rows * 0.23))
  const tower = Math.floor(cols * 0.24)
  sky(base, sea, rng)
  base.text(cols * 0.75, lamp, '  v  v', 'd')
  const waves = Array.from({ length: rows - sea }, () => rng() * 23)
  return picture('lighthouse', base, (g, t) => {
    const angle = t / 35
    const extent = Math.cos(angle) * cols
    for (let i = 3; i < Math.abs(extent); i++) {
      const x = tower + Math.sign(extent) * i
      const y = lamp + Math.sin(angle) * i * 0.09
      g.put(x, y, '=', 'w')
      if (i > 10) {
        g.put(x, y + i / 12, '.', 'w')
        g.put(x, y - i / 12, '.', 'w')
      }
    }
    for (let y = sea; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const phase = Math.floor(x + waves[y - sea] + t / (5 + y % 4)) % 17
        if (phase < 4 || y === sea) g.put(x, y, phase < 4 ? '~' : '-', 'c')
        if (phase < 3 && Math.abs(x - tower - extent * 0.35) < 5) g.put(x, y, '=', 'w')
      }
    }
    g.text(tower - 2, lamp - 1, ' /A\\ ', 'm')
    g.text(tower - 2, lamp, '[ * ]', 'w')
    g.text(tower - 3, lamp + 1, "'-----'", 'c')
    for (let y = lamp + 2; y < sea; y++) {
      g.text(tower - 2, y, y % 4 === 0 ? '|///|' : '| o |', y % 4 === 0 ? 'm' : 'c')
    }
    g.text(tower - 7, sea, '__.-/___\\-._', 'd')
    g.text(tower - 9, sea + 1, '_/   /    \\  \\__', 'd')
  })
}

export function jellyfish(cols: number, rows: number, rng: Rng) {
  const base = new Grid(cols, rows)
  for (let x = 0; x < cols; x++) {
    base.put(x, rows - 1, rng() < 0.28 ? 'o' : '.', 'd')
    if (rng() < 0.14) {
      for (let j = 1; j < rows * 0.16; j++) base.put(x, rows - 1 - j, j % 2 ? ')' : '(', 'g')
    }
  }
  const count = Math.max(2, Math.floor(cols / 15))
  const colony = Array.from({ length: count }, (_, i) => ({
    x: (i + 0.5) * cols / count, y: (i % 2 ? 0.36 : 0.08) * (rows - 6),
    phase: rng() * 6, long: i % 2 === 0, tone: i % 2 ? 'c' : 'm',
  }))
  const bubbles = Array.from({ length: cols / 6 }, () => ({ x: rng() * cols, y: rng() * rows }))
  return picture('jellyfish', base, (g, t) => {
    for (const b of bubbles) g.put(b.x + Math.sin(t / 20 + b.y), rows - 1 - (b.y + t / 8) % rows, 'o', 'd')
    for (const bell of colony) {
      const pulse = Math.sin(t / 10 + bell.phase)
      const x = Math.round(bell.x + Math.sin(t / 42 + bell.phase) * 2)
      const y = Math.round(bell.y + (1 + Math.cos(t / 30 + bell.phase)) * rows * 0.08)
      const wide = pulse > 0 && bell.long
      g.text(x - 3, y, wide ? ' .---. ' : '  .-.  ', bell.tone)
      g.text(x - 4, y + 1, wide ? " / .o. \\ " : '  / o \\  ', bell.tone)
      g.text(x - 4, y + 2, wide ? "(_/~~~\\_)" : ' (~~~~~) ', bell.tone)
      for (let j = 0; j < 3; j++) {
        const length = (bell.long ? 0.36 : 0.19) * rows - (j === 1 ? 0 : 1)
        for (let k = 0; k < length; k++) {
          const sway = Math.sin(t / 9 - k * 0.72 + bell.phase)
          g.put(x - 2 + j * 2 + sway, y + 3 + k, sway > 0 ? ')' : '(', j === 1 ? bell.tone : 'd')
        }
      }
    }
  })
}

export function mycelium(cols: number, rows: number, rng: Rng) {
  const base = new Grid(cols, rows)
  const soil = Math.max(3, Math.floor(rows * 0.28))
  for (let x = 0; x < cols; x++) base.put(x, soil, rng() < 0.28 ? ',' : '_', 'd')
  const strands: { x: number; y: number; birth: number; ch: string }[] = []
  // Generate a finite branching network once. A travelling pulse reveals each fork.
  function branch(x: number, y: number, dir: number, birth: number, depth: number) {
    while (x >= 0 && x < cols && y < rows) {
      const down = rng() < 0.52
      strands.push({ x, y, birth, ch: down ? dir > 0 ? '\\' : '/' : '-' })
      x += dir
      if (down) y++
      birth += 3
      if (depth < 2 && down && rng() < 0.3) branch(x - dir, y, -dir, birth, depth + 1)
    }
  }
  for (let i = 0; i < 3; i++) {
    const x = Math.floor(cols * (0.2 + i * 0.3))
    base.text(x - 2, soil - 3, '.---.', 'm')
    base.text(x - 3, soil - 2, '(_o.o_)', 'm')
    base.text(x - 1, soil - 1, '| |', 'w')
    branch(x, soil + 1, -1, i * 34, 0)
    branch(x + 1, soil + 1, 1, i * 34, 0)
  }
  return picture('mycelium', base, (g, t) => {
    for (const s of strands) {
      const age = (t + 30 - s.birth + 1440) % 180
      if (age < 140) g.put(s.x, s.y, age < 6 ? '*' : age > 115 ? '.' : s.ch, age < 6 ? 'w' : age < 36 ? 'g' : age < 80 ? 'c' : 'd')
    }
  })
}

export function terminal(cols: number, rows: number, rng: Rng) {
  const base = new Grid(cols, rows)
  const width = Math.min(cols - 2, 44)
  const left = Math.floor((cols - width) / 2)
  const top = Math.max(0, Math.floor((rows - 12) / 2))
  const bottom = rows - top - 1
  const border = '+' + '-'.repeat(width - 2) + '+'
  base.text(left, top, border, 'c')
  base.text(left, bottom, border, 'c')
  for (let y = top + 1; y < bottom; y++) {
    base.put(left, y, '|', 'c')
    base.put(left + width - 1, y, '|', 'c')
  }
  base.text(left + 2, top, '[ BEAD OS ]', 'w')
  base.text(left + width - 9, top + 1, '/\\_/\\', 'm')
  base.text(left + width - 9, top + 2, '(o.o)', 'm')
  base.text(left + 2, top + 1, 'Purr BIOS', 'g')
  const lines = ['> boot yarn', 'beads online', pick(rng, ['tuning whiskers', 'warming paws', 'packing catnip']),
    'purr drive ready', '> sort beads', pick(rng, ['by roundness', 'by sparkle', 'by bounce']),
    'all beads happy', '> nap --soft', 'dreaming in dots']
  const visible = bottom - top - 4
  return picture('terminal', base, (g, t) => {
    const clock = Math.floor(t / 2) % (lines.length * 20 + 24)
    const line = Math.min(lines.length - 1, Math.floor(clock / 20))
    const first = Math.max(0, line - visible + 1)
    for (let i = first; i <= line; i++) {
      const n = Math.min(lines[i].length, clock - i * 20)
      const y = top + 3 + i - first
      for (let j = 0; j < n; j++) g.put(left + 2 + j, y, lines[i][j], lines[i][0] === '>' ? 'w' : 'g')
      if (i === line && t % 12 < 8) g.put(left + 2 + n, y, '_', 'g')
    }
    g.text(left + 2, bottom - 1, t % 30 < 15 ? '[*..]' : '[..*]', 'm')
  })
}

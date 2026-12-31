export type CatFrameName =
  | 'walk1' | 'walk2' | 'walk3' | 'walk4' | 'walk5' | 'walk6' | 'sit' | 'groom1' | 'groom2' | 'sleep' | 'sleepB' | 'stretch' | 'happy'
  | 'yawn1' | 'yawn2' | 'flick1' | 'flick2' | 'lookup1' | 'lookup2' | 'loaf1' | 'loaf2'
  | 'chase1' | 'chase2' | 'pounce1' | 'pounce2' | 'peek' | 'startle' | 'watch1' | 'watch2'
  | 'climb1' | 'climb2' | 'perch1' | 'perch2' | 'sad' | 'paw'
export const HEART: readonly string[] = ['.rr.rr.', 'rrrrrrr', 'rrrrrrr', '.rrrrr.', '..rrr..', '...r...']

export interface PixelPaths { fur: string; shade: string; muzzle: string; outline: string; eye: string; nose: string }

function cells(rows: readonly string[], letter: string): string {
  let path = ''
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) if (row[x] === letter) path += `M${x} ${y}h1v1h-1z`
  })
  return path
}

const cache = new Map<CatFrameName, PixelPaths>()

/** SVG path data per colour for one frame. */
export function framePaths(name: CatFrameName): PixelPaths {
  let paths = cache.get(name)
  if (!paths) {
    const rows = CAT_FRAMES[name]
    paths = { fur: cells(rows, 'f'), shade: cells(rows, 'd'), muzzle: cells(rows, 'm'), outline: cells(rows, 'o'), eye: cells(rows, 'e'), nose: cells(rows, 'n') }
    cache.set(name, paths)
  }
  return paths
}

export function heartPath(): string { return cells(HEART, 'r') }

/** Frames that are cycled for a resting mode, with how long each shows (ms). Cycled by CSS, so no timer is needed. */
export const REST_ANIMATIONS: Record<string, { frames: readonly CatFrameName[]; ms: number }> = {
  groom: { frames: ['groom1', 'groom2'], ms: 450 },
  sleep: { frames: ['sleep', 'sleepB'], ms: 1600 },
  yawn: { frames: ['sit', 'yawn1', 'yawn2', 'yawn2'], ms: 520 },
  flick: { frames: ['flick1', 'flick2', 'flick1', 'sit'], ms: 420 },
  lookup: { frames: ['lookup1', 'lookup1', 'lookup2', 'lookup1'], ms: 900 },
  loaf: { frames: ['loaf1', 'loaf1', 'loaf1', 'loaf2'], ms: 1500 },
  chase: { frames: ['chase1', 'chase2'], ms: 230 },
  pounce: { frames: ['pounce1', 'pounce1', 'pounce2', 'sit'], ms: 600 },
  watch: { frames: ['watch1', 'watch2'], ms: 600 },
  perch: { frames: ['perch1', 'perch2'], ms: 800 },
  nudge: { frames: ['sit', 'paw', 'sit', 'paw'], ms: 300 },
}

/** The frames to render for a mode: one, or several for CSS to cycle through. */
export function framesFor(mode: string, step: number, mood: 'alert' | 'heart' | null): { names: readonly CatFrameName[]; ms: number } {
  const rest = REST_ANIMATIONS[mode]
  if (rest) return { names: rest.frames, ms: rest.ms }
  return { names: [frameFor(mode, step, mood)], ms: 0 }
}

/** Which frame to show for a mode at an animation step (a counter, not a time). */
export function frameFor(mode: string, step: number, mood: 'alert' | 'heart' | null): CatFrameName {
  switch (mode) {
    case 'walk': case 'trot': return (['walk1', 'walk2', 'walk3', 'walk4', 'walk5', 'walk6'] as const)[step % 6]
    case 'groom': return step % 2 === 0 ? 'groom1' : 'groom2'
    case 'sleep': return step % 2 === 0 ? 'sleep' : 'sleepB'
    case 'stretch': return 'stretch'
    case 'purr': return 'happy'
    case 'alert': return mood === 'heart' ? 'happy' : 'sit'
    case 'drag': return 'walk2'
    case 'climb': case 'descend': return step % 2 === 0 ? 'climb1' : 'climb2'
    case 'peek': return 'peek'
    case 'leap': return 'stretch'
    case 'oops': return 'sad'
    case 'nudge': return 'paw'
    case 'startle': return 'startle'
    case 'watch': return 'watch1'
    case 'perch': return 'perch1'
    case 'loaf': return 'loaf1'
    case 'yawn': return 'yawn2'
    case 'flick': return 'flick1'
    case 'lookup': return 'lookup1'
    case 'chase': return 'chase1'
    case 'pounce': return 'pounce1'
    default: return 'sit'
  }
}

// Hand-drawn pieces face right. Paint the contour last so joints disappear.
export const SPRITE_WIDTH = 24
export const SPRITE_HEIGHT = 16

const heads = {
  open: ['..f......f', '..fm....mf', '..fmmffmmf', '..dffffffd', '.dfffffffff', '.ffmefffmef', 'fffeefffeef', 'dffmmmnmmmf', '.ddfmmmmmd', '...ddmmm'],
  flat: ['.fff....fff', '..mmffffmm', '.dfffffffff', '.fffefffeff', 'dffmmmnmmmf', '.ddfmmmmmd', '...ddmmm'],
}
const tails = [
  ['.fff', 'ff.df', 'mf..d', '.m..d', '...df', '..df', '..df', '..dff', '...dfff'],
  ['..fff', '.ff.df', '.m..df', '....df', '...df', '..df', '..df', '..dff', '...dfff'],
  ['.ffff', 'ff..df', 'm...df', '...df', '..df', '.df', '.df', '..dff', '...dfff'],
]
const seated = ['....fffmmm', '...ffffmmmf', '..fffdffmmf', '.fffdfdfmmd', 'fffdffdfmmd', 'dfddffdfmmd', 'ddmmmdmmdmm']
const back = ['...ffffff', '.ffffddfffff', 'fffffddfffffm', 'ffffffffffmmm', 'dfddfffffmmmd', 'dddfddmmmmdd']
const curled = ['.ffff', 'ff..ff', 'df...d', '.dd', '..ddffffffmmm']
const strides = [
  // Far hind, near hind, far fore, near fore. Only the passing feet lift.
  [9, 5, 14, 19], [9, 6, 15, 18], [6, 9, 19, 15],
  [6, 10, 19, 14], [7, 9, 18, 16], [10, 6, 14, 18],
]

function draw(name: CatFrameName): string[] {
  const grid = Array.from({ length: SPRITE_HEIGHT }, () => Array<string>(SPRITE_WIDTH).fill('.'))
  function stamp(x: number, y: number, rows: string[]) {
    rows.forEach((row, j) => {
      for (let i = 0; i < row.length; i++) {
        if (row[i] !== '.') grid[y + j][x + i] = row[i]
      }
    })
  }
  function head(x: number, y: number, face = 'open') {
    if (face === 'sad') { stamp(x, y, heads.flat); return }
    stamp(x, y, heads.open)
    if (face === 'closed' || face === 'smile' || face === 'yawn') {
      stamp(x + 2, y + 5, [face === 'smile' ? 'feffffef' : 'ffffffff', face === 'smile' ? 'efeffefe' : 'eeeffeee'])
    }
    if (face === 'up') stamp(x + 2, y + 4, ['fmeffmef', 'feeffeef', 'ffmmnmmf', 'fmmmmmmf'])
    if (face === 'wide') stamp(x + 2, y + 4, ['mmmffmmm', 'meeffmee', 'meeffmee'])
    if (face === 'yawn') stamp(x + 5, y + 7, ['ene', 'eee', 'mnn'])
  }
  if (name.startsWith('walk')) {
    const phase = Number(name[4]) - 1
    const feet = strides[phase]
    const bob = phase % 3 === 1 ? 1 : 0
    stamp(1, 2, tails[Math.floor((phase + 1) / 2) % 3])
    for (const i of [0, 2, 1, 3]) {
      const root = i < 2 ? 8 : 16
      const paw = feet[i]
      const forward = i === 1 || i === 2
      const lift = (phase === 1 && forward) || (phase === 4 && !forward) ? 1 : 0
      stamp(root, 12, [i % 2 ? 'ff' : 'dd'])
      stamp(Math.round((root + paw) / 2), 13 - lift, [i % 2 ? 'ff' : 'dd'])
      stamp(paw, 14 - lift, [i % 2 ? 'mmm' : 'ddd'])
    }
    stamp(6, 7, back)
    head(11, 2 + bob)
  } else if (name.startsWith('loaf') || name.startsWith('sleep')) {
    const sleep = name.startsWith('sleep')
    stamp(3, 8, ['....ffffff', '..ffffddffff', '.fffffddffffff', 'ffffffffffffff', 'dfffffffffffffm', 'ddffffmmmmmmmmm', '.ddddddmmmdmmm'])
    head(sleep ? 10 : 11, sleep ? 5 : 4, name === 'loaf1' ? 'open' : 'closed')
    stamp(1, name === 'sleepB' ? 9 : 10, curled)
    if (sleep) stamp(6, 13, ['ddfffffmmm', 'ddddddmmm'])
  } else if (name.startsWith('climb')) {
    const high = name === 'climb1'
    stamp(2, 5, tails[high ? 1 : 2])
    stamp(6, 6, ['....ffffff', '...fffffmmm', '..fffffmmmd', '.fffffmmmdd', 'ffffddmmdd', 'fffddddd', 'dffdfff', '.ddfmmm', '..dd'])
    head(8, 1, 'up')
    stamp(18, high ? 2 : 5, ['.mmm', '.fff', 'fff', 'ddf', 'dd'])
    stamp(13, high ? 12 : 11, ['fff', '.mmm'])
  } else if (name === 'stretch' || name.startsWith('pounce') || name.startsWith('chase')) {
    const low = name === 'stretch' || name === 'pounce1'
    stamp(1, low ? 1 : 3, tails[name.endsWith('2') ? 1 : 0])
    stamp(5, low ? 6 : 5, ['..ffff', '.ffffff', 'ffffddfff', 'ffffddffffff', 'dfdffffffffff', 'dfddfffffmmmm', 'ff..ddddmmmd'])
    stamp(low ? 4 : 2, 12, [low ? '.fff' : '..ffff', '.ff', 'mmm'])
    stamp(14, 12, ['fff', '.ffffdmm', '..dddmmmm'])
    head(11, low ? 5 : name === 'chase2' ? 3 : 2, name === 'stretch' ? 'closed' : 'wide')
  } else if (name === 'peek') {
    head(7, 5, 'wide')
    stamp(6, 13, ['ffm......mff', 'mmm......mmm'])
  } else {
    const flick = name.startsWith('flick')
    const up = name.startsWith('lookup') || name === 'watch1'
    const grooming = name.startsWith('groom')
    const x = grooming ? 8 : name.startsWith('watch') ? 11 : 10
    const y = name === 'sad' ? 5 : name === 'groom2' ? 3 : name === 'groom1' || name === 'yawn1' ? 2 : 1
    if (flick || name === 'startle') stamp(1, 3, tails[name === 'flick1' ? 1 : name === 'flick2' ? 2 : 0])
    else stamp(1, name === 'perch2' ? 9 : 10, curled)
    stamp(7, 8, seated)
    const face = name === 'happy' ? 'smile' : name === 'sad' ? 'sad' : name === 'startle' ? 'wide'
      : name === 'yawn2' ? 'yawn' : grooming || name === 'lookup2' || name === 'yawn1' ? 'closed' : up ? 'up' : 'open'
    head(x, y, face)
    if (grooming) stamp(13, 10, [name === 'groom2' ? '.nn' : '...', '.mmm', 'dff', 'df'])
    if (name === 'paw') stamp(17, 10, ['...mm', '..mmm', '.fff', 'ddd'])
    if (name === 'perch1' || name === 'perch2') stamp(13, 13, ['ffddff', 'mmddmm'])
  }
  return grid.map((row, y) => row.map((cell, x) => {
    if (cell !== '.') return cell
    const filled = (pixel?: string) => pixel && pixel !== '.'
    return filled(row[x - 1]) || filled(row[x + 1]) || filled(grid[y - 1]?.[x]) || filled(grid[y + 1]?.[x]) ? 'o' : '.'
  }).join(''))
}

export const CAT_FRAMES: Record<CatFrameName, readonly string[]> = {
  walk1: draw('walk1'),
  walk2: draw('walk2'),
  walk3: draw('walk3'),
  walk4: draw('walk4'),
  walk5: draw('walk5'),
  walk6: draw('walk6'),
  sit: draw('sit'),
  groom1: draw('groom1'),
  groom2: draw('groom2'),
  sleep: draw('sleep'),
  sleepB: draw('sleepB'),
  stretch: draw('stretch'),
  happy: draw('happy'),
  yawn1: draw('yawn1'),
  yawn2: draw('yawn2'),
  flick1: draw('flick1'),
  flick2: draw('flick2'),
  lookup1: draw('lookup1'),
  lookup2: draw('lookup2'),
  loaf1: draw('loaf1'),
  loaf2: draw('loaf2'),
  chase1: draw('chase1'),
  chase2: draw('chase2'),
  pounce1: draw('pounce1'),
  pounce2: draw('pounce2'),
  peek: draw('peek'),
  startle: draw('startle'),
  watch1: draw('watch1'),
  watch2: draw('watch2'),
  climb1: draw('climb1'),
  climb2: draw('climb2'),
  perch1: draw('perch1'),
  perch2: draw('perch2'),
  sad: draw('sad'),
  paw: draw('paw'),
}

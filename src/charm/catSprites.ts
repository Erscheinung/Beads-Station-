// The cat, drawn by hand as small pixel grids (our own design). Each frame is
// 16 columns by 11 rows facing right; the component mirrors it for leftward
// walks. Letters: f fur, d shaded fur, e eye or dark line, n nose, '.' empty.
// Colours come from CSS variables so the cat follows the theme.

export type CatFrameName =
  | 'walk1' | 'walk2' | 'walk3' | 'sit' | 'groom1' | 'groom2' | 'sleep' | 'sleepB' | 'stretch' | 'happy'
  | 'yawn1' | 'yawn2' | 'flick1' | 'flick2' | 'lookup1' | 'lookup2' | 'loaf1' | 'loaf2'
  | 'chase1' | 'chase2' | 'pounce1' | 'pounce2' | 'peek' | 'startle' | 'watch1' | 'watch2'
  | 'climb1' | 'climb2' | 'perch1' | 'perch2' | 'sad' | 'paw'
export const SPRITE_WIDTH = 16
export const SPRITE_HEIGHT = 11

export const CAT_FRAMES: Record<CatFrameName, readonly string[]> = {
  // Ears flat out to the sides: a command just failed.
  sad: [
    '................',
    '................',
    '.......fffffff..',
    '........fefef...',
    '........ffnff...',
    '.......fffffff..',
    '......ffffffff..',
    '......ffffffff..',
    '......dfffffffff',
    '.....ffffffffff.',
    '.....ff.ff.ff...',
  ],
  // Sitting with a front paw up: alternated with 'sit' to tap a tab or pane edge.
  paw: [
    '................',
    '........f...f...',
    '........fffff...',
    '........fefef...',
    '........ffnff...',
    '.......fffffff.f',
    '......ffffffffff',
    '......ffffffff..',
    '......dfffffffff',
    '.....ffffffffff.',
    '.....ff.ff......',
  ],
  walk1: [
    '................',
    '............f.f.',
    'f..........fffff',
    'f..........fefef',
    'ff.........ffnff',
    '.ffffffffffffff.',
    '..dfffffffffff..',
    '..ffffffffffff..',
    '..ffffffffffff..',
    '..ff..ff..ff.ff.',
    '..ff..ff..ff.ff.',
  ],
  walk2: [
    '................',
    '............f.f.',
    'f..........fffff',
    'f..........fefef',
    'ff.........ffnff',
    '.ffffffffffffff.',
    '..dfffffffffff..',
    '..ffffffffffff..',
    '..ffffffffffff..',
    '...ff.ff.ff.ff..',
    '...ff.ff.ff.f...',
  ],
  walk3: [
    '................',
    '................',
    'f...........f.f.',
    'f..........fffff',
    'ff.........fefef',
    '.ffffffffffffnff',
    '..dffffffffffff.',
    '..ffffffffffff..',
    '..ffffffffffff..',
    '..fff..ff..fff..',
    '..f.f..f.f.f.f..',
  ],
  sit: [
    '................',
    '........f...f...',
    '........fffff...',
    '........fefef...',
    '........ffnff...',
    '.......fffffff..',
    '......ffffffff..',
    '......ffffffff..',
    '......dfffffffff',
    '.....ffffffffff.',
    '.....ff.ff.ff...',
  ],
  groom1: [
    '................',
    '........f...f...',
    '........fffff.f.',
    '........fefef.f.',
    '........ffnff.f.',
    '.......fffffff..',
    '......ffffffff..',
    '......ffffffff..',
    '......dfffffffff',
    '.....ffffffffff.',
    '.....ff.ff.ff...',
  ],
  groom2: [
    '................',
    '........f...f...',
    '........fffff...',
    '........fefef.f.',
    '........ffnff.f.',
    '.......fffffffff',
    '......ffffffff..',
    '......ffffffff..',
    '......dfffffffff',
    '.....ffffffffff.',
    '.....ff.ff.ff...',
  ],
  sleep: [
    '................',
    '................',
    '................',
    '................',
    '............f.f.',
    '.....fffffffffff',
    '...ffffffffffeff',
    '..ffffffffffffnf',
    '.ffffffffffffff.',
    '.dddddddddddddd.',
    '................',
  ],
  sleepB: [
    '................',
    '................',
    '................',
    '................',
    '............f.f.',
    '......ffffffffff',
    '...ffffffffffeff',
    '..ffffffffffffnf',
    '.ffffffffffffff.',
    '.dddddddddddddd.',
    '................',
  ],
  stretch: [
    '................',
    '................',
    '.f..............',
    '.ff.............',
    '..ffffff........',
    '..fffffffff.....',
    '..ffffffffffff..',
    '..ff...fffffffff',
    '..ff.......feeff',
    '...........fnfff',
    '................',
  ],
  happy: [
    '................',
    '........f...f...',
    '........fffff...',
    '........feeef...',
    '........ffnff...',
    '.......fffffff.f',
    '......ffffffff.f',
    '......ffffffff.f',
    '......dffffffffd',
    '.....ffffffffff.',
    '.....ff.ff.ff...',
  ],
  yawn1: [
    '................',
    '........f...f...',
    '........fffff...',
    '........fdfdf...',
    '........ffnff...',
    '.......fffffff..',
    '......ffffffff..',
    '......ffffffff..',
    '......dfffffffff',
    '.....ffffffffff.',
    '.....ff.ff.ff...',
  ],
  yawn2: [
    '................',
    '........f...f...',
    '........fffff...',
    '........fdfdf...',
    '........ffnff...',
    '.......feeeeef..',
    '......ffeeeeff..',
    '......ffffffff..',
    '......dfffffffff',
    '.....ffffffffff.',
    '.....ff.ff.ff...',
  ],
  flick1: [
    '................',
    '........f...f...',
    '........fffff...',
    '........fefef...',
    '........ffnff..f',
    '.......fffffff.f',
    '......ffffffff.f',
    '......fffffffff.',
    '......dffffffff.',
    '.....ffffffffff.',
    '.....ff.ff.ff...',
  ],
  flick2: [
    '................',
    '........f...f...',
    '........fffff...',
    '........fefef...',
    '........ffnff...',
    '.......fffffff..',
    '......ffffffff..',
    '......ffffffff..',
    '......dffffffffd',
    '.....fffffffffff',
    '.....ff.ff.ff.ff',
  ],
  lookup1: [
    '........f...f...',
    '........fffff...',
    '........fefef...',
    '........ffnff...',
    '.......fffffff..',
    '......ffffffff..',
    '......ffffffff..',
    '......ffffffff..',
    '......dfffffffff',
    '.....ffffffffff.',
    '.....ff.ff.ff...',
  ],
  lookup2: [
    '........f...f...',
    '........fffff...',
    '........fdfdf...',
    '........ffnff...',
    '.......fffffff..',
    '......ffffffff..',
    '......ffffffff..',
    '......ffffffff..',
    '......dfffffffff',
    '.....ffffffffff.',
    '.....ff.ff.ff...',
  ],
  loaf1: [
    '................',
    '................',
    '................',
    '........f...f...',
    '........fffff...',
    '........fefef...',
    '....ffffffnfff..',
    '...ffffffffffff.',
    '...ffffffffffff.',
    '...dddddddddddd.',
    '................',
  ],
  loaf2: [
    '................',
    '................',
    '................',
    '........f...f...',
    '........fffff...',
    '........fdfdf...',
    '....ffffffnfff..',
    '...ffffffffffff.',
    '...ffffffffffff.',
    '...dddddddddddd.',
    '................',
  ],
  chase1: [
    '................',
    '................',
    '.....f...f......',
    '.....fffff......',
    '.....fefef......',
    '.....ffnff...ff.',
    '....ffffffff.ff.',
    '...fffffffffff..',
    '...fffffffff....',
    '....ff.ff.ff....',
    '................',
  ],
  chase2: [
    '................',
    '................',
    '................',
    '........f...f...',
    '........fffff...',
    '.ff.....fefef...',
    '.ff.....ffnff...',
    '..fffffffffff...',
    '...ffffffffff...',
    '....ff.ff.ff....',
    '................',
  ],
  pounce1: [
    '................',
    '................',
    '................',
    '................',
    '................',
    '..........f.f...',
    '.f.......fffff..',
    'ffffffffffefef..',
    'ffffffffffffnff.',
    '.fff.ffffffffff.',
    '.ff..ff.....ff..',
  ],
  pounce2: [
    '................',
    '................',
    '................',
    '..........f.f...',
    '.........fffff..',
    '.........fefef..',
    '..f......ffnff..',
    '.ffffffffffffff.',
    'fffffffffffffff.',
    '.ff.........fff.',
    '.f...........ff.',
  ],
  peek: [
    '................',
    '................',
    '................',
    '................',
    '.....f....f.....',
    '.....ffffff.....',
    '.....fefefe.....',
    '.....ffnnff.....',
    '.....ffffff.....',
    '....ff.ff.ff....',
    '................',
  ],
  startle: [
    '................',
    '................',
    '................',
    '....f.f.f.f.....',
    '...fffffffff.f.f',
    '..fffffffffffff.',
    '..fffffffffefef.',
    '..ffffffffffnff.',
    '..ffffffffffff..',
    '..ff.ff...ff.ff.',
    '..f..f....f..f..',
  ],
  watch1: [
    '........f...f...',
    '........fffff...',
    '........feeef...',
    '........ffnff...',
    '.......fffffff..',
    '......ffffffff..',
    '......ffffffff..',
    '......dfffffffff',
    '.....ffffffffff.',
    '.....ff.ff.fff..',
    '.....ff.ff......',
  ],
  watch2: [
    '........f...f...',
    '........fffff...',
    '........feeef...',
    '........ffnff...',
    '.......fffffff..',
    '......ffffffff..',
    '......ffffffff..',
    '......dffffffff.',
    '.....fffffffff.f',
    '.....ff.ff.ff.ff',
    '.....ff.ff.ff...',
  ],
  climb1: [
    '.......f.f......',
    '.......fffff....',
    '.......fefef....',
    '.......ffnff....',
    '......fffffff.f.',
    '.....fffffffff..',
    '.....fffffff.f..',
    '.....ffffffff...',
    '.....dffffff.f..',
    '.....ff...ff....',
    '....f...........',
  ],
  climb2: [
    '.......f.f......',
    '.......fffff....',
    '.......fefef....',
    '.......ffnff..f.',
    '......ffffffff..',
    '.....fffffffff..',
    '.....ffffffff.f.',
    '.....fffffff....',
    '.....dffffff....',
    '......ff..ff....',
    '.....f..........',
  ],
  perch1: [
    '................',
    '........f...f...',
    '........fffff...',
    '........fefef...',
    '........ffnff...',
    '.......fffffff..',
    '......ffffffff..',
    '......ffffffff..',
    '.f....dfffffffff',
    '.f...ffffffffff.',
    '.f...ff.ff.ff...',
  ],
  perch2: [
    '................',
    '........f...f...',
    '........fffff...',
    '........fefef...',
    '........ffnff...',
    '.......fffffff..',
    '......ffffffff..',
    '......ffffffff..',
    '..f...dfffffffff',
    '..f..ffffffffff.',
    '...f.ff.ff.ff...',
  ],
}

export const HEART: readonly string[] = ['.rr.rr.', 'rrrrrrr', 'rrrrrrr', '.rrrrr.', '..rrr..', '...r...']

export interface PixelPaths { fur: string; dark: string; eye: string; nose: string }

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
    paths = { fur: cells(rows, 'f'), dark: cells(rows, 'd'), eye: cells(rows, 'e'), nose: cells(rows, 'n') }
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
    case 'walk': case 'trot': return (['walk1', 'walk3', 'walk2', 'walk3'] as const)[step % 4]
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

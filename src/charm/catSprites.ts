// The cat, drawn by hand as small pixel grids (our own design). Each frame is
// 16 columns by 11 rows facing right; the component mirrors it for leftward
// walks. Letters: f fur, d shaded fur, e eye or dark line, n nose, '.' empty.
// Colours come from CSS variables so the cat follows the theme.

export type CatFrameName = 'walk1' | 'walk2' | 'walk3' | 'sit' | 'groom1' | 'groom2' | 'sleep' | 'sleepB' | 'stretch' | 'happy'
export const SPRITE_WIDTH = 16
export const SPRITE_HEIGHT = 11

export const CAT_FRAMES: Record<CatFrameName, readonly string[]> = {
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
    default: return 'sit'
  }
}

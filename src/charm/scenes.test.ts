import { describe, expect, it } from 'vitest'
import { SCENE_IDS } from '../state/charmPreferences'
import { chooseScene, createScene, MAX_COLS, MAX_ROWS, MIN_COLS, MIN_ROWS } from './scenes'

function frames(id: (typeof SCENE_IDS)[number], seed: number, count: number, cols = 60, rows = 20): string[] {
  const scene = createScene(id, cols, rows, seed)
  const out: string[] = []
  for (let i = 0; i < count; i++) { scene.step(); out.push(scene.render()) }
  return out
}

describe('idle scenes', () => {
  for (const id of SCENE_IDS) {
    describe(id, () => {
      it('is deterministic for a seed and differs between seeds', () => {
        expect(frames(id, 5, 120)).toEqual(frames(id, 5, 120))
        expect(frames(id, 5, 120)).not.toEqual(frames(id, 6, 120))
      })
      it('keeps every frame exactly rows by cols, printable ASCII', () => {
        for (const frame of frames(id, 3, 400, 50, 16)) {
          const lines = frame.split('\n')
          expect(lines).toHaveLength(16)
          for (const line of lines) { expect(line).toHaveLength(50); expect(line).toMatch(/^[\x20-\x7e]*$/) }
        }
      })
      it('actually animates', () => {
        const all = frames(id, 9, 300)
        expect(new Set(all).size).toBeGreaterThan(5)
      })
      it('clamps absurd sizes', () => {
        const big = createScene(id, 10_000, 10_000, 1)
        expect(big.cols).toBe(MAX_COLS)
        expect(big.rows).toBe(MAX_ROWS)
        const small = createScene(id, 1, NaN, 1)
        expect(small.cols).toBe(MIN_COLS)
        expect(small.rows).toBe(MIN_ROWS)
        expect(small.render().split('\n')).toHaveLength(MIN_ROWS)
      })
    })
  }

  it('rain eventually flashes lightning', () => {
    const scene = createScene('rain', 60, 20, 4)
    let flashed = false
    for (let i = 0; i < 1500 && !flashed; i++) { scene.step(); flashed = scene.flash }
    expect(flashed).toBe(true)
  })

  it('bonsai grows: later frames hold more branch than the first', () => {
    const list = frames('bonsai', 2, 200, 60, 24)
    const count = (frame: string) => (frame.match(/[|/\\&]/g) ?? []).length
    expect(count(list[199])).toBeGreaterThan(count(list[0]))
  })

  it('rotation cycles through all scenes; a pick stays put', () => {
    expect(new Set([0, 1, 2, 3, 4].map(n => chooseScene('rotate', n)))).toEqual(new Set(SCENE_IDS))
    expect(chooseScene('rain', 7)).toBe('rain')
  })
})

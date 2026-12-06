import { describe, expect, it } from 'vitest'
import { CAT_FRAMES, frameFor, framePaths, SPRITE_HEIGHT, SPRITE_WIDTH, type CatFrameName } from './catSprites'

describe('cat sprites', () => {
  it('every frame is a full grid of known letters', () => {
    for (const [name, rows] of Object.entries(CAT_FRAMES)) {
      expect(rows.length, name).toBe(SPRITE_HEIGHT)
      for (const row of rows) { expect(row.length, `${name}: ${row}`).toBe(SPRITE_WIDTH); expect(row).toMatch(/^[.fdenr]+$/) }
    }
  })
  it('has a walk cycle of at least two distinct frames, plus sit, groom, sleep, stretch and happy', () => {
    const cycle = new Set([0, 1, 2, 3].map(step => frameFor('walk', step, null)))
    expect(cycle.size).toBeGreaterThanOrEqual(2)
    for (const mode of ['sit', 'groom', 'sleep', 'stretch', 'purr']) expect(CAT_FRAMES[frameFor(mode, 0, null) as CatFrameName]).toBeTruthy()
  })
  it('builds path data for each colour', () => {
    expect(framePaths('sit').fur.startsWith('M')).toBe(true)
    expect(framePaths('sit').eye.length).toBeGreaterThan(0)
  })
})

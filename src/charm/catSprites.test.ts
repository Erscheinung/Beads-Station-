import { describe, expect, it } from 'vitest'
import { CAT_FRAMES, frameFor, framesFor, REST_ANIMATIONS, framePaths, SPRITE_HEIGHT, SPRITE_WIDTH, type CatFrameName } from './catSprites'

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
  it('has a frame for every behaviour, and every cycled frame exists', () => {
    for (const mode of ['yawn', 'flick', 'lookup', 'loaf', 'chase', 'pounce', 'peek', 'startle', 'watch', 'climb', 'descend', 'perch']) {
      expect(CAT_FRAMES[frameFor(mode, 0, null)], mode).toBeTruthy()
      for (const name of framesFor(mode, 0, null).names) expect(CAT_FRAMES[name], `${mode}:${name}`).toBeTruthy()
    }
    for (const [mode, animation] of Object.entries(REST_ANIMATIONS)) { expect(animation.frames.length, mode).toBeGreaterThan(1); expect(animation.frames.length, mode).toBeLessThanOrEqual(4); expect(animation.ms).toBeGreaterThan(0) }
  })
  it('a climbing cat alternates two frames', () => {
    expect(new Set([0, 1, 2, 3].map(step => frameFor('climb', step, null))).size).toBe(2)
  })
  it('every distinct frame differs from sit', () => {
    const sit = CAT_FRAMES.sit.join('|')
    for (const [name, rows] of Object.entries(CAT_FRAMES)) if (name !== 'sit') expect(rows.join('|'), name).not.toBe(sit)
  })
})

import { describe, expect, it } from 'vitest'
import { activityCat, CAT_DEFAULTS, catConfig, createCat, dragCat, dropCat, isMoving, nextWake, notifyCat, petCat, tickCat, type CatState } from './cat'
import { seededRng } from './rng'

const cfg = CAT_DEFAULTS

/** Run the machine forward in 100 ms steps. */
function run(state: CatState, from: number, to: number, rng = seededRng(7), config = cfg): CatState {
  let current = state
  for (let t = from; t <= to; t += 100) current = tickCat(current, t, rng, config)
  return current
}

describe('cat schedule', () => {
  it('stays away until its visit time, 3 to 8 minutes out', () => {
    const rng = seededRng(1)
    const cat = createCat(0, rng)
    expect(cat.mode).toBe('away')
    expect(cat.nextVisitAt).toBeGreaterThanOrEqual(3 * 60_000)
    expect(cat.nextVisitAt).toBeLessThanOrEqual(8 * 60_000)
    expect(run(cat, 0, cat.nextVisitAt - 200, rng).mode).toBe('away')
  })

  it('strolls across, then goes away and schedules another visit', () => {
    const rng = seededRng(2)
    let cat = createCat(0, rng)
    const start = cat.nextVisitAt
    cat = tickCat(cat, start, rng)
    expect(cat.mode).toBe('walk')
    expect(isMoving(cat)).toBe(true)
    let modes = new Set<string>()
    for (let t = start; t < start + 120_000 && cat.mode !== 'away'; t += 100) { cat = tickCat(cat, t, rng); modes.add(cat.mode) }
    expect(cat.mode).toBe('away')
    expect(cat.nextVisitAt).toBeGreaterThan(start + 3 * 60_000 - 1)
  })

  it('sometimes sits and grooms during a stroll', () => {
    const seen = new Set<string>()
    for (let seed = 1; seed <= 12; seed++) {
      const rng = seededRng(seed)
      let cat = createCat(0, rng, { ...cfg, sitChance: 1 })
      cat = tickCat(cat, cat.nextVisitAt, rng, { ...cfg, sitChance: 1 })
      for (let t = cat.nextVisitAt; t < 200_000 && cat.mode !== 'away'; t += 100) { cat = tickCat(cat, t + cat.lastTickAt, rng, { ...cfg, sitChance: 1 }); seen.add(cat.mode) }
    }
    expect(seen.has('sit')).toBe(true)
    expect(seen.has('groom')).toBe(true)
  })

  it('never moves in steps bigger than 500 ms of travel after a long pause', () => {
    const rng = seededRng(3)
    let cat = tickCat(createCat(0, rng), 10 * 60_000, rng)
    const x = cat.x
    cat = tickCat(cat, 10 * 60_000 + 3_600_000, rng)
    expect(Math.abs(cat.x - x)).toBeLessThanOrEqual(cfg.speed * 0.5 + 1e-9)
  })
})

describe('cat sleep and wake', () => {
  it('walks to the corner and sleeps after a long quiet spell, then wakes on input', () => {
    const rng = seededRng(4)
    let cat = createCat(0, rng)
    cat = tickCat(cat, cfg.sleepAfterMs, rng)
    expect(cat.goal?.then).toBe('sleep')
    cat = run(cat, cfg.sleepAfterMs, cfg.sleepAfterMs + 60_000, rng)
    expect(cat.mode).toBe('sleep')
    expect(nextWake(cat)).toEqual({ kind: 'never' })
    cat = activityCat(cat, cfg.sleepAfterMs + 61_000)
    expect(cat.mode).toBe('stretch')
    cat = run(cat, cfg.sleepAfterMs + 61_000, cfg.sleepAfterMs + 120_000, rng)
    expect(['walk', 'away']).toContain(cat.mode)
  })

  it('does not fall asleep while the user keeps working', () => {
    const rng = seededRng(5)
    let cat = createCat(0, rng)
    cat = activityCat(cat, cfg.sleepAfterMs - 10)
    cat = tickCat(cat, cfg.sleepAfterMs + 10, rng)
    expect(cat.goal?.then).not.toBe('sleep')
  })

  it('scales its long waits for the test hook but not how it moves', () => {
    const fast = catConfig(1000)
    expect(fast.visitMinMs).toBe(180)
    expect(fast.sleepAfterMs).toBe(900)
    expect(fast.speed).toBe(cfg.speed)
  })
})

describe('cat reacts to the app', () => {
  it('trots toward a pane that needs you and sits with a bang', () => {
    const rng = seededRng(6)
    let cat = createCat(0, rng)
    cat = notifyCat(cat, 'waiting', 0.3, rng)
    expect(cat.mode).toBe('trot')
    expect(cat.mood).toBe('alert')
    cat = run(cat, 0, 6_000, rng)
    expect(cat.mode).toBe('alert')
    expect(cat.x).toBeCloseTo(0.3, 5)
    cat = run(cat, 6_000, 6_000 + cfg.alertMs + 200, rng)
    expect(cat.mode).toBe('walk')
    expect(cat.mood).toBe(null)
  })

  it('shows a heart for a finished agent', () => {
    const cat = notifyCat(createCat(0, seededRng(8)), 'done', 0.7, seededRng(8))
    expect(cat.mood).toBe('heart')
  })

  it('clamps the target and wakes a sleeper', () => {
    const rng = seededRng(9)
    let cat = run(createCat(0, rng), 0, cfg.sleepAfterMs + 60_000, rng)
    expect(cat.mode).toBe('sleep')
    cat = notifyCat(cat, 'done', 5, rng)
    expect(cat.mode).toBe('trot')
    expect(cat.goal?.x).toBe(0.96)
  })

  it('ignores notifications while it is being petted or dragged', () => {
    const rng = seededRng(10)
    let cat = tickCat(createCat(0, rng), 10 * 60_000, rng)
    const petted = petCat(cat, 1000)
    expect(notifyCat(petted, 'waiting', 0.5, rng)).toBe(petted)
    const dragged = dragCat(cat, 0.5)
    expect(notifyCat(dragged, 'waiting', 0.1, rng)).toBe(dragged)
  })
})

describe('petting and dragging', () => {
  it('purrs with hearts, then sits', () => {
    const rng = seededRng(11)
    let cat = tickCat(createCat(0, rng), 10 * 60_000, rng)
    cat = petCat(cat, 10 * 60_000)
    expect(cat.mode).toBe('purr')
    expect(cat.mood).toBe('heart')
    cat = tickCat(cat, 10 * 60_000 + cfg.purrMs + 1, rng)
    expect(cat.mode).toBe('sit')
  })

  it('cannot be petted when it is not on screen', () => {
    const cat = createCat(0, seededRng(12))
    expect(petCat(cat, 5)).toBe(cat)
  })

  it('follows a drag, clamped to the strip, and sits when dropped', () => {
    const rng = seededRng(13)
    let cat = dragCat(tickCat(createCat(0, rng), 10 * 60_000, rng), 1.7)
    expect(cat.x).toBe(1)
    expect(cat.mode).toBe('drag')
    cat = dropCat(cat, 1000, rng)
    expect(cat.mode).toBe('sit')
  })
})

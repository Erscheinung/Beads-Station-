import { describe, expect, it } from 'vitest'
import { activityCat, activityWeights, CAT_DEFAULTS, catConfig, createCat, dragCat, dropCat, isAloft, isMoving, nextWake, leapPosition, napCat, notifyCat, nudgeCat, oopsCat, thankCat, pickActivity, petCat, startleCat, tickCat, typingCat, type CatState, type CatWorld } from './cat'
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

  it('sits during a stroll and then does a varied mix of things across visits', () => {
    const seen = new Set<string>()
    const config = { ...cfg, sitChance: 1, peekChance: 0 }
    for (let seed = 1; seed <= 40; seed++) {
      const rng = seededRng(seed)
      let cat = createCat(0, rng, config)
      let t = cat.nextVisitAt
      for (let i = 0; i < 4000 && !(cat.mode === 'away' && i > 5); i++, t += 100) { cat = tickCat(cat, t, rng, config); seen.add(cat.mode) }
    }
    for (const mode of ['sit', 'groom', 'yawn', 'flick', 'lookup', 'loaf', 'chase', 'pounce']) expect(seen.has(mode), mode).toBe(true)
  })

  it('peeks from a seam or an edge on some visits, then ducks away and schedules the next', () => {
    const world: CatWorld = { seams: [{ x: 0.5, height: 300 }] }
    const rng = seededRng(21)
    const config = { ...cfg, peekChance: 1 }
    let cat = createCat(0, rng, config)
    cat = tickCat(cat, cat.nextVisitAt, rng, config, world)
    expect(cat.mode).toBe('peek')
    expect(cat.x).toBeCloseTo(0.5, 5)
    cat = tickCat(cat, cat.lastTickAt + config.peekMs + 1, rng, config, world)
    expect(cat.mode).toBe('away')
    expect(cat.nextVisitAt).toBeGreaterThan(cat.lastTickAt)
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

function sitting(rng = seededRng(30)): CatState {
  const cat = tickCat(createCat(0, rng), 10 * 60_000, rng)
  return { ...cat, mode: 'sit', x: 0.4, until: 10 * 60_000 + 5000, lastActivityAt: 0 }
}

describe('cat chooses by weight', () => {
  const world: CatWorld = { seams: [{ x: 0.6, height: 320 }] }
  const weightOf = (state: CatState, now: number, w: CatWorld, name: string) => activityWeights(state, now, cfg, w).find(entry => entry[0] === name)![1]

  it('only climbs when there is a seam tall enough and the user has been quiet', () => {
    const cat = sitting()
    expect(weightOf(cat, 100_000, { seams: [] }, 'climb')).toBe(0)
    expect(weightOf(cat, 100_000, { seams: [{ x: 0.5, height: 40 }] }, 'climb')).toBe(0)
    expect(weightOf(cat, 100_000, world, 'climb')).toBeGreaterThan(0)
    expect(weightOf({ ...cat, lastActivityAt: 99_000 }, 100_000, world, 'climb')).toBe(0)
  })

  it('leaves more readily after several activities', () => {
    const cat = sitting()
    expect(weightOf({ ...cat, chain: 2 }, 0, world, 'leave')).toBeGreaterThan(weightOf(cat, 0, world, 'leave'))
  })

  it('picks different things for different seeds', () => {
    const modes = new Set<string>()
    for (let seed = 1; seed <= 60; seed++) modes.add(pickActivity(sitting(), 100_000, seededRng(seed), cfg, world).mode)
    expect(modes.size).toBeGreaterThanOrEqual(6)
  })
})

describe('cat climbs a split seam', () => {
  const world: CatWorld = { seams: [{ x: 0.6, height: 300 }] }

  function climbStart(): { cat: CatState; rng: ReturnType<typeof seededRng> } {
    const rng = seededRng(40)
    let cat = sitting(rng)
    // Force the choice: walk to the seam, then climb.
    cat = { ...cat, mode: 'walk', dir: 1, until: null, goal: { x: 0.6, then: 'climb', height: 300 } }
    return { cat, rng }
  }

  it('walks to the seam, climbs up, perches for a while, climbs down and sits', () => {
    const { rng } = climbStart()
    let { cat } = climbStart()
    const seen: string[] = []
    let t = cat.lastTickAt
    let peak = 0
    for (let i = 0; i < 6000; i++, t += 100) {
      cat = tickCat(cat, t, rng, cfg, world)
      if (seen[seen.length - 1] !== cat.mode) seen.push(cat.mode)
      peak = Math.max(peak, cat.y)
      if (cat.mode === 'sit' && seen.includes('descend')) break
    }
    expect(seen).toEqual(expect.arrayContaining(['walk', 'climb', 'perch', 'descend', 'sit']))
    expect(seen.indexOf('climb')).toBeLessThan(seen.indexOf('perch'))
    expect(seen.indexOf('perch')).toBeLessThan(seen.indexOf('descend'))
    expect(peak).toBe(300)
    expect(cat.y).toBe(0)
  })

  it('moves at the configured climb speed and uses frames while on the wall', () => {
    let { cat } = climbStart()
    const rng = seededRng(41)
    cat = tickCat({ ...cat, x: 0.59 }, cat.lastTickAt + 500, rng, cfg, world)
    expect(cat.mode).toBe('climb')
    expect(isMoving(cat)).toBe(true)
    expect(nextWake(cat).kind).toBe('frames')
    const y0 = cat.y
    cat = tickCat(cat, cat.lastTickAt + 400, rng, cfg, world)
    expect(cat.y - y0).toBeCloseTo(cfg.climbSpeed * 0.4, 5)
  })

  it('a perched cat waits on a timer, not frames', () => {
    const { cat } = climbStart()
    const perched = { ...cat, mode: 'perch' as const, y: 300, until: 9_000_000 }
    expect(nextWake(perched)).toEqual({ kind: 'at', at: 9_000_000 })
    expect(isAloft(perched)).toBe(true)
  })

  it('does not climb a seam that is too short, and starts nothing without a seam', () => {
    const rng = seededRng(42)
    let { cat } = climbStart()
    cat = { ...cat, x: 0.599, goal: { x: 0.6, then: 'climb', height: 30 } }
    cat = tickCat(cat, cat.lastTickAt + 500, rng, cfg, world)
    expect(cat.mode).toBe('sit')
    expect(cat.y).toBe(0)
    for (let seed = 1; seed <= 80; seed++) expect(pickActivity(sitting(), 100_000, seededRng(seed), cfg).goal?.then).not.toBe('climb')
  })

  it('comes down at once when startled, and a trot to a pane puts it on the floor', () => {
    const { cat } = climbStart()
    const perched = { ...cat, mode: 'perch' as const, y: 300, until: 9_000_000 }
    expect(startleCat(perched, 5).mode).toBe('descend')
    const trotting = notifyCat(perched, 'done', 0.2, seededRng(43))
    expect(trotting.y).toBe(0)
    expect(trotting.mode).toBe('trot')
    expect(dragCat(perched, 0.3).y).toBe(0)
  })

  it('cannot be petted halfway up, but can be petted on its perch and goes back to perching', () => {
    const { cat } = climbStart()
    const climbing = { ...cat, mode: 'climb' as const, y: 120 }
    expect(petCat(climbing, 1)).toBe(climbing)
    const perched = { ...cat, mode: 'perch' as const, y: 300, until: 9_000_000 }
    const petted = petCat(perched, 1000)
    expect(petted.mode).toBe('purr')
    expect(petted.y).toBe(300)
    expect(tickCat(petted, 1000 + cfg.purrMs + 1, seededRng(44), cfg).mode).toBe('perch')
  })
})

describe('cat reacts to what happens in the terminal', () => {
  it('sits up and watches during a typing burst, then settles', () => {
    const rng = seededRng(50)
    let cat = typingCat(sitting(rng), 1000)
    expect(cat.mode).toBe('watch')
    expect(cat.until).toBe(1000 + cfg.watchMs)
    cat = tickCat({ ...cat, lastTickAt: 1000 }, 1000 + cfg.watchMs + 1, rng, cfg)
    expect(cat.mode).toBe('sit')
  })

  it('ignores typing while walking, sleeping, perched or away', () => {
    const base = sitting()
    for (const mode of ['walk', 'trot', 'sleep', 'perch', 'climb', 'drag', 'purr'] as const) {
      const state = { ...base, mode }
      expect(typingCat(state, 5)).toBe(state)
    }
    const gone = createCat(0, seededRng(1))
    expect(typingCat(gone, 5)).toBe(gone)
  })

  it('hops, startled, when a pane is split or closed, then sits or leaves', () => {
    const rng = seededRng(51)
    let cat = startleCat(sitting(rng), 2000)
    expect(cat.mode).toBe('startle')
    cat = tickCat({ ...cat, lastTickAt: 2000 }, 2000 + cfg.startleMs + 1, rng, cfg)
    expect(['sit', 'walk']).toContain(cat.mode)
  })

  it('is not startled when away, being dragged or being petted', () => {
    const gone = createCat(0, seededRng(1))
    expect(startleCat(gone, 1)).toBe(gone)
    const dragged = dragCat(sitting(), 0.5)
    expect(startleCat(dragged, 1)).toBe(dragged)
    const petted = petCat(sitting(), 5)
    expect(startleCat(petted, 6)).toBe(petted)
  })

  it('stops a stroll to be startled', () => {
    const walking: CatState = { ...sitting(), mode: 'walk', until: null }
    const cat = startleCat(walking, 3000)
    expect(cat.mode).toBe('startle')
    expect(isMoving(cat)).toBe(false)
  })
})

describe('cat nudges where the work is (0.2.7)', () => {
  it('trots under a tab, jumps up and taps it until you look, then purrs and hops down', () => {
    const rng = seededRng(11)
    let cat = createCat(0, rng)
    cat = nudgeCat(cat, 'done', { x: 0.3, y: 400, paneId: 'p1' }, rng, 0)
    expect(cat.mode).toBe('trot')
    expect(cat.nudgeFor).toBe('p1')
    cat = run(cat, 0, 8_000, rng)
    expect(cat.mode).toBe('nudge')
    expect(cat.y).toBe(400)
    expect(cat.x).toBeCloseTo(0.3, 5)
    expect(isAloft(cat)).toBe(true)
    // You switched to that tab: thanks, purr, down.
    cat = thankCat(cat, 8_100)
    expect(cat.mode).toBe('purr')
    cat = run(cat, 8_100, 12_000, rng)
    expect(cat.y).toBe(0)
    expect(cat.nudgeFor ?? null).toBeNull()
    expect(cat.mode).not.toBe('nudge')
  })

  it('gives up after nudgeMs and hops down by itself', () => {
    const rng = seededRng(12)
    let cat = nudgeCat(createCat(0, rng), 'waiting', { x: 0.5, y: 300, paneId: 'p2' }, rng, 0)
    cat = run(cat, 0, 6_000, rng)
    expect(cat.mode).toBe('nudge')
    expect(cat.mood).toBe('alert')
    cat = run(cat, 6_000, 6_000 + cfg.nudgeMs + 2_000, rng)
    expect(cat.y).toBe(0)
  })

  it('jumps straight across when it is already up high', () => {
    const rng = seededRng(13)
    let cat = run(nudgeCat(createCat(0, rng), 'done', { x: 0.2, y: 300, paneId: 'a' }, rng, 0), 0, 8_000, rng)
    expect(cat.mode).toBe('nudge')
    cat = nudgeCat(cat, 'waiting', { x: 0.7, y: 250, paneId: 'b' }, rng, 8_000)
    expect(cat.mode).toBe('leap')
    cat = run(cat, 8_000, 9_000, rng)
    expect(cat.mode).toBe('nudge')
    expect(cat.x).toBeCloseTo(0.7, 5)
    expect(cat.nudgeFor).toBe('b')
  })

  it('a jump follows an arc and lands exactly', () => {
    const leap = { fromX: 0, fromY: 0, toX: 1, toY: 100, startAt: 0, ms: 500, then: 'nudge' as const }
    expect(leapPosition(leap, 250).y).toBeGreaterThan(50)
    expect(leapPosition(leap, 500)).toEqual({ x: 1, y: 100, done: true })
  })

  it('a floor target is the old trot-and-sit behaviour', () => {
    const rng = seededRng(14)
    const cat = nudgeCat(createCat(0, rng), 'done', { x: 0.4, y: 0, paneId: 'p' }, rng, 0)
    expect(cat.goal?.then).toBe('alert')
  })
})

describe('cat and failed commands (0.2.7)', () => {
  it('flattens its ears on a failure, then sits again', () => {
    const rng = seededRng(15)
    let cat: CatState = { ...createCat(0, rng), mode: 'sit', x: 0.5, until: 50_000 }
    cat = oopsCat(cat, 1_000)
    expect(cat.mode).toBe('oops')
    cat = run(cat, 1_000, 1_000 + cfg.oopsMs + 200, rng)
    expect(cat.mode).toBe('sit')
  })

  it('ignores failures while away, asleep or pointing at something', () => {
    const rng = seededRng(16)
    const away = createCat(0, rng)
    expect(oopsCat(away, 10)).toBe(away)
    const asleep: CatState = { ...away, mode: 'sleep', x: 0.9 }
    expect(oopsCat(asleep, 10)).toBe(asleep)
  })

  it('a nap sends it away and keeps it away until the nap ends', () => {
    const rng = seededRng(17)
    let cat: CatState = { ...createCat(0, rng), mode: 'sit', x: 0.5 }
    cat = napCat(cat, 1_000, 3_601_000)
    expect(cat.mode).toBe('away')
    expect(run(cat, 1_000, 60_000, rng).mode).toBe('away')
  })
})

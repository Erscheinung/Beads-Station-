// The cat's behaviour as a pure state machine. No DOM, no timers, no clock:
// every function takes `now` (ms) and a random source, and returns the next
// state. The component decides when to call it (see `nextWake`).
//
// Position `x` is a fraction of the walkable strip: 0 is the left edge, 1 the
// right edge; below 0 or above 1 the cat is off-screen. `y` is pixels above the
// strip floor; it is only above 0 while the cat climbs a split seam. The layout
// is described to the machine as plain numbers (`CatWorld`), never DOM.

import { between, pick, type Rng } from './rng'

export type CatMode =
  | 'away' | 'walk' | 'trot' | 'sit' | 'groom' | 'sleep' | 'alert' | 'purr' | 'stretch' | 'drag'
  | 'yawn' | 'flick' | 'lookup' | 'loaf' | 'chase' | 'pounce' | 'peek' | 'startle' | 'watch'
  | 'climb' | 'perch' | 'descend'
/** Idle activities the cat picks from at random while it is sitting. */
export type CatActivity = 'groom' | 'yawn' | 'flick' | 'lookup' | 'loaf' | 'chase' | 'pounce' | 'leave' | 'climb'
export type CatMood = 'alert' | 'heart' | null
export type CatGoalThen = 'alert' | 'sleep' | 'climb'

/** A vertical seam the cat could climb: `x` as a strip fraction, `height` in pixels from the strip floor to the top edge of the panes. */
export interface CatSeam { x: number; height: number }
export interface CatWorld { seams: readonly CatSeam[] }
export const NO_WORLD: CatWorld = { seams: [] }
export const MIN_CLIMB_PX = 90

export interface CatConfig {
  /** Strip widths per second. */
  speed: number
  trotSpeed: number
  visitMinMs: number
  visitMaxMs: number
  /** How long with no input before the cat curls up to sleep. */
  sleepAfterMs: number
  sitMinMs: number
  sitMaxMs: number
  groomMs: number
  alertMs: number
  purrMs: number
  stretchMs: number
  /** Chance that a stroll includes a sit. */
  sitChance: number
  yawnMs: number
  flickMs: number
  lookMs: number
  loafMs: number
  chaseMs: number
  pounceMs: number
  startleMs: number
  watchMs: number
  peekMs: number
  perchMinMs: number
  perchMaxMs: number
  /** Pixels per second up or down a seam. */
  climbSpeed: number
  /** Only climb after this long without input, so it is never on the pane being used. */
  climbCalmMs: number
  /** Chance that a visit is a peek from an edge or seam instead of a stroll. */
  peekChance: number
}

export const CAT_DEFAULTS: CatConfig = {
  speed: 0.045,
  trotSpeed: 0.2,
  visitMinMs: 3 * 60_000,
  visitMaxMs: 8 * 60_000,
  sleepAfterMs: 15 * 60_000,
  sitMinMs: 4_000,
  sitMaxMs: 9_000,
  groomMs: 4_000,
  alertMs: 9_000,
  purrMs: 3_500,
  stretchMs: 1_600,
  sitChance: 0.45,
  yawnMs: 2_400,
  flickMs: 3_200,
  lookMs: 4_500,
  loafMs: 7_000,
  chaseMs: 3_600,
  pounceMs: 2_800,
  startleMs: 900,
  watchMs: 3_500,
  peekMs: 3_400,
  perchMinMs: 8_000,
  perchMaxMs: 20_000,
  climbSpeed: 70,
  climbCalmMs: 5_000,
  peekChance: 0.15,
}

/** Test hook: shrink the long waits (visits, sleep) without changing how it moves. */
export function catConfig(timeScale = 1): CatConfig {
  if (timeScale <= 1) return CAT_DEFAULTS
  return { ...CAT_DEFAULTS, visitMinMs: CAT_DEFAULTS.visitMinMs / timeScale, visitMaxMs: CAT_DEFAULTS.visitMaxMs / timeScale, sleepAfterMs: CAT_DEFAULTS.sleepAfterMs / timeScale }
}

export interface CatState {
  mode: CatMode
  x: number
  dir: 1 | -1
  mood: CatMood
  /** When the current mode ends by itself; null for modes that wait for an event. */
  until: number | null
  nextVisitAt: number
  lastActivityAt: number
  lastTickAt: number
  /** Stop and sit here while strolling. */
  sitAt: number | null
  /** Walk to this x, then switch to `then`. `height` is the climb target for `then: 'climb'`. */
  goal: { x: number; then: CatGoalThen; height?: number } | null
  /** Pixels above the strip floor (climbing). */
  y: number
  climbTo: number
  /** Activities done this visit; the cat leaves after a few. */
  chain: number
}

const OFF_LEFT = -0.06
const OFF_RIGHT = 1.06
export const SLEEP_SPOT = 0.94
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))

export function createCat(now: number, rng: Rng, cfg: CatConfig = CAT_DEFAULTS): CatState {
  return { mode: 'away', x: OFF_RIGHT, dir: -1, mood: null, until: null, nextVisitAt: now + between(rng, cfg.visitMinMs, cfg.visitMaxMs), lastActivityAt: now, lastTickAt: now, sitAt: null, goal: null, y: 0, climbTo: 0, chain: 0 }
}

export function isMoving(state: CatState): boolean {
  return state.mode === 'walk' || state.mode === 'trot' || state.mode === 'climb' || state.mode === 'descend'
}
/** True while the cat is off the floor. */
export function isAloft(state: CatState): boolean {
  return state.y > 0 || state.mode === 'climb' || state.mode === 'perch' || state.mode === 'descend'
}
export function isVisible(state: CatState): boolean {
  return state.mode !== 'away'
}

function leave(state: CatState): CatState {
  return { ...state, mode: 'walk', dir: state.x < 0.5 ? -1 : 1, mood: null, until: null, sitAt: null, goal: null, y: 0, climbTo: 0 }
}

function away(state: CatState, now: number, rng: Rng, cfg: CatConfig): CatState {
  return { ...state, mode: 'away', mood: null, until: null, sitAt: null, goal: null, y: 0, climbTo: 0, chain: 0, nextVisitAt: now + between(rng, cfg.visitMinMs, cfg.visitMaxMs) }
}

function startFromEdge(state: CatState, side: 1 | -1): CatState {
  // side 1: enters from the right edge walking left.
  return { ...state, x: side === 1 ? OFF_RIGHT : OFF_LEFT, dir: side === 1 ? -1 : 1 }
}

function weighted<T>(rng: Rng, entries: readonly (readonly [T, number])[]): T {
  const total = entries.reduce((sum, entry) => sum + entry[1], 0)
  let roll = rng() * total
  for (const [value, weight] of entries) { roll -= weight; if (roll < 0 && weight > 0) return value }
  return entries.filter(entry => entry[1] > 0)[0][0]
}

const ACTIVITY_MS: Record<Exclude<CatActivity, 'leave' | 'climb'>, keyof CatConfig> = {
  groom: 'groomMs', yawn: 'yawnMs', flick: 'flickMs', lookup: 'lookMs', loaf: 'loafMs', chase: 'chaseMs', pounce: 'pounceMs',
}

/** The weights a sitting cat chooses by. Exported so tests can see what is possible. */
export function activityWeights(state: CatState, now: number, cfg: CatConfig, world: CatWorld): (readonly [CatActivity, number])[] {
  const calm = now - state.lastActivityAt >= cfg.climbCalmMs
  const climbable = world.seams.some(seam => seam.height >= MIN_CLIMB_PX)
  return [
    ['groom', 3], ['yawn', 1.5], ['flick', 2], ['lookup', 1.5], ['loaf', 2], ['chase', 1.2], ['pounce', 1.5],
    ['leave', state.chain >= 2 ? 6 : 1.5],
    ['climb', climbable && calm && state.y === 0 ? 1.8 : 0],
  ]
}

/** A sitting cat decides what to do next, by weight, so two visits rarely look alike. */
export function pickActivity(state: CatState, now: number, rng: Rng, cfg: CatConfig = CAT_DEFAULTS, world: CatWorld = NO_WORLD): CatState {
  const choice = weighted(rng, activityWeights(state, now, cfg, world))
  if (choice === 'leave') return leave(state)
  if (choice === 'climb') {
    const seams = world.seams.filter(seam => seam.height >= MIN_CLIMB_PX)
    const seam = pick(rng, seams)
    const x = clamp(seam.x, 0.03, 0.97)
    return { ...state, mode: 'walk', dir: x >= state.x ? 1 : -1, until: null, sitAt: null, goal: { x, then: 'climb', height: seam.height } }
  }
  return { ...state, mode: choice, until: now + cfg[ACTIVITY_MS[choice]] * between(rng, 0.85, 1.2) }
}

/** An activity ended: usually a short sit and another idea, sometimes off it goes. */
function afterActivity(state: CatState, now: number, rng: Rng): CatState {
  const chain = state.chain + 1
  if (chain >= 3 || rng() < 0.3) return leave({ ...state, chain })
  return { ...state, mode: 'sit', chain, until: now + between(rng, 1_200, 2_800) }
}

/** Advance time. Safe to call as often or as rarely as you like. */
export function tickCat(prev: CatState, now: number, rng: Rng, cfg: CatConfig = CAT_DEFAULTS, world: CatWorld = NO_WORLD): CatState {
  const dt = clamp(now - prev.lastTickAt, 0, 500)
  let state: CatState = { ...prev, lastTickAt: now }

  if (state.mode === 'away') {
    if (now - state.lastActivityAt >= cfg.sleepAfterMs) {
      return { ...startFromEdge(state, 1), mode: 'walk', goal: { x: SLEEP_SPOT, then: 'sleep' } }
    }
    if (now >= state.nextVisitAt) {
      const side: 1 | -1 = rng() < 0.5 ? 1 : -1
      const sits = rng() < cfg.sitChance
      const sitAt = sits ? between(rng, 0.25, 0.75) : null
      if (rng() < cfg.peekChance) {
        // Pop up beside a seam when there is one, else at the window edge.
        const seam = world.seams.length > 0 ? pick(rng, world.seams) : null
        const x = seam ? clamp(seam.x, 0.03, 0.97) : side === 1 ? 1 : 0
        return { ...state, mode: 'peek', x, dir: seam ? (rng() < 0.5 ? 1 : -1) : side === 1 ? -1 : 1, chain: 0, until: now + cfg.peekMs, sitAt: null, goal: null }
      }
      return { ...startFromEdge(state, side), mode: 'walk', chain: 0, sitAt, goal: null }
    }
    return state
  }

  if (state.mode === 'climb') {
    const y = state.y + cfg.climbSpeed * (dt / 1000)
    if (y >= state.climbTo) return { ...state, y: state.climbTo, mode: 'perch', until: now + between(rng, cfg.perchMinMs, cfg.perchMaxMs) }
    return { ...state, y }
  }
  if (state.mode === 'descend') {
    const y = state.y - cfg.climbSpeed * 1.4 * (dt / 1000)
    if (y <= 0) return { ...state, y: 0, climbTo: 0, mode: 'sit', until: now + between(rng, 1_500, 3_000) }
    return { ...state, y }
  }

  if (isMoving(state)) {
    const speed = state.mode === 'trot' ? cfg.trotSpeed : cfg.speed
    const nextX = state.x + state.dir * speed * (dt / 1000)
    if (state.goal) {
      if (state.dir * (state.goal.x - nextX) <= 0) {
        const goal = state.goal
        if (goal.then === 'climb') {
          const height = goal.height ?? 0
          if (height < MIN_CLIMB_PX) return { ...state, x: goal.x, goal: null, mode: 'sit', until: now + 2_000 }
          return { ...state, x: goal.x, goal: null, mode: 'climb', y: 0, climbTo: height, until: null }
        }
        state = { ...state, x: goal.x, goal: null, mode: goal.then, until: goal.then === 'alert' ? now + cfg.alertMs : null }
        return state
      }
      return { ...state, x: nextX }
    }
    if (state.sitAt !== null && state.dir * (state.sitAt - nextX) <= 0) {
      return { ...state, x: state.sitAt, sitAt: null, mode: 'sit', until: now + between(rng, cfg.sitMinMs, cfg.sitMaxMs) }
    }
    if (nextX < OFF_LEFT || nextX > OFF_RIGHT) return away({ ...state, x: nextX }, now, rng, cfg)
    return { ...state, x: nextX }
  }

  if (state.until !== null && now >= state.until) {
    switch (state.mode) {
      case 'sit': return pickActivity({ ...state, until: null }, now, rng, cfg, world)
      case 'groom': case 'yawn': case 'flick': case 'lookup': case 'loaf': case 'chase': case 'pounce': return afterActivity(state, now, rng)
      case 'watch': return { ...state, mode: 'sit', until: now + between(rng, 800, 2_000) }
      case 'startle': return rng() < 0.5 ? leave(state) : { ...state, mode: 'sit', until: now + between(rng, 1_500, 3_000) }
      case 'peek': return away(state, now, rng, cfg)
      case 'perch': return { ...state, mode: 'descend', until: null }
      case 'purr':
        if (state.y > 0) return { ...state, mode: 'perch', mood: null, until: now + 3_000 }
        return { ...state, mode: 'sit', mood: null, until: now + between(rng, cfg.sitMinMs, cfg.sitMaxMs) }
      case 'alert':
      case 'stretch': return leave(state)
      default: return { ...state, until: null }
    }
  }
  return state
}

/** An agent finished (`done`) or wants you (`waiting`): trot toward that pane. */
export function notifyCat(state: CatState, kind: 'waiting' | 'done', targetX: number, rng: Rng): CatState {
  if (state.mode === 'drag' || state.mode === 'purr') return state
  const goalX = clamp(targetX, 0.04, 0.96)
  let from = state
  if (state.mode === 'away') from = startFromEdge(state, rng() < 0.5 ? 1 : -1)
  const dir: 1 | -1 = goalX >= from.x ? 1 : -1
  return { ...from, y: 0, climbTo: 0, mode: 'trot', dir, mood: kind === 'waiting' ? 'alert' : 'heart', until: null, sitAt: null, goal: { x: goalX, then: 'alert' } }
}

export function petCat(state: CatState, now: number, cfg: CatConfig = CAT_DEFAULTS): CatState {
  if (state.mode === 'away' || state.mode === 'drag' || state.mode === 'climb' || state.mode === 'descend') return state
  return { ...state, mode: 'purr', mood: 'heart', until: now + cfg.purrMs, goal: null, sitAt: null }
}

/** Any real input. Wakes a sleeping cat; keeps it from falling asleep. */
export function activityCat(state: CatState, now: number, cfg: CatConfig = CAT_DEFAULTS): CatState {
  const next = { ...state, lastActivityAt: now }
  if (state.mode === 'sleep') return { ...next, mode: 'stretch', until: now + cfg.stretchMs }
  return next
}

export function dragCat(state: CatState, x: number): CatState {
  return { ...state, mode: 'drag', x: clamp(x, 0, 1), y: 0, climbTo: 0, mood: null, until: null, goal: null, sitAt: null }
}

export function dropCat(state: CatState, now: number, rng: Rng, cfg: CatConfig = CAT_DEFAULTS): CatState {
  if (state.mode !== 'drag') return state
  return { ...state, mode: 'sit', until: now + between(rng, cfg.sitMinMs, cfg.sitMaxMs) }
}

/** A pane was split or closed, or a pane reported an error: a startled hop. A cat on the wall climbs down instead. */
export function startleCat(state: CatState, now: number, cfg: CatConfig = CAT_DEFAULTS): CatState {
  if (state.mode === 'away' || state.mode === 'drag' || state.mode === 'purr' || state.mode === 'startle') return state
  if (state.mode === 'climb' || state.mode === 'perch') return { ...state, mode: 'descend', until: null }
  if (state.mode === 'descend') return state
  return { ...state, mode: 'startle', mood: null, until: now + cfg.startleMs, goal: null, sitAt: null }
}

const WATCHABLE: readonly CatMode[] = ['sit', 'groom', 'yawn', 'flick', 'lookup', 'loaf', 'chase', 'pounce', 'watch']

/** A burst of typing: a resting cat sits up and watches for a moment. Moving, sleeping and perched cats ignore it. */
export function typingCat(state: CatState, now: number, cfg: CatConfig = CAT_DEFAULTS): CatState {
  if (!WATCHABLE.includes(state.mode)) return state
  return { ...state, mode: 'watch', until: now + cfg.watchMs }
}

export type CatWake = { kind: 'frames' } | { kind: 'at'; at: number } | { kind: 'never' }

/** When the machine next needs a tick. The component keeps exactly one timer for this. */
export function nextWake(state: CatState, cfg: CatConfig = CAT_DEFAULTS): CatWake {
  if (isMoving(state)) return { kind: 'frames' }
  if (state.mode === 'away') return { kind: 'at', at: Math.min(state.nextVisitAt, state.lastActivityAt + cfg.sleepAfterMs) }
  if (state.until !== null) return { kind: 'at', at: state.until }
  return { kind: 'never' }
}

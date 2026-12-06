// The cat's behaviour as a pure state machine. No DOM, no timers, no clock:
// every function takes `now` (ms) and a random source, and returns the next
// state. The component decides when to call it (see `nextWake`).
//
// Position `x` is a fraction of the walkable strip: 0 is the left edge, 1 the
// right edge; below 0 or above 1 the cat is off-screen.

import { between, type Rng } from './rng'

export type CatMode = 'away' | 'walk' | 'trot' | 'sit' | 'groom' | 'sleep' | 'alert' | 'purr' | 'stretch' | 'drag'
export type CatMood = 'alert' | 'heart' | null
export type CatGoalThen = 'alert' | 'sleep'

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
  /** Walk to this x, then switch to `then`. */
  goal: { x: number; then: CatGoalThen } | null
}

const OFF_LEFT = -0.06
const OFF_RIGHT = 1.06
export const SLEEP_SPOT = 0.94
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))

export function createCat(now: number, rng: Rng, cfg: CatConfig = CAT_DEFAULTS): CatState {
  return { mode: 'away', x: OFF_RIGHT, dir: -1, mood: null, until: null, nextVisitAt: now + between(rng, cfg.visitMinMs, cfg.visitMaxMs), lastActivityAt: now, lastTickAt: now, sitAt: null, goal: null }
}

export function isMoving(state: CatState): boolean {
  return state.mode === 'walk' || state.mode === 'trot'
}
export function isVisible(state: CatState): boolean {
  return state.mode !== 'away'
}

function leave(state: CatState): CatState {
  return { ...state, mode: 'walk', dir: state.x < 0.5 ? -1 : 1, mood: null, until: null, sitAt: null, goal: null }
}

function away(state: CatState, now: number, rng: Rng, cfg: CatConfig): CatState {
  return { ...state, mode: 'away', mood: null, until: null, sitAt: null, goal: null, nextVisitAt: now + between(rng, cfg.visitMinMs, cfg.visitMaxMs) }
}

function startFromEdge(state: CatState, side: 1 | -1): CatState {
  // side 1: enters from the right edge walking left.
  return { ...state, x: side === 1 ? OFF_RIGHT : OFF_LEFT, dir: side === 1 ? -1 : 1 }
}

/** Advance time. Safe to call as often or as rarely as you like. */
export function tickCat(prev: CatState, now: number, rng: Rng, cfg: CatConfig = CAT_DEFAULTS): CatState {
  const dt = clamp(now - prev.lastTickAt, 0, 500)
  let state: CatState = { ...prev, lastTickAt: now }

  if (state.mode === 'away') {
    if (now - state.lastActivityAt >= cfg.sleepAfterMs) {
      return { ...startFromEdge(state, 1), mode: 'walk', goal: { x: SLEEP_SPOT, then: 'sleep' } }
    }
    if (now >= state.nextVisitAt) {
      const side: 1 | -1 = rng() < 0.5 ? 1 : -1
      const sits = rng() < cfg.sitChance
      return { ...startFromEdge(state, side), mode: 'walk', sitAt: sits ? between(rng, 0.25, 0.75) : null, goal: null }
    }
    return state
  }

  if (isMoving(state)) {
    const speed = state.mode === 'trot' ? cfg.trotSpeed : cfg.speed
    const nextX = state.x + state.dir * speed * (dt / 1000)
    if (state.goal) {
      if (state.dir * (state.goal.x - nextX) <= 0) {
        const goal = state.goal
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
      case 'sit': return rng() < 0.5 ? { ...state, mode: 'groom', until: now + cfg.groomMs } : { ...state, mode: 'walk', until: null }
      case 'groom': return { ...state, mode: 'walk', until: null }
      case 'purr': return { ...state, mode: 'sit', mood: null, until: now + between(rng, cfg.sitMinMs, cfg.sitMaxMs) }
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
  return { ...from, mode: 'trot', dir, mood: kind === 'waiting' ? 'alert' : 'heart', until: null, sitAt: null, goal: { x: goalX, then: 'alert' } }
}

export function petCat(state: CatState, now: number, cfg: CatConfig = CAT_DEFAULTS): CatState {
  if (state.mode === 'away' || state.mode === 'drag') return state
  return { ...state, mode: 'purr', mood: 'heart', until: now + cfg.purrMs, goal: null, sitAt: null }
}

/** Any real input. Wakes a sleeping cat; keeps it from falling asleep. */
export function activityCat(state: CatState, now: number, cfg: CatConfig = CAT_DEFAULTS): CatState {
  const next = { ...state, lastActivityAt: now }
  if (state.mode === 'sleep') return { ...next, mode: 'stretch', until: now + cfg.stretchMs }
  return next
}

export function dragCat(state: CatState, x: number): CatState {
  return { ...state, mode: 'drag', x: clamp(x, 0, 1), mood: null, until: null, goal: null, sitAt: null }
}

export function dropCat(state: CatState, now: number, rng: Rng, cfg: CatConfig = CAT_DEFAULTS): CatState {
  if (state.mode !== 'drag') return state
  return { ...state, mode: 'sit', until: now + between(rng, cfg.sitMinMs, cfg.sitMaxMs) }
}

export type CatWake = { kind: 'frames' } | { kind: 'at'; at: number } | { kind: 'never' }

/** When the machine next needs a tick. The component keeps exactly one timer for this. */
export function nextWake(state: CatState, cfg: CatConfig = CAT_DEFAULTS): CatWake {
  if (isMoving(state)) return { kind: 'frames' }
  if (state.mode === 'away') return { kind: 'at', at: Math.min(state.nextVisitAt, state.lastActivityAt + cfg.sleepAfterMs) }
  if (state.until !== null) return { kind: 'at', at: state.until }
  return { kind: 'never' }
}

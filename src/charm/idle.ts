// When to show an idle scene, as a pure state machine. Activity only records a
// timestamp; the component wakes once at `nextIdleCheck` instead of resetting
// a timer on every mouse move.

export interface IdleState {
  lastActivityAt: number
  showing: boolean
  thresholdMs: number
}

export interface IdleContext {
  /** An agent is producing output or a headless run is alive. */
  busy: boolean
  /** A dialog is open. */
  modalOpen: boolean
  /** The document is hidden. */
  hidden: boolean
}

export function createIdle(now: number, thresholdMs: number): IdleState {
  return { lastActivityAt: now, showing: false, thresholdMs }
}

export function setThreshold(state: IdleState, thresholdMs: number): IdleState {
  return state.thresholdMs === thresholdMs ? state : { ...state, thresholdMs }
}

/** Input arrived. Returns the new state and whether a scene was just dismissed. */
export function idleActivity(state: IdleState, now: number): { state: IdleState; dismissed: boolean } {
  return { state: { ...state, lastActivityAt: now, showing: false }, dismissed: state.showing }
}

/** Check the clock. Shows the scene when the user has been away long enough and nothing blocks it. */
export function idleTick(state: IdleState, now: number, context: IdleContext): IdleState {
  if (state.showing) {
    // Something started while the scene was up: get out of the way.
    return context.busy || context.modalOpen || context.hidden ? { ...state, showing: false, lastActivityAt: now } : state
  }
  if (context.busy || context.modalOpen || context.hidden) return state
  if (now - state.lastActivityAt >= state.thresholdMs) return { ...state, showing: true }
  return state
}

/** When to look again, or null when nothing is pending (a scene is showing). */
export function nextIdleCheck(state: IdleState, now: number, context: IdleContext): number | null {
  if (state.showing) return null
  const due = state.lastActivityAt + state.thresholdMs
  // Blocked by busy work or a dialog: look again in a few seconds, never sooner.
  if (context.busy || context.modalOpen || context.hidden) return Math.max(due, now) + 5000
  return Math.max(due, now)
}

/** Whether an event is a keystroke or pointer use that dismisses the scene. */
export function dismissesIdle(type: string, movedPx = Infinity): boolean {
  if (type === 'pointermove' || type === 'mousemove') return movedPx >= 3
  return type === 'keydown' || type === 'pointerdown' || type === 'mousedown' || type === 'wheel' || type === 'touchstart'
}

export interface Region { left: number; top: number; width: number; height: number }

const MIN_REGION_W = 240
const MIN_REGION_H = 120

/**
 * Where an idle scene may go. `full`: the whole window (null). `empty`: never
 * over the focused pane: the biggest free band around it, else the biggest
 * pane that is not focused, else 'none' (the scene is not drawn at all).
 * With no focused pane (the Designer, say) the whole window is free.
 */
export function pickRegion(area: 'full' | 'empty', windowSize: { width: number; height: number }, focused: Region | null, others: readonly Region[]): Region | null | 'none' {
  if (area === 'full' || !focused || focused.width <= 0 || focused.height <= 0) return null
  const { width: W, height: H } = windowSize
  const right = focused.left + focused.width, bottom = focused.top + focused.height
  const bands: Region[] = [
    { left: 0, top: 0, width: Math.max(0, focused.left), height: H },
    { left: right, top: 0, width: Math.max(0, W - right), height: H },
    { left: 0, top: 0, width: W, height: Math.max(0, focused.top) },
    { left: 0, top: bottom, width: W, height: Math.max(0, H - bottom) },
  ]
  const roomy = (region: Region) => region.width >= MIN_REGION_W && region.height >= MIN_REGION_H
  const biggest = (regions: readonly Region[]) => regions.filter(roomy).sort((a, b) => b.width * b.height - a.width * a.height)[0]
  return biggest(bands) ?? biggest(others.filter(region => region.width > 0 && region.height > 0)) ?? 'none'
}

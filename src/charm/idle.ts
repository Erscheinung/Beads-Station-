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

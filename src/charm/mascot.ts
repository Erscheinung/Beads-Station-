// The status-bar face: a few ASCII characters that show what the focused
// pane's agent is doing. Derivation is pure; the component only schedules.

import type { PaneUsage } from '../state/paneUsage'
import type { PaneEvent } from '../state/charmSignals'

export type MascotMood = 'idle' | 'working' | 'waiting' | 'done' | 'error' | 'asleep'

export const WORKING_WINDOW_MS = 2500
export const DONE_FACE_MS = 45_000
export const ERROR_FACE_MS = 90_000
export const WORKING_FRAMES = ['(o.o)/', '(o.o)-', '(o.o)\\'] as const
export const WORKING_FRAME_MS = 320

export interface MascotInput {
  /** The focused pane runs a known agent (a usage reading exists for it). */
  hasAgent: boolean
  /** performance.now() of the pane's last output, 0 if none. */
  lastOutputAt: number
  /** performance.now() of the user's last input, 0 if none. */
  lastInputAt: number
  event: PaneEvent | null
  usage: Pick<PaneUsage, 'fiveHour' | 'weekly'> | null
  /** performance.now(). */
  now: number
  /** Date.now(), compared with `event.at`. */
  wallNow: number
}

export interface MascotView {
  mood: MascotMood
  face: string
  tip: string
  /** Seconds until the limit resets, when asleep because of one. */
  resetInSeconds: number | null
}

/** A window counts as full when it reports 100% and has not yet reset. */
export function limitedWindow(usage: MascotInput['usage'], nowSeconds: number): { resetsAt: number } | null {
  if (!usage) return null
  let latest: number | null = null
  for (const window of [usage.fiveHour, usage.weekly]) {
    if (window && window.usedPercent >= 100 && window.resetsAt > nowSeconds) latest = Math.max(latest ?? 0, window.resetsAt)
  }
  return latest === null ? null : { resetsAt: latest }
}

export function countdown(seconds: number): string {
  const total = Math.max(0, Math.round(seconds))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  if (hours > 0) return `${hours}h ${String(minutes).padStart(2, '0')}m`
  if (minutes > 0) return `${minutes}m`
  return `${total}s`
}

export function deriveMascot(input: MascotInput): MascotView {
  const limit = limitedWindow(input.usage, input.wallNow / 1000)
  if (limit) {
    const left = limit.resetsAt - input.wallNow / 1000
    return { mood: 'asleep', face: `(-.-)zZ ${countdown(left)}`, tip: `Rate limit reached. The agent is asleep until it resets in about ${countdown(left)}.`, resetInSeconds: left }
  }
  const event = input.event
  // An event only speaks until the user has acted since it happened.
  const eventStillNew = event !== null && input.lastInputAt < input.now - (input.wallNow - event.at)
  if (event && eventStillNew) {
    const age = input.wallNow - event.at
    if (event.kind === 'waiting') return { mood: 'waiting', face: '(o.o)?', tip: 'The agent is waiting for you: a question or a permission.', resetInSeconds: null }
    if (event.kind === 'error' && age < ERROR_FACE_MS) return { mood: 'error', face: '(x.x)', tip: 'The agent reported an error.', resetInSeconds: null }
    if (event.kind === 'done' && age < DONE_FACE_MS) return { mood: 'done', face: '(^.^)', tip: 'The agent finished its turn.', resetInSeconds: null }
  }
  if (input.hasAgent && input.lastOutputAt > 0 && input.now - input.lastOutputAt < WORKING_WINDOW_MS) {
    return { mood: 'working', face: WORKING_FRAMES[0], tip: 'The agent is working.', resetInSeconds: null }
  }
  return { mood: 'idle', face: '(-.-)', tip: input.hasAgent ? 'The agent is idle.' : 'No agent is running in this pane.', resetInSeconds: null }
}

/** The face for a working animation step. Other moods are static. */
export function faceAtStep(view: MascotView, step: number): string {
  return view.mood === 'working' ? WORKING_FRAMES[step % WORKING_FRAMES.length] : view.face
}

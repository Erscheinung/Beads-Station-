// "Pause at the limit, continue when it resets" (Code-d2o.7 / Code-39c).
//
// Default (safe): at reset time the pane rings and offers "Type continue"
// WITHOUT pressing Enter.
// Opt-in exception (Settings → Sessions → Auto-continue after 5-hour limit
// resets, or explicit per-pane opt-in on the handoff toast): submits the
// configured continue prompt automatically when the window resets, capped at
// `maxTurns` per pane so an unattended loop cannot run away.

import { notifyPane } from '../state/paneNotifications'
import { pasteIntoTerminalSession, runInTerminalSession, hasTerminalSession } from './terminalSessions'
import { pushNoticeToast } from './invokeErrorBoundary'
import { USAGE_PROVIDER_LABEL, type UsageProvider } from '../state/paneUsage'
import { autoContinueConfig } from '../state/sessionPreferences'

export interface ResetScheduleOptions {
  /** Explicit opt-in to submit the continue prompt automatically at reset. */
  autoSubmit?: boolean
  prompt?: string
  maxTurns?: number
}

const timers = new Map<string, number>()
const autoTurnsUsed = new Map<string, number>()
/** Longest wait a timer is set for; a window resets within a week at most. */
const MAX_WAIT_MS = 8 * 24 * 3600 * 1000

/** Milliseconds until `resetsAt` (Unix seconds), or null when it has passed or is too far. Pure, for tests. */
export function waitUntil(resetsAt: number, nowMs = Date.now()): number | null {
  const wait = resetsAt * 1000 - nowMs
  return wait > 0 && wait <= MAX_WAIT_MS ? wait + 5_000 : null
}

/** Remind once at reset, or auto-continue when explicitly opted in and within budget. */
export function remindAtReset(
  paneId: string,
  provider: UsageProvider,
  resetsAt: number,
  options: ResetScheduleOptions = {},
): boolean {
  const wait = waitUntil(resetsAt)
  if (wait === null) return false
  const previous = timers.get(paneId)
  if (previous !== undefined) window.clearTimeout(previous)
  const cfg = autoContinueConfig()
  const autoSubmit = options.autoSubmit ?? cfg.enabled
  const prompt = (options.prompt ?? cfg.prompt).trim() || 'continue'
  const maxTurns = Math.max(1, Math.min(20, options.maxTurns ?? cfg.maxTurns))

  timers.set(paneId, window.setTimeout(() => {
    timers.delete(paneId)
    const label = USAGE_PROVIDER_LABEL[provider]
    const used = autoTurnsUsed.get(paneId) ?? 0
    if (autoSubmit && hasTerminalSession(paneId) && used < maxTurns) {
      const nextTurn = used + 1
      autoTurnsUsed.set(paneId, nextTurn)
      runInTerminalSession(paneId, prompt, true)
      notifyPane(paneId, 'agent', `Auto-continued ${label} after reset (${nextTurn}/${maxTurns})`)
      pushNoticeToast(`Auto-continued ${label} after 5-hour reset (${nextTurn}/${maxTurns}).`)
      return
    }
    const cappedNote = autoSubmit && used >= maxTurns ? ` Auto-continue cap (${maxTurns}) reached.` : ''
    notifyPane(paneId, 'agent', `${label}'s 5-hour window has reset`)
    pushNoticeToast(`${label}'s 5-hour window has reset.${cappedNote}`, hasTerminalSession(paneId)
      ? { label: 'Type “continue”', run: () => { pasteIntoTerminalSession(paneId, prompt) } }
      : undefined)
  }, wait))
  return true
}

export function cancelResetReminder(paneId: string): void {
  const timer = timers.get(paneId)
  if (timer !== undefined) window.clearTimeout(timer)
  timers.delete(paneId)
}

export function resetAutoContinueCount(paneId: string): void {
  autoTurnsUsed.delete(paneId)
}

export function autoContinueCount(paneId: string): number {
  return autoTurnsUsed.get(paneId) ?? 0
}

export function hasResetReminder(paneId: string): boolean {
  return timers.has(paneId)
}

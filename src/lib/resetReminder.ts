// "Pause at the limit, continue when it resets", the safe part of the budget
// loop (Code-d2o.7, Todoist "leverage session limit boundaries").
//
// When a handoff is saved because the 5-hour window is nearly used up, the user
// can ask to be reminded when that window resets. At reset time the pane rings
// and a notice offers "Type continue": one click types the word into the pane
// WITHOUT pressing Enter. Starting or continuing an agent by itself would break
// the rule that agents only act on an explicit action, so this stops there.

import { notifyPane } from '../state/paneNotifications'
import { pasteIntoTerminalSession, hasTerminalSession } from './terminalSessions'
import { pushNoticeToast } from './invokeErrorBoundary'
import { USAGE_PROVIDER_LABEL, type UsageProvider } from '../state/paneUsage'

const timers = new Map<string, number>()
/** Longest wait a timer is set for; a window resets within a week at most. */
const MAX_WAIT_MS = 8 * 24 * 3600 * 1000

/** Milliseconds until `resetsAt` (Unix seconds), or null when it has passed or is too far. Pure, for tests. */
export function waitUntil(resetsAt: number, nowMs = Date.now()): number | null {
  const wait = resetsAt * 1000 - nowMs
  return wait > 0 && wait <= MAX_WAIT_MS ? wait + 5_000 : null
}

/** Remind once, at reset. A second request for the same pane replaces the first. */
export function remindAtReset(paneId: string, provider: UsageProvider, resetsAt: number): boolean {
  const wait = waitUntil(resetsAt)
  if (wait === null) return false
  const previous = timers.get(paneId)
  if (previous !== undefined) window.clearTimeout(previous)
  timers.set(paneId, window.setTimeout(() => {
    timers.delete(paneId)
    const label = USAGE_PROVIDER_LABEL[provider]
    notifyPane(paneId, 'agent', `${label}'s 5-hour window has reset`)
    pushNoticeToast(`${label}'s 5-hour window has reset.`, hasTerminalSession(paneId)
      ? { label: 'Type “continue”', run: () => { pasteIntoTerminalSession(paneId, 'continue') } }
      : undefined)
  }, wait))
  return true
}

export function cancelResetReminder(paneId: string): void {
  const timer = timers.get(paneId)
  if (timer !== undefined) window.clearTimeout(timer)
  timers.delete(paneId)
}

export function hasResetReminder(paneId: string): boolean {
  return timers.has(paneId)
}

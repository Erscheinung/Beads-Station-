// Which waiting panes get an Apple Reminder, when, and what it says (0.2.9).
// Pure: no timers, no IPC. src/state/phoneReminders.ts does the talking.

import type { AgentCli } from '../state/agentHooks'
import type { PaneNotificationSource } from '../state/paneNotifications'
import { classifySoundEvent } from './sounds'

/** Collect panes that start waiting together into one reminder. */
export const GROUP_MS = 10_000
/** At least this long between two reminders. */
export const MIN_GAP_MS = 60_000
const MAX_NAMED = 3
const MAX_WORKSPACE = 40

export interface WaitingPane {
  paneId: string
  workspace: string
  who: 'Claude' | 'Codex' | 'Gemini' | 'command'
  what: 'needs you' | 'finished' | 'failed'
  /** When it started waiting. */
  since: number
}

const AGENT_NAME: Record<AgentCli, 'Claude' | 'Codex' | 'Gemini'> = { claude: 'Claude', codex: 'Codex', gemini: 'Gemini' }

/**
 * Who is waiting and for what, or null when this pane gets no reminder.
 * The terminal's message only picks between fixed words. It is never copied: it
 * can hold a command, a file name or a secret.
 */
export function describeWaiting(
  source: PaneNotificationSource, message: string, agent: AgentCli | null, claudeIncluded: boolean,
): Pick<WaitingPane, 'who' | 'what'> | null {
  if (source === 'command') return { who: 'command', what: /failed/i.test(message) ? 'failed' : 'finished' }
  if (!agent || (agent === 'claude' && !claudeIncluded)) return null
  return { who: AGENT_NAME[agent], what: classifySoundEvent(source, message) === 'waiting' ? 'needs you' : 'finished' }
}

/** A folder name as one short line. */
export function workspaceLabel(name: string | null): string {
  const line = (name ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim()
  if (!line) return 'Beads Station'
  return line.length > MAX_WORKSPACE ? `${line.slice(0, MAX_WORKSPACE - 1)}…` : line
}

export function reminderTitle(panes: readonly WaitingPane[]): string {
  if (panes.length === 1) {
    const [{ workspace, who, what }] = panes
    if (who === 'command') return `${workspace}: a long command ${what}`
    return what === 'needs you' ? `${workspace}: ${who} needs you` : `${workspace}: ${who} finished and is waiting`
  }
  const named = panes.slice(0, MAX_NAMED).map(pane => `${pane.workspace} (${pane.who})`)
  const more = panes.length - named.length
  return `${panes.length} panes are waiting: ${named.join(', ')}${more > 0 ? ` and ${more} more` : ''}`
}

export const REMINDER_NOTE = 'Open Beads Station on your Mac to answer. This is only an alert: completing it does not approve anything.'

export interface PlanInput {
  waiting: readonly WaitingPane[]
  /** Panes that already have an open reminder, or whose reminder failed. */
  handled: ReadonlySet<string>
  away: boolean
  now: number
  delayMs: number
  /** When the last reminder was sent; -Infinity for never. */
  lastSentAt: number
}
export type Plan = { kind: 'idle' } | { kind: 'wait'; ms: number } | { kind: 'send'; panes: WaitingPane[] }

/** Send now, look again later, or nothing to do. */
export function planReminder({ waiting, handled, away, now, delayMs, lastSentAt }: PlanInput): Plan {
  if (!away) return { kind: 'idle' }
  const fresh = waiting.filter(pane => !handled.has(pane.paneId))
  if (fresh.length === 0) return { kind: 'idle' }
  const firstDue = Math.min(...fresh.map(pane => pane.since)) + delayMs
  const sendAt = Math.max(firstDue + GROUP_MS, lastSentAt + MIN_GAP_MS)
  if (now < sendAt) return { kind: 'wait', ms: sendAt - now }
  return { kind: 'send', panes: fresh.filter(pane => now >= pane.since + delayMs) }
}

/** A reminder we made and have not completed yet. */
export interface OpenReminder { id: string; paneIds: string[] }

/** Split into reminders whose panes have all been seen to, and the rest. */
export function settleReminders(open: readonly OpenReminder[], waitingIds: ReadonlySet<string>): { done: OpenReminder[]; open: OpenReminder[] } {
  const stillOpen = (reminder: OpenReminder) => reminder.paneIds.some(id => waitingIds.has(id))
  return { done: open.filter(reminder => !stillOpen(reminder)), open: open.filter(stillOpen) }
}

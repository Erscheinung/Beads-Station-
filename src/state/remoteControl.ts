// "Claude on my phone" (0.2.9): adds Claude Code's own --remote-control to the
// sessions Beads Station starts, resumes or forks. Pushes and approvals then
// happen in the Claude phone app; nothing here runs a server or approves.
//
// An older `claude` stops with an error on an unknown flag, so the flag is only
// added once the installed one has said it knows it (remote_control.rs). Any
// other answer means Claude starts normally and Settings says why.

import { useSyncExternalStore } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { getNotificationPreferences, subscribeNotificationPreferences } from './notificationPreferences'
import { agentLaunchCommand } from './sessionPreferences'

export const REMOTE_CONTROL_FLAG = '--remote-control'

export type RemoteControlVerdict = 'ready' | 'missing' | 'too-old' | 'signed-out' | 'wrong-login' | 'gateway' | 'turned-off' | 'unknown'

export interface RemoteControlState {
  status: 'unchecked' | 'checking' | RemoteControlVerdict
  version: string | null
  /** The command word this answer is about. A different command needs a new check. */
  command: string
  /** The command is an alias that already carries the flag. */
  aliasHasFlag: boolean
}

/** What Settings says for each answer. */
export const REMOTE_CONTROL_MESSAGE: Record<RemoteControlState['status'], string> = {
  unchecked: 'Not checked yet for this Claude Code command. Until then Claude starts normally.',
  checking: 'Checking your Claude Code…',
  ready: 'Ready. The next Claude session you start or resume here can be reached from your phone.',
  missing: 'Your shell does not know this Claude Code command. Check it under Sessions.',
  'too-old': 'This Claude Code is too old (2.1.181 or later is needed). Update it, then check again. Until then Claude starts normally.',
  'signed-out': 'Claude Code is signed out. Run /login in Claude, then check again.',
  'wrong-login': 'Remote Control needs a claude.ai login, not an API key, a token or a cloud provider. Claude starts normally.',
  gateway: 'Remote Control does not work through a gateway (ANTHROPIC_BASE_URL is set). Claude starts normally.',
  'turned-off': 'Remote Control is turned off by a Claude Code setting or environment variable. Claude starts normally.',
  unknown: 'Could not check your Claude Code. Claude starts normally.',
}

/** Does this command line already ask for Remote Control? */
export function hasRemoteControlFlag(command: string): boolean {
  return /(^|\s)(--remote-control|--rc)(=|\s|$)/.test(command)
}

/** The program word of a command line, after any `NAME=value` in front of it. */
export function commandWord(command: string): string {
  return command.trim().split(/\s+/).find(word => !/^[A-Za-z_]\w*=/.test(word)) ?? ''
}

// The last clear yes, so the first session after a launch does not have to wait
// for the check. Machine-specific, so it is not in the durable settings.
const CACHE_KEY = 'beads-station.remote-control-ready'

function cached(): RemoteControlState {
  const command = commandWord(agentLaunchCommand('claude'))
  try {
    const saved = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null') as Partial<RemoteControlState> | null
    if (saved?.command === command) return { status: 'ready', version: typeof saved.version === 'string' ? saved.version : null, command, aliasHasFlag: saved.aliasHasFlag === true }
  } catch { /* optional storage */ }
  return { status: 'unchecked', version: null, command, aliasHasFlag: false }
}

let state = cached()
const listeners = new Set<() => void>()
function set(next: RemoteControlState): void {
  state = next
  try {
    if (next.status === 'ready') localStorage.setItem(CACHE_KEY, JSON.stringify(next))
    else if (next.status !== 'checking') localStorage.removeItem(CACHE_KEY)
  } catch { /* optional storage */ }
  listeners.forEach(listener => listener())
}

export function useRemoteControl(): RemoteControlState {
  return useSyncExternalStore(listener => { listeners.add(listener); return () => { listeners.delete(listener) } }, () => state, () => state)
}

/** Ask the installed Claude Code. Starts no session and no model turn. */
export async function checkRemoteControl(): Promise<void> {
  const command = commandWord(agentLaunchCommand('claude'))
  const before = state
  // A known yes keeps working while it is checked again.
  if (before.status !== 'ready' || before.command !== command) set({ status: 'checking', version: null, command, aliasHasFlag: false })
  let next: RemoteControlState = { status: 'unknown', version: null, command, aliasHasFlag: false }
  try {
    const answer = await invoke<{ verdict: RemoteControlVerdict; version: string | null; expansion: string | null } | null>('remote_control_probe', { command })
    if (answer && answer.verdict in REMOTE_CONTROL_MESSAGE) next = { status: answer.verdict, version: answer.version ?? null, command, aliasHasFlag: hasRemoteControlFlag(answer.expansion ?? '') }
  } catch { /* a shell that did not answer: unknown */ }
  // The command was changed meanwhile: this answer is about the old one.
  if (state.command === command) set(next)
}

/** The user's Claude command, with the flag when it is wanted, known to work and not there yet. */
export function withRemoteControl(command: string): string {
  if (!getNotificationPreferences().phoneClaude) return command
  if (state.status !== 'ready' || state.command !== commandWord(command)) return command
  if (state.aliasHasFlag || hasRemoteControlFlag(command)) return command
  return `${command} ${REMOTE_CONTROL_FLAG}`
}

let wasOn = false
function onPreferences(): void {
  const on = getNotificationPreferences().phoneClaude
  if (on && !wasOn) void checkRemoteControl()
  wasOn = on
}

let installed = false
/** Check when the switch goes on, and once at launch while it is on. */
export function installRemoteControl(): void {
  if (installed) return
  installed = true
  subscribeNotificationPreferences(onPreferences)
  onPreferences()
}

export function __setRemoteControlForTest(next: Partial<RemoteControlState>): void { state = { ...state, ...next }; listeners.forEach(listener => listener()) }

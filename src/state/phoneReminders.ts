// Apple Reminders alerts (0.2.9, experimental, macOS): connects waiting panes
// and the away state to src-tauri/src/reminders.rs. The rules are in
// src/lib/phoneReminderPlan.ts.
//
// Alerts only. The app never reads a reminder back, so completing one on the
// phone cannot approve anything. With the setting off: no timer and no call.
//
// TODO(you): a reminder left open when the app quits is completed at the next
// launch; completing it during quit would have to wait for Reminders.

import { useSyncExternalStore } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { describeWaiting, planReminder, reminderTitle, REMINDER_NOTE, settleReminders, workspaceLabel, type OpenReminder, type WaitingPane } from '../lib/phoneReminderPlan'
import { getNotificationPreferences, setNotificationPreferences, subscribeNotificationPreferences } from './notificationPreferences'
import { getPaneNotifications, paneWorkspaceName, subscribePaneNotifications } from './paneNotifications'
import { isAway, isMacPlatform, subscribePresence } from './presence'
import { locatePane } from './termPanes'

// Ids of our own reminders, kept so a restart can still complete them. Runtime
// state, not a setting: it is not in the durable settings file.
const OPEN_KEY = 'beads-station.phone-reminders-open'

function loadOpen(): OpenReminder[] {
  try {
    const saved = JSON.parse(localStorage.getItem(OPEN_KEY) || '[]') as unknown
    if (!Array.isArray(saved)) return []
    // Pane ids are from the last run, so none of them is waiting now.
    return saved.filter((id): id is string => typeof id === 'string').map(id => ({ id, paneIds: [] }))
  } catch { return [] }
}

let open: OpenReminder[] = []
let failedPanes = new Set<string>()
let since = new Map<string, number>()
let lastSentAt = -Infinity
let sending = false
let timer: ReturnType<typeof setTimeout> | null = null

// ---- what Settings shows ------------------------------------------------

export interface ReminderNotice { tone: 'ok' | 'problem'; text: string }
let notice: ReminderNotice | null = null
const noticeListeners = new Set<() => void>()
function setNotice(next: ReminderNotice | null): void { notice = next; noticeListeners.forEach(listener => listener()) }
export function useReminderNotice(): ReminderNotice | null {
  return useSyncExternalStore(listener => { noticeListeners.add(listener); return () => { noticeListeners.delete(listener) } }, () => notice, () => notice)
}

function describeError(error: unknown): string {
  const failure = error as { denied?: boolean; message?: string } | null
  if (failure?.denied) return 'macOS did not allow Beads Station to use Reminders. Allow it under System Settings → Privacy & Security → Automation (and Reminders, if it is listed there), then turn this on again.'
  return `Reminders did not work: ${failure?.message ?? String(error)}`
}

// ---- the loop -----------------------------------------------------------

function saveOpen(): void {
  try {
    if (open.length) localStorage.setItem(OPEN_KEY, JSON.stringify(open.map(reminder => reminder.id)))
    else localStorage.removeItem(OPEN_KEY)
  } catch { /* optional storage */ }
}

function complete(done: readonly OpenReminder[]): void {
  if (done.length === 0) return
  saveOpen()
  void invoke('reminders_complete', { ids: done.map(reminder => reminder.id) }).catch(() => { /* the user can tick it off */ })
}

function waitingPanes(): WaitingPane[] {
  const { phoneClaude } = getNotificationPreferences()
  const notifications = getPaneNotifications()
  // A pane that notifies again has been waiting since the first time.
  since = new Map([...notifications.values()].map(({ paneId, at }) => [paneId, since.get(paneId) ?? at]))
  failedPanes = new Set([...failedPanes].filter(id => notifications.has(id)))
  return [...notifications.values()].flatMap(({ paneId, source, message }) => {
    const description = describeWaiting(source, message, locatePane(paneId)?.agentCli ?? null, !phoneClaude)
    return description ? [{ paneId, workspace: workspaceLabel(paneWorkspaceName(paneId)), since: since.get(paneId)!, ...description }] : []
  })
}

function sync(): void {
  if (timer !== null) { clearTimeout(timer); timer = null }
  const { phoneReminders, phoneReminderDelaySeconds } = getNotificationPreferences()
  if (!phoneReminders) {
    // Switched off: tidy up what is still open, then stay silent.
    const done = open
    open = []
    since.clear()
    failedPanes.clear()
    complete(done)
    return
  }
  const waiting = waitingPanes()
  const settled = settleReminders(open, new Set(getPaneNotifications().keys()))
  open = settled.open
  complete(settled.done)
  if (sending) return
  const plan = planReminder({
    waiting,
    handled: new Set([...failedPanes, ...open.flatMap(reminder => reminder.paneIds)]),
    away: isAway(),
    now: Date.now(),
    delayMs: phoneReminderDelaySeconds * 1000,
    lastSentAt,
  })
  if (plan.kind === 'wait') timer = setTimeout(sync, plan.ms)
  if (plan.kind === 'send') void send(plan.panes)
}

async function send(panes: readonly WaitingPane[]): Promise<void> {
  sending = true
  lastSentAt = Date.now()
  const paneIds = panes.map(pane => pane.paneId)
  try {
    const id = await invoke<string>('reminders_create', { title: reminderTitle(panes), note: REMINDER_NOTE })
    open = [...open, { id, paneIds }]
    saveOpen()
  } catch (error) {
    // Once per wait: a broken Reminders must not be asked again every minute.
    paneIds.forEach(id => failedPanes.add(id))
    setNotice({ tone: 'problem', text: describeError(error) })
  } finally {
    sending = false
    // The pane may have been answered, or the setting turned off, meanwhile.
    sync()
  }
}

// ---- Settings actions ---------------------------------------------------

/** Turning it on is what makes macOS ask for permission. It stays off when refused. */
export async function setPhoneReminders(on: boolean): Promise<void> {
  setNotice(null)
  if (!on) { setNotificationPreferences({ phoneReminders: false }); return }
  try {
    await invoke('reminders_prepare')
    setNotificationPreferences({ phoneReminders: true })
  } catch (error) {
    setNotice({ tone: 'problem', text: describeError(error) })
  }
}

export async function sendTestReminder(): Promise<void> {
  setNotice(null)
  try {
    await invoke('reminders_create', { title: 'Beads Station: test alert', note: 'Your phone gets alerts like this one. You can tick it off.' })
    setNotice({ tone: 'ok', text: 'Sent to the "Beads Station" list. iCloud can take a minute or more to show it on your phone.' })
  } catch (error) {
    setNotice({ tone: 'problem', text: describeError(error) })
  }
}

let installed = false
export function installPhoneReminders(): void {
  if (installed || !isMacPlatform()) return
  installed = true
  if (getNotificationPreferences().phoneReminders) open = loadOpen()
  subscribeNotificationPreferences(sync)
  subscribePaneNotifications(sync)
  subscribePresence(sync)
  sync()
}

export function __resetPhoneRemindersForTest(): void {
  if (timer !== null) clearTimeout(timer)
  open = []; failedPanes = new Set(); since = new Map(); lastSentAt = -Infinity; sending = false; timer = null; notice = null
}

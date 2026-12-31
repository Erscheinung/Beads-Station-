// Pane notifications: which terminal or agent panes are waiting for the user.
//
// A pane notifies when it is not the one being looked at and something says
// "done" or "needs you": a terminal bell, an OSC 9/99/777 notification, an
// agent pane finishing a turn, or (optionally) a background terminal going
// quiet after sustained output. The mark stays until the pane is attended.
// Nothing here starts a process or a model turn.

import { useSyncExternalStore } from 'react'
import { allAgentBridges, locatePane, paneForAgentBridge, revealPane, subscribeTermPanes } from './termPanes'
import { getNotificationPreferences, subscribeNotificationPreferences } from './notificationPreferences'
import { getClaudeStatus, subscribeClaudeStatus, type ClaudeStatus } from './claudeStatus'
import { getSkin, setSkin, subscribeSkin } from './skin'
import { setFocused } from './vim'
import { sendSystemNotification } from '../lib/systemNotifications'
import { classifySoundEvent, requestSound } from '../lib/sounds'
import { noteAgentEvent } from './charmSignals'
import { isAway, subscribePresence } from './presence'

// 'command': a long command ended (OSC 133), told apart from text a program sent.
export type PaneNotificationSource = 'bell' | 'osc' | 'command' | 'quiet' | 'agent'

export interface PaneNotification {
  paneId: string
  source: PaneNotificationSource
  message: string
  at: number
}

const MESSAGE_LIMIT = 200
const DEFAULT_MESSAGE: Record<PaneNotificationSource, string> = {
  bell: 'Terminal bell',
  osc: 'Needs attention',
  command: 'Command finished',
  quiet: 'Finished working',
  agent: 'Agent is waiting for you',
}

let notifications: ReadonlyMap<string, PaneNotification> = new Map()
const listeners = new Set<() => void>()

function emit(): void {
  listeners.forEach(listener => listener())
  syncDockBadge()
}

export function subscribePaneNotifications(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

function getSnapshot(): ReadonlyMap<string, PaneNotification> {
  return notifications
}

export function usePaneNotifications(): ReadonlyMap<string, PaneNotification> {
  return useSyncExternalStore(subscribePaneNotifications, getSnapshot, getSnapshot)
}

export function getPaneNotifications(): ReadonlyMap<string, PaneNotification> {
  return notifications
}

/** The user is looking at this pane: selected, visible, and the window is focused. */
function isAttended(paneId: string): boolean {
  const location = locatePane(paneId)
  if (!location?.active) return false
  if (getSkin() !== 'terminal') return false
  // The window keeps its focus behind a locked screen (only known while a Phone setting is on).
  if (isAway()) return false
  return typeof document === 'undefined' || document.hasFocus()
}

export function notifyPane(paneId: string, source: PaneNotificationSource, message = ''): void {
  const preferences = getNotificationPreferences()
  if (source === 'quiet' && !preferences.notifyOnQuiet) return
  if (!locatePane(paneId)) return
  // Sounds have their own switches and their own "am I looking" rule; they do
  // not depend on the ring being enabled.
  const soundEvent = classifySoundEvent(source, message)
  requestSound(paneId, soundEvent, isAttended(paneId))
  // The status-bar face and the cat react to this even for the pane being watched.
  if (soundEvent !== 'subagent') noteAgentEvent(paneId, soundEvent === 'waiting' ? 'waiting' : /error/i.test(message) ? 'error' : 'done')
  // A subagent finishing is only worth a sound, not a ring on the pane.
  if (soundEvent === 'subagent' || !preferences.enabled) return
  const text = (message.trim() || DEFAULT_MESSAGE[source]).slice(0, MESSAGE_LIMIT)
  const notification: PaneNotification = { paneId, source, message: text, at: Date.now() }
  if (isAttended(paneId)) {
    if (preferences.phoneReminders) seenOnScreen.set(paneId, notification)
    return
  }
  wake(paneId) // Newer than whatever was snoozed.
  const next = new Map(notifications)
  next.set(paneId, notification)
  notifications = next
  emit()
  // In the background the ring cannot be seen; Notification Center can.
  if (preferences.systemNotifications && typeof document !== 'undefined' && !document.hasFocus()) {
    sendSystemNotification(systemNotificationTitle(paneId), text)
  }
  if (preferences.autoSwitch) scheduleAutoSwitch(paneId)
}

// ---- on screen, but was anyone there? -----------------------------------
//
// A pane that asks while it is the one on screen gets no ring. If the user had
// already walked off, that question would be lost. So while Reminders alerts are
// on it is remembered until the next key or click, and becomes a normal
// notification when the user turns out to be away.

const seenOnScreen = new Map<string, PaneNotification>()

function onPresenceChange(): void {
  if (!isAway()) { seenOnScreen.clear(); sweep(); return }
  if (seenOnScreen.size === 0) return
  const next = new Map(notifications)
  for (const [paneId, notification] of seenOnScreen) if (locatePane(paneId) && !next.has(paneId)) next.set(paneId, notification)
  seenOnScreen.clear()
  notifications = next
  emit()
}

let workspaceName: (projectId: string) => string | null = () => null
/** The project store registers its names here; importing it would be a cycle. */
export function setWorkspaceNameLookup(lookup: (projectId: string) => string | null): void {
  workspaceName = lookup
}
/** The workspace a pane belongs to, by name. */
export function paneWorkspaceName(paneId: string): string | null {
  const location = locatePane(paneId)
  return location ? workspaceName(location.projectId) : null
}
function systemNotificationTitle(paneId: string): string {
  const name = paneWorkspaceName(paneId)
  return name ? `Beads Station · ${name}` : 'Beads Station'
}

export function clearPaneNotification(paneId: string): void {
  const gone = notifications.get(paneId)
  if (!gone) return
  remember(gone)
  const next = new Map(notifications)
  next.delete(paneId)
  notifications = next
  emit()
}

/** Clear everything, or with `tone` only that kind ("clear what is finished"). */
export function clearAllPaneNotifications(tone?: NotificationTone): void {
  if (!tone) for (const paneId of [...snoozes.keys()]) wake(paneId)
  const next = new Map(notifications)
  for (const [paneId, notification] of notifications) {
    if (tone && notificationTone(notification) !== tone) continue
    remember(notification)
    next.delete(paneId)
  }
  if (next.size === notifications.size) return
  notifications = next
  emit()
}

/** What a notification wants from you: an answer, a look at an error, or nothing. */
export type NotificationTone = 'asks' | 'failed' | 'done'
export function notificationTone({ source, message }: Pick<PaneNotification, 'source' | 'message'>): NotificationTone {
  if (/\berror|\bfailed\b|exit(ed)? (code |status )?[1-9]/i.test(message)) return 'failed'
  if (source === 'command') return 'done'
  return classifySoundEvent(source, message) === 'waiting' ? 'asks' : 'done'
}

// ---- earlier and snoozed --------------------------------------------------

const EARLIER_LIMIT = 12
let earlier: readonly PaneNotification[] = []
function remember(notification: PaneNotification): void {
  earlier = [notification, ...earlier.filter(old => old.paneId !== notification.paneId || old.at !== notification.at)].slice(0, EARLIER_LIMIT)
}
/** The last few you have already seen or dismissed, newest first. In memory only. */
export function earlierPaneNotifications(): readonly PaneNotification[] { return earlier }

const snoozes = new Map<string, ReturnType<typeof setTimeout>>()
/** Take a pane off the list and ring again later, unless you have been there meanwhile. */
export function snoozePaneNotification(paneId: string, ms: number): void {
  const notification = notifications.get(paneId)
  if (!notification) return
  const next = new Map(notifications)
  next.delete(paneId)
  notifications = next
  clearTimeout(snoozes.get(paneId))
  snoozes.set(paneId, setTimeout(() => {
    snoozes.delete(paneId)
    if (!locatePane(paneId) || isAttended(paneId) || notifications.has(paneId)) return
    notifications = new Map(notifications).set(paneId, { ...notification, at: Date.now() })
    emit()
  }, ms))
  emit()
}
function wake(paneId: string): void {
  clearTimeout(snoozes.get(paneId))
  snoozes.delete(paneId)
}

/** Workspaces that contain at least one notifying pane. */
export function notifiedWorkspaceIds(current: ReadonlyMap<string, PaneNotification> = notifications): Set<string> {
  const ids = new Set<string>()
  for (const paneId of current.keys()) {
    const location = locatePane(paneId)
    if (location) ids.add(location.projectId)
  }
  return ids
}

export function latestPaneNotification(): PaneNotification | null {
  let latest: PaneNotification | null = null
  for (const notification of notifications.values()) {
    if (!latest || notification.at >= latest.at) latest = notification
  }
  return latest
}

/** Bring a pane to the front: its workspace, its tab, and keyboard focus. */
export function showPane(paneId: string): boolean {
  if (!locatePane(paneId)) return false
  setSkin('terminal')
  const workspaceId = revealPane(paneId)
  if (workspaceId !== null) window.dispatchEvent(new CustomEvent('workspace:activate', { detail: { id: workspaceId } }))
  setFocused('terminal')
  wake(paneId)
  clearPaneNotification(paneId)
  return true
}

export function jumpToLatestPaneNotification(): boolean {
  const latest = latestPaneNotification()
  return latest ? showPane(latest.paneId) : false
}

// ---- attendance sweep ---------------------------------------------------

function sweep(): void {
  for (const paneId of snoozes.keys()) if (isAttended(paneId)) wake(paneId)
  if (notifications.size === 0) return
  let next: Map<string, PaneNotification> | null = null
  for (const paneId of notifications.keys()) {
    if (locatePane(paneId) && !isAttended(paneId)) continue
    remember(notifications.get(paneId)!)
    next ??= new Map(notifications)
    next.delete(paneId)
  }
  if (next) { notifications = next; emit() }
}

// ---- auto-switch --------------------------------------------------------
//
// Moving keyboard focus while the user is typing would send their keystrokes
// to another shell or agent, so the switch waits for a pause and for any open
// dialog to close.

const TYPING_PAUSE_MS = 1500
const AUTO_SWITCH_RETRY_MS = 500
const AUTO_SWITCH_MAX_TRIES = 60
let lastKeyAt = 0

function scheduleAutoSwitch(paneId: string, tries = 0): void {
  if (!notifications.has(paneId) || !getNotificationPreferences().autoSwitch) return
  const typing = performance.now() - lastKeyAt < TYPING_PAUSE_MS
  const dialogOpen = typeof document !== 'undefined' && document.querySelector('dialog[open], [role="dialog"]') !== null
  if (typing || dialogOpen) {
    if (tries < AUTO_SWITCH_MAX_TRIES) setTimeout(() => scheduleAutoSwitch(paneId, tries + 1), AUTO_SWITCH_RETRY_MS)
    return
  }
  showPane(paneId)
}

// ---- dock badge ---------------------------------------------------------

let badgeShown = 0
function syncDockBadge(): void {
  const count = getNotificationPreferences().dockBadge ? notifications.size : 0
  if (count === badgeShown) return
  badgeShown = count
  void import('@tauri-apps/api/window')
    .then(api => api.getCurrentWindow().setBadgeCount(count > 0 ? count : undefined))
    .catch(() => { /* browser harness or a platform without a badge */ })
}

// ---- agent panes --------------------------------------------------------
//
// Agent panes in hidden tabs and workspaces have no mounted view, so their
// status is watched here for as long as the pane exists.

const agentWatch = new Map<string, { status: ClaudeStatus; release: () => void }>()

function syncAgentWatch(): void {
  const live = new Set(allAgentBridges())
  for (const [bridgeId, watch] of agentWatch) {
    if (live.has(bridgeId)) continue
    watch.release()
    agentWatch.delete(bridgeId)
  }
  for (const bridgeId of live) {
    if (agentWatch.has(bridgeId)) continue
    const watch = { status: 'idle' as ClaudeStatus, release: () => {} }
    agentWatch.set(bridgeId, watch)
    watch.release = subscribeClaudeStatus(bridgeId, () => {
      const previous = watch.status
      watch.status = getClaudeStatus(bridgeId)
      if (previous !== 'running' || watch.status === 'running' || watch.status === 'idle') return
      const paneId = paneForAgentBridge(bridgeId)
      if (paneId) notifyPane(paneId, 'agent', watch.status === 'error' ? 'Agent reported an error' : '')
    })
    watch.status = getClaudeStatus(bridgeId)
  }
}

if (typeof window !== 'undefined') {
  // A failure here must never break the pane store that is notifying us.
  subscribeTermPanes(() => {
    try { sweep(); syncAgentWatch() } catch { /* status channel unavailable */ }
  })
  subscribeNotificationPreferences(() => {
    if (!getNotificationPreferences().enabled) clearAllPaneNotifications()
    syncDockBadge()
  })
  subscribeSkin(sweep)
  window.addEventListener('focus', sweep)
  window.addEventListener('keydown', () => { lastKeyAt = performance.now(); seenOnScreen.clear() }, true)
  window.addEventListener('pointerdown', () => { seenOnScreen.clear() }, true)
  subscribePresence(onPresenceChange)
  try { syncAgentWatch() } catch { /* status channel unavailable */ }
}

export function __resetPaneNotificationsForTest(): void {
  seenOnScreen.clear()
  for (const paneId of [...snoozes.keys()]) wake(paneId)
  earlier = []
  notifications = new Map()
  lastKeyAt = 0
  badgeShown = 0
}

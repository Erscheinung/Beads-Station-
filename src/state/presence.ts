// Is the user away from the Mac? (0.2.9, src-tauri/src/presence.rs)
//
// Rust watches the lock screen and the idle time, and only while a Phone
// setting is on. This file tells it when to start and stop, and keeps the
// answer for the Away chip, pane notifications and Reminders alerts.
// With both settings off nothing is asked and `isAway()` is always false.

import { useSyncExternalStore } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { safeListen } from '../lib/listenerRegistry'
import { getNotificationPreferences, subscribeNotificationPreferences, type NotificationPreferences } from './notificationPreferences'

/** Away detection and Apple Reminders exist on macOS only. */
export const isMacPlatform = (): boolean => typeof navigator !== 'undefined' && /Mac/.test(navigator.platform)

let away = false
const listeners = new Set<() => void>()

export function isAway(): boolean { return away }
export function subscribePresence(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
export function useAway(): boolean {
  return useSyncExternalStore(subscribePresence, isAway, isAway)
}

function setAway(next: boolean): void {
  if (next === away) return
  away = next
  listeners.forEach(listener => listener())
}

export interface PresenceRequest { watching: boolean; marker: boolean; keepPage: boolean; idleMinutes: number }

/** What Rust should be doing for these settings. */
export function presenceRequest(preferences: NotificationPreferences): PresenceRequest {
  return {
    watching: preferences.phoneClaude || preferences.phoneReminders,
    marker: preferences.phoneClaude,
    keepPage: preferences.phoneReminders,
    idleMinutes: preferences.phoneIdleMinutes,
  }
}

/** The last request sent, as text; null means Rust was never asked to watch. */
let sent: string | null = null
let stopListening: Promise<() => void> | null = null

function sync(): void {
  const request = presenceRequest(getNotificationPreferences())
  // Never switched on in this run: stay completely silent.
  if (!request.watching && sent === null) return
  const key = JSON.stringify(request)
  if (key === sent) return
  sent = request.watching ? key : null
  if (request.watching && !stopListening) {
    stopListening = safeListen<{ away: boolean }>('presence:changed', event => {
      if (sent !== null) setAway(event.payload?.away === true)
    }).catch(() => () => {})
  }
  if (!request.watching) {
    void stopListening?.then(stop => stop())
    stopListening = null
    setAway(false)
  }
  void invoke<{ away?: boolean } | null>('presence_configure', { ...request })
    .then(status => { if (sent === key) setAway(status?.away === true) })
    .catch(() => { /* no backend: nobody is ever away */ })
}

let uninstall: (() => void) | null = null
/** Follow the settings from now on. Called once at startup. */
export function installPresence(): void {
  if (uninstall || !isMacPlatform()) return
  uninstall = subscribeNotificationPreferences(sync)
  sync()
}

export function __setAwayForTest(next: boolean): void { setAway(next) }
export function __resetPresenceForTest(): void { uninstall?.(); uninstall = null; sent = null; stopListening = null; setAway(false) }

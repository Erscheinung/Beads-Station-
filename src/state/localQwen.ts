// Optional Local Qwen (KC AI) embed. Off by default.
//
// The user's own KC AI server runs on this machine (loopback only). Beads
// Station never starts it, never probes it, and never loads it in the
// background: the only network request is the iframe that LocalQwenEmbed
// mounts after an explicit click (the top-bar Qwen button or the Designer tab).
// Nothing here touches the network or spawns a process.

import { useSyncExternalStore } from 'react'
import { persistDurableUserConfigKey } from '../lib/durableUserConfig'

export type LocalQwenPlacement = 'both' | 'terminal-shortcut' | 'designer-tab'
export type LocalQwenView = 'chat' | 'overview' | 'jobs'
export type LocalQwenMode = 'tab' | 'dock'
export type LocalQwenLook = 'paper' | 'standard'

export interface LocalQwenPreferences {
  enabled: boolean
  /** A loopback origin such as http://127.0.0.1:3090. Only validated values are saved. */
  url: string
  placement: LocalQwenPlacement
  dockDefaultView: LocalQwenView
}

export const LOCAL_QWEN_STORAGE_KEY = 'beads-station.local-qwen-preferences'

export const DEFAULT_LOCAL_QWEN_PREFERENCES: Readonly<LocalQwenPreferences> = Object.freeze({
  enabled: false,
  url: 'http://127.0.0.1:3090',
  placement: 'both',
  dockDefaultView: 'chat',
})

const PLACEMENTS: readonly LocalQwenPlacement[] = ['both', 'terminal-shortcut', 'designer-tab']
const VIEWS: readonly LocalQwenView[] = ['chat', 'overview', 'jobs']

export type LoopbackUrlResult = { valid: true; origin: string } | { valid: false; error: string }

// Matched on the raw text, not through `new URL`, which would quietly turn
// `127.1`, `0x7f.1` or a default port into something that looks acceptable.
const LOOPBACK = /^http:\/\/(127\.0\.0\.1|localhost):(\d{1,5})\/?$/i

/**
 * Accepts only `http://127.0.0.1:<port>` or `http://localhost:<port>` (an
 * optional trailing slash is stripped). No credentials, path, query or hash;
 * no https, other hosts, LAN addresses or other schemes.
 */
export function validateLoopbackUrl(raw: string): LoopbackUrlResult {
  const text = typeof raw === 'string' ? raw.trim() : ''
  if (!text) return { valid: false, error: 'Enter a local server URL such as http://127.0.0.1:3090.' }
  const match = LOOPBACK.exec(text)
  if (!match) {
    return { valid: false, error: 'Only http://127.0.0.1:<port> or http://localhost:<port> is allowed, with no path, query or login.' }
  }
  const port = Number(match[2])
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return { valid: false, error: 'The port must be between 1 and 65535.' }
  }
  return { valid: true, origin: `http://${match[1].toLowerCase()}:${port}` }
}

function sanitize(input: Partial<LocalQwenPreferences> | null | undefined): LocalQwenPreferences {
  const p = input ?? {}
  const url = typeof p.url === 'string' ? validateLoopbackUrl(p.url) : null
  return {
    enabled: p.enabled === true,
    url: url?.valid ? url.origin : DEFAULT_LOCAL_QWEN_PREFERENCES.url,
    placement: PLACEMENTS.includes(p.placement as LocalQwenPlacement) ? p.placement as LocalQwenPlacement : DEFAULT_LOCAL_QWEN_PREFERENCES.placement,
    dockDefaultView: VIEWS.includes(p.dockDefaultView as LocalQwenView) ? p.dockDefaultView as LocalQwenView : DEFAULT_LOCAL_QWEN_PREFERENCES.dockDefaultView,
  }
}

function load(): LocalQwenPreferences {
  try {
    return sanitize(JSON.parse(localStorage.getItem(LOCAL_QWEN_STORAGE_KEY) || '{}') as Partial<LocalQwenPreferences>)
  } catch {
    return { ...DEFAULT_LOCAL_QWEN_PREFERENCES }
  }
}

let state: LocalQwenPreferences = load()
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }
const emit = () => listeners.forEach(listener => listener())

export function useLocalQwenPreferences(): LocalQwenPreferences {
  return useSyncExternalStore(subscribe, () => state, () => state)
}
export function getLocalQwenPreferences(): LocalQwenPreferences { return state }

function commit(next: LocalQwenPreferences): void {
  if ((Object.keys(next) as (keyof LocalQwenPreferences)[]).every(key => next[key] === state[key])) return
  state = next
  try { localStorage.setItem(LOCAL_QWEN_STORAGE_KEY, JSON.stringify(state)) } catch { /* optional storage */ }
  persistDurableUserConfigKey(LOCAL_QWEN_STORAGE_KEY)
  emit()
  if (dockOpen && !showLocalQwenShortcut(state)) setLocalQwenDockOpen(false)
}

/** Merges and saves. An invalid `url` is ignored (the last valid origin stays). */
export function setLocalQwenPreferences(next: Partial<LocalQwenPreferences>): void {
  const merged: Partial<LocalQwenPreferences> = { ...state, ...next }
  if (next.url !== undefined && !validateLoopbackUrl(next.url).valid) merged.url = state.url
  commit(sanitize(merged))
}

export function resetLocalQwenPreferences(): void {
  commit({ ...DEFAULT_LOCAL_QWEN_PREFERENCES })
}

export function showLocalQwenShortcut(prefs: LocalQwenPreferences): boolean {
  return prefs.enabled && (prefs.placement === 'both' || prefs.placement === 'terminal-shortcut')
}

export function showLocalQwenDesignerTab(prefs: LocalQwenPreferences): boolean {
  return prefs.enabled && (prefs.placement === 'both' || prefs.placement === 'designer-tab')
}

/** `<origin>/desktop?embed=beads-station&mode=…&view=…&look=…`, or null when the URL is not a loopback origin. */
export function buildLocalQwenEmbedUrl(
  baseUrl: string,
  options: { mode: LocalQwenMode; view: LocalQwenView; look: LocalQwenLook },
): string | null {
  const checked = validateLoopbackUrl(baseUrl)
  if (!checked.valid) return null
  const params = new URLSearchParams({ embed: 'beads-station', mode: options.mode, view: options.view, look: options.look })
  return `${checked.origin}/desktop?${params.toString()}`
}

// ---------- dock open state (runtime only, never saved) ----------

let dockOpen = false
const dockListeners = new Set<() => void>()
const subscribeDock = (listener: () => void) => { dockListeners.add(listener); return () => { dockListeners.delete(listener) } }

export function useLocalQwenDockOpen(): boolean {
  return useSyncExternalStore(subscribeDock, () => dockOpen, () => dockOpen)
}
export function getLocalQwenDockOpen(): boolean { return dockOpen }

/** Opening is refused while the feature is off or the terminal shortcut is not placed. */
export function setLocalQwenDockOpen(open: boolean): void {
  const next = open && showLocalQwenShortcut(state)
  if (next === dockOpen) return
  dockOpen = next
  dockListeners.forEach(listener => listener())
}

export function toggleLocalQwenDock(): void {
  setLocalQwenDockOpen(!dockOpen)
}

export function __resetLocalQwenForTest(): void {
  state = { ...DEFAULT_LOCAL_QWEN_PREFERENCES }
  dockOpen = false
  emit()
  dockListeners.forEach(listener => listener())
}

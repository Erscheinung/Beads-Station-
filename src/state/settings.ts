import { useSyncExternalStore } from 'react'
let open = false
const listeners = new Set<() => void>()
let pendingSection: string | null = null
let pendingAnchor: string | null = null
/** `anchor`: a heading inside the section to scroll to, such as 'phone'. */
export function openSettings(section?: string, anchor?: string) { if (section) pendingSection = section; pendingAnchor = anchor ?? null; open = true; listeners.forEach(l => l()) }
/** The section a caller asked Settings to open on, once. */
export function consumeSettingsSection(): string | null { const section = pendingSection; pendingSection = null; return section }
/** True once for the heading a caller asked to scroll to. */
export function consumeSettingsAnchor(anchor: string): boolean { if (pendingAnchor !== anchor) return false; pendingAnchor = null; return true }
export function closeSettings() { open = false; listeners.forEach(l => l()) }
export function useSettingsOpen() { return useSyncExternalStore(l => { listeners.add(l); return () => { listeners.delete(l) } }, () => open) }

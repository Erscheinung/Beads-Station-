import { useSyncExternalStore } from 'react'
let open = false
const listeners = new Set<() => void>()
let pendingSection: string | null = null
export function openSettings(section?: string) { if (section) pendingSection = section; open = true; listeners.forEach(l => l()) }
/** The section a caller asked Settings to open on, once. */
export function consumeSettingsSection(): string | null { const section = pendingSection; pendingSection = null; return section }
export function closeSettings() { open = false; listeners.forEach(l => l()) }
export function useSettingsOpen() { return useSyncExternalStore(l => { listeners.add(l); return () => { listeners.delete(l) } }, () => open) }

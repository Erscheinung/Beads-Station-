// Where the "Pane theme" menu is open, if anywhere. One menu at a time.
import { useSyncExternalStore } from 'react'

export interface PaneThemeMenuState { paneId: string; x: number; y: number }

let current: PaneThemeMenuState | null = null
const listeners = new Set<() => void>()
const emit = () => listeners.forEach(l => l())

export function openPaneThemeMenu(paneId: string, x: number, y: number): void {
  current = { paneId, x, y }
  emit()
}
export function closePaneThemeMenu(): void {
  if (!current) return
  current = null
  emit()
}
export function usePaneThemeMenu(): PaneThemeMenuState | null {
  return useSyncExternalStore(fn => { listeners.add(fn); return () => { listeners.delete(fn) } }, () => current, () => current)
}

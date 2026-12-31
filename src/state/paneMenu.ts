// The right-click menu of a pane, and the "Pane theme" picker it can open.
// One of them at a time.
import { useSyncExternalStore } from 'react'

export interface PaneMenuState {
  kind: 'actions' | 'theme'
  paneId: string
  x: number
  y: number
}

let current: PaneMenuState | null = null
const listeners = new Set<() => void>()
const emit = () => listeners.forEach(l => l())

export function openPaneMenu(paneId: string, x: number, y: number): void {
  current = { kind: 'actions', paneId, x, y }
  emit()
}
export function openPaneThemeMenu(paneId: string, x: number, y: number): void {
  current = { kind: 'theme', paneId, x, y }
  emit()
}
export function closePaneMenu(): void {
  if (!current) return
  current = null
  emit()
}
export function usePaneMenu(): PaneMenuState | null {
  return useSyncExternalStore(fn => { listeners.add(fn); return () => { listeners.delete(fn) } }, () => current, () => current)
}

// What the Peek overlay is showing. One file at a time; opening is always an
// explicit click (Cmd+click on a path, the Explorer, a changed file).

import { useSyncExternalStore } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { resolveLinkedPath } from '../lib/terminalLinks'

export interface PeekRequest {
  /** Absolute path, or `~/…` (expanded by the backend). */
  path: string
  /** The terminal pane the path was printed in; the overlay covers just that pane. */
  paneId?: string | null
  /** Called when the overlay closes, to put the cursor back where it was. */
  restoreFocus?: () => void
}

let current: PeekRequest | null = null
const listeners = new Set<() => void>()
const emit = () => listeners.forEach(listener => listener())

export function usePeek(): PeekRequest | null {
  return useSyncExternalStore(listener => { listeners.add(listener); return () => { listeners.delete(listener) } }, () => current, () => current)
}

export function openPeek(request: PeekRequest): void {
  current = request
  emit()
}

export function closePeek(): void {
  const closing = current
  if (!closing) return
  current = null
  emit()
  closing.restoreFocus?.()
}

/** Open a path found in terminal text: a relative path is resolved against the pane's live folder. Returns false when it cannot be resolved. */
export async function peekTerminalPath(path: string, source: { ptyId?: number | null; cwd?: string | null; paneId?: string | null; restoreFocus?: () => void }): Promise<boolean> {
  let cwd = source.cwd ?? null
  if (!path.startsWith('/') && !path.startsWith('~') && source.ptyId != null) {
    const found = await invoke<{ cwd?: string | null } | null>('pty_foreground', { id: source.ptyId, wantSession: false }).catch(() => null)
    cwd = found?.cwd || cwd
  }
  const resolved = resolveLinkedPath(path, cwd)
  if (!resolved) return false
  openPeek({ path: resolved, paneId: source.paneId, restoreFocus: source.restoreFocus })
  return true
}

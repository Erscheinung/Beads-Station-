// Per-prompt snapshots in the Designer Session (Code-d2o.8; Rust in
// src-tauri/src/snapshot.rs, ported from Napkin). A snapshot is taken when the
// user submits a prompt in the Session's agent, so each entry is "the files
// just before this prompt". The work a prompt did is the difference from its
// snapshot to the next one (or to the files now, for the latest prompt).

import { useSyncExternalStore } from 'react'
import { invoke } from '@tauri-apps/api/core'

export interface SnapshotEntry { id: string; label: string; at: number; folded: boolean; safety: boolean }
export interface SnapshotChange { path: string; status: string; added: number | null; removed: number | null }

const timelines = new Map<string, SnapshotEntry[]>()
const listeners = new Set<() => void>()
const EMPTY: SnapshotEntry[] = []
function emit() { listeners.forEach(listener => listener()) }

function set(workspace: string, entries: SnapshotEntry[]) {
  timelines.set(workspace, entries)
  emit()
}

export function useSnapshotTimeline(workspace: string): SnapshotEntry[] {
  return useSyncExternalStore(listener => { listeners.add(listener); return () => { listeners.delete(listener) } }, () => timelines.get(workspace) ?? EMPTY, () => EMPTY)
}

export async function loadSnapshots(workspace: string): Promise<void> {
  try { set(workspace, await invoke<SnapshotEntry[]>('snapshot_list', { workspace }) ?? []) } catch { /* no store yet */ }
}

/** Called when the user submits a prompt in the Session. Never throws: snapshots must not get in the way of typing. */
export async function snapshotBeforePrompt(workspace: string, prompt: string): Promise<void> {
  try {
    const entry = await invoke<SnapshotEntry | null>('snapshot_take', { workspace, label: prompt })
    if (entry) set(workspace, [...(timelines.get(workspace) ?? []), entry])
  } catch { /* git missing or the folder is gone */ }
}

/**
 * The prompts to show, newest first, each with the snapshot that follows it
 * ("current" for the newest). Folded and safety entries are hidden but still
 * bound the prompt before them. Pure, for tests.
 */
export function promptRows(entries: SnapshotEntry[]): { entry: SnapshotEntry; next: string }[] {
  const rows: { entry: SnapshotEntry; next: string }[] = []
  entries.forEach((entry, index) => {
    if (entry.folded || entry.safety) return
    rows.push({ entry, next: entries[index + 1]?.id ?? 'current' })
  })
  return rows.reverse()
}

export function snapshotChanges(workspace: string, from: string, to: string): Promise<SnapshotChange[]> {
  return invoke<SnapshotChange[]>('snapshot_changes', { workspace, from, to })
}

export async function eraseToSnapshot(workspace: string, id: string): Promise<{ restored: number; removed: number }> {
  const report = await invoke<{ safety: string; restored: number; removed: number }>('snapshot_erase', { workspace, id })
  await loadSnapshots(workspace)
  return report
}

export async function foldBefore(workspace: string, id: string): Promise<void> {
  set(workspace, await invoke<SnapshotEntry[]>('snapshot_fold', { workspace, id }))
}

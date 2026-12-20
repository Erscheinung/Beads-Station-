// "What needs me?" shared by the Designer inbox, the Terminal top bar chip and
// the Cmd+K "Needs you" group (0.2.7).
//
// Gates are read once per active workspace and refreshed only when beads data
// changes (`bd_changed:<repo>`), the same subscription the Designer already
// had; however many surfaces show the count, there is one reader. Nothing here
// starts a process or a model turn.

import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { gateList, type Gate } from '../lib/gateBridge'
import { safeListen } from '../lib/safeListen'
import { buildAttentionItems, type AttentionItem } from '../components/designer/needsYourEye'
import { useAllNativeRuns } from '../components/designer/nativeRuns'
import { setSkin } from './skin'
import { showPane, usePaneNotifications } from './paneNotifications'

let gates: readonly Gate[] = []
let watchedRepo = ''
let users = 0
let stop: AbortController | null = null
const listeners = new Set<() => void>()

function emit(): void { listeners.forEach(listener => listener()) }
function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
const snapshot = () => gates

function watch(repoPath: string): void {
  if (repoPath === watchedRepo && stop) return
  stop?.abort()
  watchedRepo = repoPath
  gates = []
  emit()
  if (!repoPath) { stop = null; return }
  const ctrl = new AbortController()
  stop = ctrl
  const fetchGates = () => {
    void Promise.resolve(gateList(repoPath))
      .then(list => { if (!ctrl.signal.aborted) { gates = Array.isArray(list) ? list : []; emit() } })
      .catch(() => { if (!ctrl.signal.aborted) { gates = []; emit() } })
  }
  fetchGates()
  void safeListen(`bd_changed:${repoPath}`, fetchGates, ctrl.signal)
}

/** Open human gates for the workspace at `repoPath`. Shared by every caller. */
export function useActiveGates(repoPath: string): readonly Gate[] {
  useEffect(() => {
    users++
    watch(repoPath)
    return () => {
      users--
      if (users === 0) { stop?.abort(); stop = null; watchedRepo = '' }
    }
  }, [repoPath])
  return useSyncExternalStore(subscribe, snapshot, snapshot)
}

/** Gates, runs waiting for review and waiting panes, in that order. */
export function useAttentionItems(repoPath: string, activeWorkspaceId: string | null): AttentionItem[] {
  const activeGates = useActiveGates(repoPath)
  const runs = useAllNativeRuns()
  const paneNotifications = usePaneNotifications()
  return useMemo(
    () => buildAttentionItems({ gates: activeGates, runs: runs.values(), activeWorkspaceId, paneNotifications }),
    [activeGates, runs, activeWorkspaceId, paneNotifications],
  )
}

/** The Designer listens for this and opens the ticket (or the gates panel). */
export const OPEN_ATTENTION_EVENT = 'bs:open-attention'
export interface OpenAttentionDetail { kind: 'gate' | 'review'; targetId: string }

/** Go to an item: a pane is shown in the Terminal; a gate or a review opens in the Designer. */
export function openAttentionItem(item: AttentionItem): void {
  if (item.kind === 'pane') { showPane(item.targetId); return }
  setSkin('designer')
  const detail: OpenAttentionDetail = { kind: item.kind, targetId: item.targetId }
  // The Designer mounts on the skin switch; give it a frame to subscribe.
  requestAnimationFrame(() => window.dispatchEvent(new CustomEvent(OPEN_ATTENTION_EVENT, { detail })))
}

export function __resetAttentionForTest(): void {
  stop?.abort(); stop = null; watchedRepo = ''; users = 0; gates = []; listeners.clear()
}

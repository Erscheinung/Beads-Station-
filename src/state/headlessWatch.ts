// Live read-only watcher for headless child agents spawned beneath any terminal pane.
//
// Tracks headless `codex exec`, `claude -p`, `agy -p` / `gemini -p` child processes
// discovered by `headless_agents_for_pty`, incrementally tails their live JSONL/log
// output via `headless_agent_tail`, and lets the user view each run either docked in
// a split tab OR as a floating overlay / minimized pill anywhere in the workspace.

import { useSyncExternalStore } from 'react'
import { invoke } from '@tauri-apps/api/core'

export type HeadlessProvider = 'claude' | 'codex' | 'gemini'
export type HeadlessDisplayMode = 'split' | 'floating' | 'minimized'

export interface HeadlessAgentInfo {
  pid: number
  provider: HeadlessProvider
  cwd: string | null
  commandSummary: string
  logPath: string | null
  sessionId: string | null
}

export interface HeadlessEvent {
  kind: 'text' | 'thinking' | 'tool' | 'result' | 'ansi' | 'status'
  label?: string
  text: string
  at?: string
}

export interface HeadlessRun {
  /** Stable key per process instance: `pid:<pid>` */
  id: string
  pid: number
  parentPaneId: string
  provider: HeadlessProvider
  cwd: string | null
  commandSummary: string
  logPath: string | null
  sessionId: string | null
  startedAt: number
  endedAt: number | null
  alive: boolean
  offset: number
  events: HeadlessEvent[]
  mode: HeadlessDisplayMode
  dismissed: boolean
  /** Pane id when docked into a split tab. */
  splitPaneId: string | null
}

const MAX_EVENTS_PER_RUN = 400
const TAIL_INTERVAL_MS = 1200

let runs: HeadlessRun[] = []
const listeners = new Set<() => void>()
const pollTimers = new Map<string, ReturnType<typeof setInterval>>()
const inFlight = new Set<string>()
let onAutoSplit: ((run: HeadlessRun) => string | null) | null = null
let onCloseSplit: ((paneId: string) => void) | null = null

function emit() {
  listeners.forEach(l => l())
}

export function subscribeHeadlessWatch(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function getHeadlessRuns(): HeadlessRun[] {
  return runs
}

export function useHeadlessRuns(): HeadlessRun[] {
  return useSyncExternalStore(subscribeHeadlessWatch, getHeadlessRuns, getHeadlessRuns)
}

export function getHeadlessRun(id: string): HeadlessRun | null {
  return runs.find(r => r.id === id) ?? null
}

/** Register callbacks from termPanes so the watcher can dock/undock splits cleanly without circular imports. */
export function configureHeadlessSplitHandlers(handlers: {
  openSplit: (run: HeadlessRun) => string | null
  closeSplit: (paneId: string) => void
}): void {
  onAutoSplit = handlers.openSplit
  onCloseSplit = handlers.closeSplit
}

function updateRun(id: string, updater: (run: HeadlessRun) => HeadlessRun) {
  let changed = false
  const next = runs.map(r => {
    if (r.id !== id) return r
    const updated = updater(r)
    if (updated !== r) changed = true
    return updated
  })
  if (changed) {
    runs = next
    emit()
  }
}

function stopPolling(id: string) {
  const timer = pollTimers.get(id)
  if (timer !== undefined) {
    clearInterval(timer)
    pollTimers.delete(id)
  }
}

async function pollTail(id: string) {
  const run = runs.find(r => r.id === id)
  if (!run || !run.alive || inFlight.has(id)) return
  inFlight.add(id)
  try {
    const chunk = await invoke<{ alive: boolean; offset: number; events: HeadlessEvent[]; logPath: string | null }>('headless_agent_tail', {
      pid: run.pid,
      logPath: run.logPath,
      provider: run.provider,
      cwd: run.cwd,
      offset: run.offset,
    })
    updateRun(id, current => {
      const mergedEvents = chunk.events.length > 0
        ? [...current.events, ...chunk.events].slice(-MAX_EVENTS_PER_RUN)
        : current.events
      const stillAlive = chunk.alive
      return {
        ...current,
        alive: stillAlive,
        endedAt: !stillAlive && current.endedAt === null ? Date.now() : current.endedAt,
        offset: chunk.offset,
        logPath: chunk.logPath ?? current.logPath,
        events: mergedEvents,
      }
    })
    if (!chunk.alive) stopPolling(id)
  } catch {
    // Mock IPC or temporary file unavailability — ignore until next tick.
  } finally {
    inFlight.delete(id)
  }
}

function ensurePolling(id: string) {
  if (pollTimers.has(id)) return
  void pollTail(id)
  pollTimers.set(id, setInterval(() => { void pollTail(id) }, TAIL_INTERVAL_MS))
}

/**
 * Record headless child agents observed under `parentPaneId`.
 * New agents automatically open in a split beside the parent (falling back to
 * floating if no split handler is installed) and start read-only live tailing.
 */
export function noteHeadlessAgents(parentPaneId: string, discovered: HeadlessAgentInfo[]): void {
  const livePids = new Set(discovered.map(d => d.pid))
  let mutated = false
  let next = runs.map(run => {
    if (run.parentPaneId === parentPaneId && run.alive && !livePids.has(run.pid)) {
      stopPolling(run.id)
      mutated = true
      return { ...run, alive: false, endedAt: run.endedAt ?? Date.now() }
    }
    return run
  })

  const newlyAdded: HeadlessRun[] = []
  for (const item of discovered) {
    const id = `pid:${item.pid}`
    const existing = next.find(r => r.id === id)
    if (existing) {
      if ((item.logPath && !existing.logPath) || (item.sessionId && !existing.sessionId)) {
        mutated = true
        next = next.map(r => r.id === id ? { ...r, logPath: item.logPath ?? r.logPath, sessionId: item.sessionId ?? r.sessionId } : r)
      }
      continue
    }
    const provider: HeadlessProvider = item.provider === 'claude' || item.provider === 'codex' || item.provider === 'gemini' ? item.provider : 'claude'
    const run: HeadlessRun = {
      id,
      pid: item.pid,
      parentPaneId,
      provider,
      cwd: item.cwd,
      commandSummary: item.commandSummary,
      logPath: item.logPath,
      sessionId: item.sessionId,
      startedAt: Date.now(),
      endedAt: null,
      alive: true,
      offset: 0,
      events: [],
      mode: 'floating',
      dismissed: false,
      splitPaneId: null,
    }
    next = [...next, run]
    newlyAdded.push(run)
    mutated = true
  }

  if (mutated) {
    runs = next
    emit()
  }

  for (const run of newlyAdded) {
    const splitPaneId = onAutoSplit?.(run) ?? null
    if (splitPaneId) {
      updateRun(run.id, current => ({ ...current, mode: 'split', splitPaneId }))
    }
    ensurePolling(run.id)
  }
}

/** Switch a watcher run between split pane, floating card, or minimized pill. */
export function setHeadlessRunMode(id: string, mode: HeadlessDisplayMode): void {
  const run = runs.find(r => r.id === id)
  if (!run) return
  if (mode === 'split') {
    const splitPaneId = run.splitPaneId ?? (onAutoSplit?.(run) ?? null)
    updateRun(id, r => ({ ...r, mode: splitPaneId ? 'split' : 'floating', splitPaneId, dismissed: false }))
    return
  }
  if (run.splitPaneId) {
    const paneToClose = run.splitPaneId
    updateRun(id, r => ({ ...r, mode, splitPaneId: null, dismissed: false }))
    onCloseSplit?.(paneToClose)
    return
  }
  updateRun(id, r => ({ ...r, mode, dismissed: false }))
}

/** Notify the store that a docked split pane was closed by the user. */
export function noteHeadlessSplitClosed(paneId: string): void {
  const match = runs.find(r => r.splitPaneId === paneId)
  if (!match) return
  // Keep alive runs available as a minimized floating pill so the user can bring them back up anytime!
  updateRun(match.id, r => ({ ...r, splitPaneId: null, mode: 'minimized', dismissed: !r.alive }))
}

/** Dismiss a run completely from the floating dock (does not kill any process). */
export function dismissHeadlessRun(id: string): void {
  const run = runs.find(r => r.id === id)
  if (!run) return
  if (run.splitPaneId) onCloseSplit?.(run.splitPaneId)
  stopPolling(id)
  runs = runs.filter(r => r.id !== id)
  emit()
}

export function __resetHeadlessWatchForTest(): void {
  for (const id of [...pollTimers.keys()]) stopPolling(id)
  inFlight.clear()
  runs = []
  onAutoSplit = null
  onCloseSplit = null
  emit()
}

// Live read-only watcher for headless child agents spawned beneath any terminal pane.
//
// Tracks headless `codex exec`, `claude -p`, `agy -p` / `gemini -p` child processes
// discovered by `headless_agents_for_pty`, incrementally tails their live JSONL/log
// output via `headless_agent_tail`, and lets the user view each run either docked in
// a split tab OR as a floating overlay / minimized pill anywhere in the workspace.

import { useSyncExternalStore } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { shouldKeepFinishedHeadless } from './sessionPreferences'
import {
  CPU_ACTIVE_WINDOW_MS,
  EVENT_CAP,
  capEvents,
  msUntilAutoClear,
  nextRunState,
  type PolicyActivity,
  type PolicyEvent,
} from './headlessPolicy'

export type HeadlessProvider = 'claude' | 'codex' | 'gemini'
export type HeadlessDisplayMode = 'split' | 'floating' | 'minimized'

export interface HeadlessAgentInfo {
  pid: number
  provider: HeadlessProvider
  cwd: string | null
  commandSummary: string
  logPath: string | null
  sessionId: string | null
  /** Process start (ms since epoch) from the backend; guards against a reused pid. */
  startedAtMs?: number | null
  commandLine?: string
}

export type HeadlessEvent = PolicyEvent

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
  startedAtMs: number | null
  commandLine: string
  /** Events that fell off the bounded buffer ("N earlier steps"). */
  droppedEvents: number
  lastEventAt: number | null
  activity: PolicyActivity | null
  lastCpuMs: number | null
  cpuActiveAt: number | null
  /** The user touched this run after it finished, so it will not auto-clear. */
  pinned: boolean
}

const TAIL_INTERVAL_MS = 1200
/** A pill nobody is looking at is read every Nth tick. */
const HIDDEN_TICK_EVERY = 4

let runs: HeadlessRun[] = []
const listeners = new Set<() => void>()
const pollTimers = new Map<string, ReturnType<typeof setInterval>>()
const inFlight = new Set<string>()
const clearTimers = new Map<string, ReturnType<typeof setTimeout>>()
const tickCounts = new Map<string, number>()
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
  tickCounts.delete(id)
}

function cancelAutoClear(id: string) {
  const timer = clearTimers.get(id)
  if (timer !== undefined) {
    clearTimeout(timer)
    clearTimers.delete(id)
  }
}

/** A finished run clears itself shortly after exit unless the user keeps finished agents or touched it. */
function scheduleAutoClear(id: string) {
  cancelAutoClear(id)
  const run = runs.find(r => r.id === id)
  if (!run) return
  const wait = msUntilAutoClear(run, Date.now(), { keepFinished: shouldKeepFinishedHeadless() })
  if (wait === null) return
  clearTimers.set(id, setTimeout(() => {
    clearTimers.delete(id)
    const current = runs.find(r => r.id === id)
    if (current && msUntilAutoClear(current, Date.now(), { keepFinished: shouldKeepFinishedHeadless() }) === 0) {
      dismissHeadlessRun(id)
    }
  }, wait + 20))
}

async function pollTail(id: string, final = false) {
  const run = runs.find(r => r.id === id)
  if (!run || (!run.alive && !final) || inFlight.has(id)) return
  inFlight.add(id)
  try {
    const chunk = await invoke<{ alive: boolean; offset: number; events: HeadlessEvent[]; logPath: string | null; activity?: PolicyActivity | null }>('headless_agent_tail', {
      pid: run.pid,
      logPath: run.logPath,
      provider: run.provider,
      cwd: run.cwd,
      offset: run.offset,
      startedAtMs: run.startedAtMs,
      // Process facts are only worth reading while there is nothing else to show.
      wantActivity: run.events.length === 0,
    })
    let finishedNow = false
    updateRun(id, current => {
      const now = Date.now()
      const state = nextRunState(current, chunk.alive, now)
      finishedNow = current.alive && !state.alive
      const merged = capEvents(current.events, chunk.events ?? [], EVENT_CAP)
      const cpu = chunk.activity?.cpuMs ?? null
      const grew = cpu !== null && current.lastCpuMs !== null && cpu > current.lastCpuMs
      return {
        ...current,
        alive: state.alive,
        endedAt: state.endedAt,
        offset: chunk.offset,
        logPath: chunk.logPath ?? current.logPath,
        events: merged.events,
        droppedEvents: current.droppedEvents + merged.dropped,
        lastEventAt: chunk.events?.length ? now : current.lastEventAt,
        activity: chunk.activity ?? current.activity,
        lastCpuMs: cpu ?? current.lastCpuMs,
        cpuActiveAt: grew ? now : (now - (current.cpuActiveAt ?? 0) > CPU_ACTIVE_WINDOW_MS ? null : current.cpuActiveAt),
      }
    })
    if (!chunk.alive) {
      stopPolling(id)
      if (finishedNow) scheduleAutoClear(id)
    }
  } catch {
    // Mock IPC or temporary file unavailability — ignore until next tick.
  } finally {
    inFlight.delete(id)
  }
}

function ensurePolling(id: string) {
  if (pollTimers.has(id)) return
  void pollTail(id)
  pollTimers.set(id, setInterval(() => {
    // Read less while nobody can see the run: a minimized pill or a hidden window.
    const run = runs.find(r => r.id === id)
    const tick = (tickCounts.get(id) ?? 0) + 1
    tickCounts.set(id, tick)
    const unseen = (typeof document !== 'undefined' && document.hidden) || run?.mode === 'minimized'
    if (unseen && tick % HIDDEN_TICK_EVERY !== 0) return
    void pollTail(id)
  }, TAIL_INTERVAL_MS))
}

/**
 * Record headless child agents observed under `parentPaneId`.
 * New agents automatically open in a split beside the parent (falling back to
 * floating if no split handler is installed) and start read-only live tailing.
 */
export function noteHeadlessAgents(parentPaneId: string, discovered: HeadlessAgentInfo[]): void {
  const livePids = new Set(discovered.map(d => d.pid))
  let mutated = false
  const vanished: string[] = []
  let next = runs.map(run => {
    if (run.parentPaneId === parentPaneId && run.alive && !livePids.has(run.pid)) {
      stopPolling(run.id)
      mutated = true
      vanished.push(run.id)
      return { ...run, ...nextRunState(run, false, Date.now()) }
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
      startedAtMs: item.startedAtMs ?? null,
      commandLine: item.commandLine ?? item.commandSummary,
      droppedEvents: 0,
      lastEventAt: null,
      activity: null,
      lastCpuMs: null,
      cpuActiveAt: null,
      pinned: false,
    }
    next = [...next, run]
    newlyAdded.push(run)
    mutated = true
  }

  if (mutated) {
    runs = next
    emit()
  }

  // The process left the tree: read what it wrote last, then start the clear-out clock.
  for (const id of vanished) {
    void pollTail(id, true).finally(() => scheduleAutoClear(id))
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
  // Opening or moving a finished run means the user wants to read it: stop the clear-out clock.
  if (!run.alive) {
    cancelAutoClear(id)
    updateRun(id, r => (r.pinned ? r : { ...r, pinned: true }))
  }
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
  cancelAutoClear(id)
  runs = runs.filter(r => r.id !== id)
  emit()
}

/** Dismiss every finished run from the dock ("Clear finished"). Docked splits are closed too. */
export function clearFinishedHeadlessRuns(): void {
  for (const run of runs.filter(r => !r.alive)) dismissHeadlessRun(run.id)
}

export function __resetHeadlessWatchForTest(): void {
  for (const id of [...pollTimers.keys()]) stopPolling(id)
  for (const id of [...clearTimers.keys()]) cancelAutoClear(id)
  inFlight.clear()
  runs = []
  onAutoSplit = null
  onCloseSplit = null
  emit()
}

// What the charm needs to know about the app, gathered at almost no cost.
//
// The terminal reports each output chunk here; that is two assignments and a
// compare, no listeners and no timers. Listeners fire only for real events
// (a pane finished or wants you) and at most once a second for output.

export type PaneEventKind = 'waiting' | 'done' | 'error'
export interface PaneEvent { paneId: string; kind: PaneEventKind; at: number }

const HEAVY_CHUNKS_PER_SECOND = 25
const ECHO_MS = 200

let lastOutputAt = 0
let lastInputAt = 0
let windowStart = 0
let windowCount = 0
let previousCount = 0
let lastPulseAt = 0
const outputByPane = new Map<string, number>()
const lastEventByPane = new Map<string, PaneEvent>()
const pulseListeners = new Set<() => void>()
const eventListeners = new Set<(event: PaneEvent) => void>()

/** A chunk of terminal output arrived for `paneId`. Called on the hot path. */
export function noteTerminalOutput(paneId: string, now: number = performance.now()): void {
  if (now - lastInputAt < ECHO_MS) return
  lastOutputAt = now
  outputByPane.set(paneId, now)
  if (now - windowStart > 1000) { previousCount = now - windowStart < 2000 ? windowCount : 0; windowCount = 0; windowStart = now }
  windowCount++
  if (now - lastPulseAt > 1000 && pulseListeners.size > 0) {
    lastPulseAt = now
    pulseListeners.forEach(listener => listener())
  }
}

/** Real keyboard or pointer use. */
export function noteUserInput(now: number = performance.now()): void { lastInputAt = now }

export function lastOutputAtOf(paneId: string): number { return outputByPane.get(paneId) ?? 0 }
export function lastAnyOutputAt(): number { return lastOutputAt }
export function lastInputTime(): number { return lastInputAt }

/** Many chunks per second across panes: a build, a log tail, a streaming reply. */
export function isHeavyOutput(now: number = performance.now()): boolean {
  if (now - lastOutputAt > 1500) return false
  const current = now - windowStart <= 2000 ? windowCount : 0
  return Math.max(current, previousCount) >= HEAVY_CHUNKS_PER_SECOND
}

export function noteAgentEvent(paneId: string, kind: PaneEventKind, at: number = Date.now()): void {
  const event = { paneId, kind, at }
  lastEventByPane.set(paneId, event)
  eventListeners.forEach(listener => listener(event))
}
export function lastAgentEvent(paneId: string): PaneEvent | null { return lastEventByPane.get(paneId) ?? null }

/** Fires at most once a second while output arrives. */
export function subscribeOutputPulse(listener: () => void): () => void {
  pulseListeners.add(listener)
  return () => { pulseListeners.delete(listener) }
}
export function subscribePaneEvents(listener: (event: PaneEvent) => void): () => void {
  eventListeners.add(listener)
  return () => { eventListeners.delete(listener) }
}

export function forgetPane(paneId: string): void {
  outputByPane.delete(paneId)
  lastEventByPane.delete(paneId)
}

export function __resetCharmSignalsForTest(): void {
  lastOutputAt = 0; lastInputAt = 0; windowStart = 0; windowCount = 0; previousCount = 0; lastPulseAt = 0
  outputByPane.clear(); lastEventByPane.clear(); pulseListeners.clear(); eventListeners.clear()
}

if (typeof window !== 'undefined') {
  const input = () => { lastInputAt = performance.now() }
  window.addEventListener('keydown', input, { capture: true, passive: true })
  window.addEventListener('pointerdown', input, { capture: true, passive: true })
}

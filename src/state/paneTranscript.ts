// Which agent panes show their transcript beside them, and how wide (Code-7xc.9).
// View state only, in memory: closing the app closes every side view. Opening
// one reads the CLI's own session file; it never types into a pane.

import { useSyncExternalStore } from 'react'
import { activePaneId, activeTabRoot, leavesOf, type Leaf } from './termPanes'
import { pushNoticeToast } from '../lib/invokeErrorBoundary'

export const DEFAULT_TRANSCRIPT_RATIO = 0.4
export const MIN_TRANSCRIPT_RATIO = 0.2
export const MAX_TRANSCRIPT_RATIO = 0.7

let open = new Set<string>()
let ratios = new Map<string, number>()
let version = 0
const listeners = new Set<() => void>()
const emit = () => { version += 1; listeners.forEach(listener => listener()) }
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }

/** Only a pane whose exact session is known can show its transcript. */
export function transcriptTarget(leaf: Pick<Leaf, 'agentCli' | 'agentSessionId' | 'restored'>): { cli: 'claude' | 'codex' | 'gemini'; sessionId: string } | null {
  return leaf.agentCli && leaf.agentSessionId && !leaf.restored ? { cli: leaf.agentCli, sessionId: leaf.agentSessionId } : null
}

export function isTranscriptOpen(paneId: string): boolean { return open.has(paneId) }
export function transcriptRatio(paneId: string): number { return ratios.get(paneId) ?? DEFAULT_TRANSCRIPT_RATIO }

export function setTranscriptOpen(paneId: string, next: boolean): void {
  if (open.has(paneId) === next) return
  open = new Set(open)
  if (next) open.add(paneId); else open.delete(paneId)
  emit()
}

export function toggleTranscript(paneId: string): void { setTranscriptOpen(paneId, !open.has(paneId)) }

export function setTranscriptRatio(paneId: string, ratio: number): void {
  const clamped = Math.min(MAX_TRANSCRIPT_RATIO, Math.max(MIN_TRANSCRIPT_RATIO, ratio))
  if (ratios.get(paneId) === clamped) return
  ratios = new Map(ratios)
  ratios.set(paneId, clamped)
  emit()
}

/** Palette command: the focused pane's transcript, or a one-line reason there is none. */
export function toggleFocusedTranscript(): void {
  const paneId = activePaneId()
  const leaf = leavesOf(activeTabRoot()).find(candidate => candidate.paneId === paneId)
  if (!leaf || !transcriptTarget(leaf)) {
    pushNoticeToast('The focused pane is not running Claude or Codex yet, or has not reported its session. Start one in this pane first.')
    return
  }
  toggleTranscript(paneId)
}

export function useTranscriptPane(paneId: string): { open: boolean; ratio: number } {
  useSyncExternalStore(subscribe, () => version, () => version)
  return { open: open.has(paneId), ratio: transcriptRatio(paneId) }
}

export function __resetPaneTranscriptForTest(): void { open = new Set(); ratios = new Map(); emit() }

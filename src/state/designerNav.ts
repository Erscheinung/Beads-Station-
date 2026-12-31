// Which Designer view is showing. Kept outside React so the top bar, the
// command palette and keyboard shortcuts can all go straight to a view from
// anywhere, including the Terminal skin.

import { useSyncExternalStore } from 'react'
import { setSkin } from './skin'

export type DesignerView = 'desk' | 'requests' | 'session' | 'history' | 'shelf' | 'graph' | 'agents' | 'timeline' | 'qwen'
export type DesignerViewGroup = 'work' | 'review' | 'memory'

export interface DesignerViewInfo {
  id: DesignerView
  label: string
  group: DesignerViewGroup
  /** One plain sentence: what this view is for. Shown at the top of the view and in the palette. */
  purpose: string
}

export const DESIGNER_VIEWS: readonly DesignerViewInfo[] = [
  { id: 'desk', label: 'Desk', group: 'work', purpose: 'What happened here, what needs you, and where to pick up. Works without tickets.' },
  { id: 'requests', label: 'Requests', group: 'work', purpose: 'Your tickets as a board. Open one to run an agent on it and review what it made.' },
  { id: 'session', label: 'Session', group: 'work', purpose: 'Talk to Claude, Codex or Gemini on the left; the files it changes appear on the right.' },
  { id: 'qwen', label: 'Local Qwen', group: 'work', purpose: 'Embedded Local Qwen (KC AI) workspace from your loopback server.' },
  { id: 'graph', label: 'Bead map', group: 'work', purpose: 'How tickets depend on each other: lanes are parents, arrows are blockers.' },
  { id: 'agents', label: 'Agents', group: 'review', purpose: 'Claude, Codex, Gemini and Qwen sessions running now with their subagents, and local conductor runs.' },
  { id: 'timeline', label: 'Timeline', group: 'review', purpose: 'Closed tickets and agent sessions, newest first.' },
  { id: 'history', label: 'History', group: 'memory', purpose: 'Read any past or running conversation in this folder, and continue one.' },
  { id: 'shelf', label: 'Pinned', group: 'memory', purpose: 'Text, files and notes you pinned. Type them into an agent prompt when you need them.' },
]

/** The views the top bar lists. The Local Qwen tab exists only while that integration is on and placed in the Designer. */
export function visibleDesignerViews(includeLocalQwen: boolean): readonly DesignerViewInfo[] {
  return includeLocalQwen ? DESIGNER_VIEWS : DESIGNER_VIEWS.filter(view => view.id !== 'qwen')
}

export function designerViewInfo(id: DesignerView): DesignerViewInfo {
  return DESIGNER_VIEWS.find(view => view.id === id) ?? DESIGNER_VIEWS[0]
}

// Renamed in 0.3.0 so that everyone lands on the Desk once.
const STORAGE_KEY = 'beads-station.designer-view.v2'

function load(): DesignerView {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    // Never restore the Local Qwen tab: it loads a page, and nothing may load on launch without a click.
    if (saved !== 'qwen' && DESIGNER_VIEWS.some(view => view.id === saved)) return saved as DesignerView
  } catch { /* optional storage */ }
  return 'desk'
}

let current: DesignerView = load()
const listeners = new Set<() => void>()

export function getDesignerView(): DesignerView {
  return current
}

export function setDesignerView(view: DesignerView): void {
  if (view === current || !DESIGNER_VIEWS.some(candidate => candidate.id === view)) return
  current = view
  // A per-device convenience, not durable config.
  // The Local Qwen tab is not remembered, so the last other view is what comes back on launch.
  if (view !== 'qwen') { try { localStorage.setItem(STORAGE_KEY, view) } catch { /* optional storage */ } }
  listeners.forEach(listener => listener())
}

/** Go straight to a Designer view from anywhere. Shows a view; starts nothing. */
export function openDesignerView(view: DesignerView): void {
  setDesignerView(view)
  setSkin('designer')
}

export function useDesignerView(): DesignerView {
  return useSyncExternalStore(
    listener => { listeners.add(listener); return () => { listeners.delete(listener) } },
    getDesignerView,
    getDesignerView,
  )
}

// Pure aggregation for the Designer's "Needs Your Eye" inbox.
// Unifies pending human gates, unapproved runs/artifacts, and waiting terminal
// panes into one calm, prioritized list without launching any processes.

import type { Gate } from '../../lib/gateBridge'
import type { PaneNotification } from '../../state/paneNotifications'
import type { NativeRunState } from './nativeRuns'

export type AttentionKind = 'gate' | 'review' | 'pane'

export interface AttentionItem {
  id: string
  kind: AttentionKind
  label: string
  detail: string
  /** Target id for navigation: gate id, ticket id, or pane id. */
  targetId: string
}

export function buildAttentionItems(input: {
  gates: readonly Gate[]
  runs: Iterable<NativeRunState>
  activeWorkspaceId: string | null
  paneNotifications: ReadonlyMap<string, PaneNotification>
}): AttentionItem[] {
  const items: AttentionItem[] = []

  // 1. Open human gates in the active workspace
  for (const gate of input.gates) {
    items.push({
      id: `gate:${gate.id}`,
      kind: 'gate',
      label: gate.title || gate.id,
      detail: 'Open human gate',
      targetId: gate.id,
    })
  }

  // 2. Runs waiting for review in the active workspace
  for (const run of input.runs) {
    if (run.status !== 'needs_review') continue
    if (input.activeWorkspaceId && run.workspaceId !== input.activeWorkspaceId) continue
    items.push({
      id: `review:${run.key}`,
      kind: 'review',
      label: run.ticketId || 'Ticket run',
      detail: 'Artifact awaiting review',
      targetId: run.ticketId,
    })
  }

  // 3. Waiting / finished terminal panes across workspaces
  const panes = [...input.paneNotifications.values()].sort((a, b) => b.at - a.at)
  for (const note of panes) {
    items.push({
      id: `pane:${note.paneId}`,
      kind: 'pane',
      label: note.message || 'Terminal pane waiting',
      detail: 'Terminal pane',
      targetId: note.paneId,
    })
  }

  return items
}

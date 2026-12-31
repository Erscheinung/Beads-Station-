// IssueTree — virtualized sidebar tree primitive.
//
// Renders epic groups (with progress), "Without an epic", and issue rows with
// status glyph, title, visible "in progress" mark, muted ID at right, priority
// mark, blocked tooltips, and a 250ms hover/focus peek popover (zero IPC).

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'

import type { TreeNode, FlatRow } from '../state/tree'
import type { Issue } from '../types/issue'
import {
  classifyBoardItem,
  unblockedIssues,
  type BoardGraph,
} from './board/boardLogic'
import { PriorityBadge, StatusGlyph, statusLabelText } from './board/IssueBadges'

interface IssueTreeProps {
  roots: TreeNode[]
  flatRows: FlatRow[]
  cursorIndex: number
  expanded: Set<string>
  onToggle: (id: string) => void
  onSelect: (index: number) => void
  onOpen: (issue: Issue) => void
  graph?: BoardGraph
  onStart?: (issue: Issue) => void
}

interface PeekState {
  issue: Issue
  top: number
  left: number
}

const PEEK_DELAY_MS = 250

function litBranchKeys(
  flatRows: FlatRow[],
  cursorIndex: number,
): Set<string> {
  const out = new Set<string>()
  if (flatRows.length === 0) return out
  const idx = Math.max(0, Math.min(cursorIndex, flatRows.length - 1))
  const cursor = flatRows[idx]
  if (!cursor) return out
  for (let d = 0; d < cursor.ancestorPath.length; d++) {
    out.add(`${cursor.ancestorPath[d]}|${d}`)
  }
  return out
}

function clampPeekPosition(rect: DOMRect): { top: number; left: number } {
  const popoverW = 276
  const popoverH = 220
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1024
  const vh = typeof window !== 'undefined' ? window.innerHeight : 768
  const preferredLeft = rect.right + 8
  const left = preferredLeft + popoverW <= vw - 8
    ? preferredLeft
    : Math.max(8, Math.min(vw - popoverW - 8, rect.left))
  const top = Math.max(8, Math.min(vh - popoverH - 8, rect.top))
  return { top, left }
}

export function IssueTree({
  roots: _roots,
  flatRows,
  cursorIndex,
  expanded: _expanded,
  onToggle,
  onSelect,
  onOpen,
  graph,
  onStart,
}: IssueTreeProps) {
  const lit = useMemo(
    () => litBranchKeys(flatRows, cursorIndex),
    [flatRows, cursorIndex],
  )

  const parentRef = useRef<HTMLDivElement>(null)
  const peekTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [peek, setPeek] = useState<PeekState | null>(null)

  const clearTimers = useCallback(() => {
    if (peekTimerRef.current !== null) {
      clearTimeout(peekTimerRef.current)
      peekTimerRef.current = null
    }
    if (closeTimerRef.current !== null) {
      clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
  }, [])

  const schedulePeek = useCallback(
    (issue: Issue, el: HTMLElement) => {
      clearTimers()
      peekTimerRef.current = setTimeout(() => {
        peekTimerRef.current = null
        if (!el.isConnected) return
        const pos = clampPeekPosition(el.getBoundingClientRect())
        setPeek({ issue, ...pos })
      }, PEEK_DELAY_MS)
    },
    [clearTimers],
  )

  const scheduleClosePeek = useCallback(() => {
    if (peekTimerRef.current !== null) {
      clearTimeout(peekTimerRef.current)
      peekTimerRef.current = null
    }
    if (closeTimerRef.current !== null) clearTimeout(closeTimerRef.current)
    closeTimerRef.current = setTimeout(() => {
      closeTimerRef.current = null
      setPeek(null)
    }, 120)
  }, [])

  useEffect(() => clearTimers, [clearTimers])

  // Escape closes an open peek popover.
  useEffect(() => {
    if (!peek) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPeek(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [peek])

  const rowVirtualizer = useVirtualizer({
    count: flatRows.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 28,
    overscan: 8,
  })

  useEffect(() => {
    if (flatRows.length === 0) return
    rowVirtualizer.scrollToIndex(cursorIndex, { align: 'auto' })
  }, [cursorIndex, flatRows.length, rowVirtualizer])

  const peekBlockers = peek && graph ? (graph.openBlockersById.get(peek.issue.id) ?? []) : []
  const peekDependents = peek && graph ? unblockedIssues(peek.issue, graph) : []
  const peekKind = peek && graph ? classifyBoardItem(peek.issue, graph) : undefined

  return (
    <div
      ref={parentRef}
      role="tree"
      className="bs-tree"
      aria-label="Issues"
      style={{ overflow: 'auto', height: '100%' }}
    >
      {flatRows.length === 0 ? (
        <div
          style={{
            height: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: 'var(--bs-fg-faint)',
            fontSize: 12,
            userSelect: 'none',
          }}
        >
          No issues.
        </div>
      ) : (
        <div style={{ height: rowVirtualizer.getTotalSize(), position: 'relative' }}>
          {rowVirtualizer.getVirtualItems().map(vi => {
            const row = flatRows[vi.index]
            const idx = vi.index
            const isActive = idx === cursorIndex
            const isGroup = row.node.kind !== 'issue'
            const issue = row.node.issue
            const kind = issue && graph ? classifyBoardItem(issue, graph) : undefined
            const blockers = issue && graph ? (graph.openBlockersById.get(issue.id) ?? []) : []
            const ancestorPath = row.ancestorPath

            const rowTooltip = issue
              ? blockers.length > 0
                ? `Blocked by: ${blockers.map(b => b.title).join(', ')}`
                : kind === 'not_ready'
                  ? `${issue.title} (Not ready)`
                  : kind === 'blocked'
                    ? `${issue.title} (Marked blocked)`
                    : `${issue.id}: ${issue.title}`
              : row.node.epic
                ? `${row.node.epic.id}: ${row.node.epic.title} (${row.node.doneCount ?? 0}/${row.node.totalCount ?? 0} done)`
                : row.node.label

            const rowClasses = [
              'bs-tree-row',
              isGroup ? 'bs-tree-row--group' : '',
              isActive ? 'bs-tree-row--active' : '',
              issue?.status === 'in_progress' ? 'bs-tree-row--in-progress' : '',
            ]
              .filter(Boolean)
              .join(' ')

            const paddingLeft = `${row.depth * 14 + 8}px`

            return (
              <div
                key={row.node.id}
                role="treeitem"
                tabIndex={isActive ? 0 : -1}
                aria-level={row.depth + 1}
                aria-expanded={row.hasChildren ? row.expanded : undefined}
                aria-selected={isActive}
                title={rowTooltip}
                className={rowClasses}
                style={{
                  paddingLeft,
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  width: '100%',
                  height: 28,
                  transform: `translateY(${vi.start}px)`,
                }}
                onMouseEnter={event => {
                  if (issue) schedulePeek(issue, event.currentTarget)
                }}
                onMouseLeave={() => {
                  if (issue) scheduleClosePeek()
                }}
                onFocus={event => {
                  if (issue) schedulePeek(issue, event.currentTarget)
                }}
                onBlur={() => {
                  if (issue) scheduleClosePeek()
                }}
                onClick={() => {
                  onSelect(idx)
                }}
                onDoubleClick={() => {
                  if (!isGroup && issue) onOpen(issue)
                  else if (isGroup && row.node.epic) onOpen(row.node.epic)
                }}
                onKeyDown={event => {
                  if (event.key === 'Enter') {
                    // The window listener opens the current row too: once is enough.
                    event.preventDefault()
                    event.stopPropagation()
                    if (isGroup) onToggle(row.node.id)
                    else if (issue) onOpen(issue)
                  }
                }}
              >
                {Array.from({ length: row.depth }, (_, d) => {
                  const ancestorAtD = ancestorPath[d]
                  const isLit = ancestorAtD ? lit.has(`${ancestorPath[d]}|${d}`) : false
                  return (
                    <div
                      key={`guide-${d}`}
                      className={`bs-tree-guide${isLit ? ' bs-tree-guide--lit' : ''}`}
                      style={{ left: `${(d + 0.5) * 14}px` }}
                      aria-hidden="true"
                    />
                  )
                })}

                <span
                  className={
                    'bs-tree-chevron' +
                    (row.hasChildren
                      ? row.expanded
                        ? ' bs-tree-chevron--expanded'
                        : ''
                      : ' bs-tree-chevron--leaf')
                  }
                  onClick={event => {
                    event.stopPropagation()
                    if (row.hasChildren) onToggle(row.node.id)
                  }}
                >
                  <span className="codicon codicon-chevron-right" aria-hidden="true" />
                </span>

                {row.node.kind === 'issue' && issue ? (
                  <IssueRowContent issue={issue} kind={kind} blockerTitle={blockers.length > 0 ? rowTooltip : undefined} />
                ) : row.node.epic ? (
                  <EpicGroupContent node={row.node} />
                ) : row.node.isStandalone ? (
                  <span className="bs-tree-standalone-head">
                    <span className="bs-tree-grouplabel">{row.node.label}</span>
                    <span className="bs-tree-standalone-count">{row.node.totalCount ?? row.node.children.length}</span>
                  </span>
                ) : (
                  <span className="bs-tree-grouplabel">{row.node.label}</span>
                )}
              </div>
            )
          })}
        </div>
      )}

      {/* Hover / focus peek popover after 250ms (reads snapshot directly, zero IPC) */}
      {peek && (
        <div
          className="bs-explorer-peek"
          role="dialog"
          aria-label={`Preview ${peek.issue.id}`}
          style={{ top: peek.top, left: peek.left }}
          onMouseEnter={clearTimers}
          onMouseLeave={scheduleClosePeek}
          onFocus={clearTimers}
          onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) scheduleClosePeek() }}
        >
          <div className="bs-peek-head">
            <span className="bs-peek-id">{peek.issue.id}</span>
            <PriorityBadge priority={peek.issue.priority} compact />
            <span className="bs-peek-status">
              {statusLabelText(peek.issue.status, peekKind)}
            </span>
          </div>
          <div className="bs-peek-title">{peek.issue.title}</div>
          {peek.issue.description && (
            <p className="bs-peek-desc">{peek.issue.description}</p>
          )}
          {peekBlockers.length > 0 && (
            <div className="bs-peek-rel">
              <span className="bs-peek-rel-label">Blocked by</span>
              <ul className="bs-peek-rel-list">
                {peekBlockers.slice(0, 4).map(b => (
                  <li key={b.id}>{b.title}</li>
                ))}
              </ul>
            </div>
          )}
          {peekDependents.length > 0 && (
            <div className="bs-peek-rel">
              <span className="bs-peek-rel-label">Unblocks</span>
              <ul className="bs-peek-rel-list">
                {peekDependents.slice(0, 4).map(d => (
                  <li key={d.id}>{d.title}</li>
                ))}
              </ul>
            </div>
          )}
          <div className="bs-peek-actions">
            <button
              type="button"
              className="bs-peek-btn"
              onClick={() => {
                const target = peek.issue
                setPeek(null)
                onOpen(target)
              }}
            >
              Open
            </button>
            {onStart && peek.issue.status !== 'in_progress' && peek.issue.status !== 'closed' && (
              <button
                type="button"
                className="bs-peek-btn bs-peek-btn--primary"
                onClick={() => {
                  const target = peek.issue
                  setPeek(null)
                  onStart(target)
                }}
              >
                Start
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function EpicGroupContent({ node }: { node: TreeNode }) {
  const done = node.doneCount ?? 0
  const total = node.totalCount ?? node.children.length
  const pct = total === 0 ? 0 : Math.round((done / total) * 100)
  return (
    <span className="bs-tree-epic-head">
      <span className="codicon codicon-milestone bs-tree-epic-icon" aria-hidden="true" />
      <span className="bs-tree-epic-name">{node.label}</span>
      <span className="bs-tree-epic-progress" aria-label={`${done} of ${total} done`}>
        <span className="bs-tree-epic-bar" aria-hidden="true">
          <span className="bs-tree-epic-bar-fill" style={{ width: `${pct}%` }} />
        </span>
        <span>{done}/{total}</span>
      </span>
    </span>
  )
}

function IssueRowContent({
  issue,
  kind,
  blockerTitle,
}: {
  issue: Issue
  kind?: 'ready' | 'in_progress' | 'blocked' | 'not_ready' | 'done'
  blockerTitle?: string
}) {
  const resolvedKind = kind ?? (
    issue.status === 'closed'
      ? 'done'
      : issue.status === 'in_progress'
        ? 'in_progress'
        : issue.status === 'blocked'
          ? 'blocked'
          : 'ready'
  )

  return (
    <>
      <StatusGlyph kind={resolvedKind} title={blockerTitle} />
      <span className="bs-tree-title">{issue.title}</span>
      {issue.status === 'in_progress' && (
        <span className="bs-tree-wip-mark" aria-label="In progress">
          in progress
        </span>
      )}
      <span className="bs-tree-id bs-tree-id--right">{issue.id}</span>
      <PriorityBadge priority={issue.priority} compact />
    </>
  )
}

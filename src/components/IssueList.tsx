// IssueList — Explorer sidebar wrapper.
//
// Composes epic-grouped tree state (buildTree), remembered filter chips & sort,
// reactive vim navigation (j/k/h/l, gg/G, zR/zM), and the shared IssueTree.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { IssueTree } from './IssueTree'
import { useBdSnapshot, invalidate } from '../lib/bdCache'
import { buildTree } from '../state/tree'
import { InitializeBeadsAction } from './InitializeBeadsAction'
import { bdClaim, type Issue } from '../types/issue'
import {
  setBoardPreferences,
  useBoardPreferences,
  type ExplorerFilter,
  type ExplorerSort,
} from '../state/boardPreferences'
import { buildBoardGraph, knownAssignee } from './board/boardLogic'
import { useExplorerNav } from './board/useExplorerNav'
import { setFocused } from '../state/vim'
import './board/board.css'
import './board/explorer.css'

interface SidebarCursorDetail {
  delta?: number
}
type SidebarCmd =
  | 'expand'
  | 'collapse'
  | 'open'
  | 'expandAll'
  | 'collapseAll'
  | 'first'
  | 'last'
interface SidebarCmdDetail {
  cmd?: SidebarCmd
}

const BASE_CHIPS: ReadonlyArray<{ id: ExplorerFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'ready', label: 'Ready' },
  { id: 'in_progress', label: 'In progress' },
  { id: 'blocked', label: 'Blocked' },
]

export function IssueList({ repoPath }: { repoPath: string }) {
  const snap = useBdSnapshot(repoPath)
  const prefs = useBoardPreferences()
  const [query, setQuery] = useState('')
  const searchRef = useRef<HTMLInputElement>(null)

  const issues = snap.all
  const err = snap.error
  const loaded = snap.loaded

  const graph = useMemo(() => buildBoardGraph(snap.all, snap.ready), [snap.all, snap.ready])
  const mineAssignee = useMemo(() => knownAssignee(snap.all), [snap.all])

  // Fall back to 'all' if 'mine' was saved previously for another repo that had assignees.
  const activeFilter: ExplorerFilter =
    prefs.explorerFilter === 'mine' && !mineAssignee ? 'all' : prefs.explorerFilter

  const roots = useMemo(
    () =>
      buildTree(issues, {
        ready: snap.ready,
        graph,
        filter: activeFilter,
        query,
        sort: prefs.explorerSort,
        mineAssignee,
      }),
    [issues, snap.ready, graph, activeFilter, query, prefs.explorerSort, mineAssignee],
  )

  const nav = useExplorerNav(roots, repoPath)

  const handleOpen = useCallback(
    (issue: Issue) => {
      window.dispatchEvent(
        new CustomEvent('issue:open', { detail: { id: issue.id, repoPath } }),
      )
    },
    [repoPath],
  )

  const handleStart = useCallback(
    async (issue: Issue) => {
      try {
        await bdClaim(repoPath, issue.id)
        invalidate(repoPath)
      } catch {
        /* safeInvoke already surfaces an error toast */
      }
    },
    [repoPath],
  )

  // Window-event seam — useVimNav fires these for j/k/h/l, Enter/o, gg/G, zR/zM.
  useEffect(() => {
    const onCursor = (event: Event) => {
      const detail = (event as CustomEvent<SidebarCursorDetail>).detail ?? {}
      const delta = typeof detail.delta === 'number' ? detail.delta : 0
      if (delta !== 0) nav.move(delta)
    }
    const onCmd = (event: Event) => {
      const detail = (event as CustomEvent<SidebarCmdDetail>).detail ?? {}
      const cmd = detail.cmd
      if (!cmd) return
      switch (cmd) {
        case 'expand':
          nav.expandCurrent()
          break
        case 'collapse':
          nav.collapseCurrent()
          break
        case 'open':
          nav.openCurrent()
          break
        case 'expandAll':
          nav.expandAll()
          break
        case 'collapseAll':
          nav.collapseAll()
          break
        case 'first':
          nav.jumpTo(0)
          break
        case 'last':
          nav.jumpTo(nav.rows.length - 1)
          break
      }
    }
    window.addEventListener('sidebar:cursor', onCursor as EventListener)
    window.addEventListener('sidebar:cmd', onCmd as EventListener)
    return () => {
      window.removeEventListener('sidebar:cursor', onCursor as EventListener)
      window.removeEventListener('sidebar:cmd', onCmd as EventListener)
    }
  }, [nav])

  if (err) {
    return <pre style={{ color: 'var(--bs-red)', padding: 12 }}>{err}</pre>
  }

  const chips = mineAssignee
    ? [...BASE_CHIPS, { id: 'mine' as const, label: 'Mine' }]
    : BASE_CHIPS

  return (
    <div
      className="bs-issuelist"
      style={{ height: '100%', display: 'flex', flexDirection: 'column', minHeight: 0 }}
      onMouseDown={() => setFocused('sidebar')}
    >
      <div className="bs-issuelist-header">
        BEADS · {!loaded ? 'loading…' : snap.noDb ? 'no beads db · 0' : `${issues.length}`}
      </div>

      {/* Filter field, status chips, and sort selector */}
      <div className="bs-explorer-controls">
        <div className="bs-explorer-search">
          <span className="codicon codicon-search bs-explorer-search-icon" aria-hidden="true" />
          <input
            ref={searchRef}
            type="search"
            className="bs-explorer-search-input"
            aria-label="Filter explorer tickets"
            placeholder="Filter..."
            value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Escape') {
                e.preventDefault()
                e.stopPropagation()
                if (query) setQuery('')
                else (e.currentTarget as HTMLInputElement).blur()
              }
            }}
          />
          {query && (
            <button
              type="button"
              className="bs-explorer-search-clear"
              aria-label="Clear explorer filter"
              onClick={() => {
                setQuery('')
                searchRef.current?.focus()
              }}
            >
              <span className="codicon codicon-close" aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="bs-explorer-chips" role="group" aria-label="Filter explorer by status">
          {chips.map(chip => (
            <button
              key={chip.id}
              type="button"
              className={`bs-explorer-chip${activeFilter === chip.id ? ' bs-explorer-chip--active' : ''}`}
              aria-pressed={activeFilter === chip.id}
              title={chip.id === 'mine' && mineAssignee ? `Assigned to @${mineAssignee}` : undefined}
              onClick={() => setBoardPreferences({ explorerFilter: chip.id })}
            >
              {chip.label}
            </button>
          ))}
        </div>

        <div className="bs-explorer-sort-row">
          <label htmlFor="bs-explorer-sort-select">Sort</label>
          <select
            id="bs-explorer-sort-select"
            className="bs-explorer-sort"
            aria-label="Sort explorer tickets"
            value={prefs.explorerSort}
            onChange={e => setBoardPreferences({ explorerSort: e.target.value as ExplorerSort })}
          >
            <option value="priority">Priority</option>
            <option value="updated">Recently updated</option>
            <option value="unblocks">Unblocks most</option>
          </select>
        </div>
      </div>

      <div className="bs-issuelist-scroll" style={{ flex: 1, overflowY: 'auto', minHeight: 0 }}>
        {loaded && snap.noDb && <InitializeBeadsAction repoPath={repoPath} compact />}
        <IssueTree
          roots={roots}
          flatRows={nav.rows}
          cursorIndex={nav.cursorIndex}
          expanded={nav.expanded}
          onToggle={nav.toggle}
          onSelect={idx => nav.jumpTo(idx)}
          onOpen={handleOpen}
          graph={graph}
          onStart={handleStart}
        />
      </div>
    </div>
  )
}

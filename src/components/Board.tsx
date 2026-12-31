import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEventHandler } from 'react'
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core'
import type { Issue } from '../types/issue'
import {
  bdClaim,
  bdCloseIssue,
  bdCreate,
  bdSetStatus,
} from '../types/issue'
import { Card } from './Card'
import { Column } from './Column'
import { useBdSnapshot, invalidate } from '../lib/bdCache'
import { AGENT_NAME, WORK_LABEL, giveToAgent, startedText, useRunningAgents } from '../lib/boardWork'
import { showPane } from '../state/paneNotifications'
import { BoardWork } from './board/BoardWork'
import { BoardReader } from './board/BoardReader'
import { setFocused } from '../state/vim'
import {
  cycleBoardGroupBy,
  setBoardPreferences,
  useBoardPreferences,
  type BoardGroupBy,
} from '../state/boardPreferences'
import {
  BOARD_COLUMNS,
  DONE_DEFAULT_LIMIT,
  boardColumnOf,
  buildBoardGraph,
  buildEpicSwimlanes,
  classifyBoardItem,
  filterByProject,
  filterIssues,
  formatStaleness,
  groupBoardColumns,
  nextUpIssues,
  stalenessDays,
  unblockedIssues,
  type BoardColumnId,
} from './board/boardLogic'
import { PriorityBadge, statusLabelText } from './board/IssueBadges'
import './board/board.css'

interface BoardProps {
  repoPath: string
  projectId: string
  projectName?: string
}

interface LocalSnapshot {
  all: Issue[]
  ready: Issue[]
}

interface Toast {
  id: number
  text: string
  kind: 'info' | 'error'
}

const EMPTY_LOCAL: LocalSnapshot = { all: [], ready: [] }
const GROUP_OPTIONS: ReadonlyArray<{ id: BoardGroupBy; label: string }> = [
  { id: 'status', label: 'Status' },
  { id: 'epic', label: 'Epic' },
  { id: 'priority', label: 'Priority' },
  { id: 'assignee', label: 'Assignee' },
]

let toastCounter = 0

function parseDropColumn(overId: string): BoardColumnId | null {
  if (overId === 'ready' || overId === 'in_progress' || overId === 'blocked' || overId === 'done') {
    return overId
  }
  const match = /^lane:.+:col:(ready|in_progress|blocked|done)$/.exec(overId)
  return match ? (match[1] as BoardColumnId) : null
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!target || !(target instanceof Element)) return false
  const tag = target.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true
  if ((target as HTMLElement).isContentEditable) return true
  return false
}

/**
 * Interactive Beads board with status columns, epic swimlanes, priority/assignee
 * grouping, Next Up ranking, blocker links, keyboard navigation, inline add,
 * drag-drop with generation-guarded rollback, and >60-card column virtualization.
 */
export function Board({ repoPath, projectId, projectName }: BoardProps) {
  const snap = useBdSnapshot(repoPath)
  const prefs = useBoardPreferences()
  const [localSnap, setLocalSnap] = useState<LocalSnapshot>(EMPTY_LOCAL)
  const [query, setQuery] = useState('')
  const [showAllDone, setShowAllDone] = useState(false)
  const [addingReady, setAddingReady] = useState(false)
  const [newTitle, setNewTitle] = useState('')
  const [creating, setCreating] = useState(false)
  const [collapsedLanes, setCollapsedLanes] = useState<Record<string, boolean>>({})
  const [activeIssue, setActiveIssue] = useState<Issue | null>(null)
  const [focusedCardId, setFocusedCardId] = useState<string | null>(null)
  const [highlightedCardId, setHighlightedCardId] = useState<string | null>(null)
  const [movedCardId, setMovedCardId] = useState<string | null>(null)
  const [confirmCloseId, setConfirmCloseId] = useState<string | null>(null)
  const [toasts, setToasts] = useState<Toast[]>([])
  // The ticket panel, on the side away from the card so it never covers it.
  const [readerSide, setReaderSide] = useState<'left' | 'right' | null>(null)
  const running = useRunningAgents()
  const paneByTicket = useMemo(() => new Map(running.filter(item => item.ticket).map(item => [item.ticket!, item])), [running])

  const dragGenRef = useRef(0)
  const filterInputRef = useRef<HTMLInputElement>(null)
  const addInputRef = useRef<HTMLInputElement>(null)
  const addBtnRef = useRef<HTMLButtonElement>(null)
  const cardElsRef = useRef<Map<string, HTMLDivElement>>(new Map())

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
  )

  const pushToast = useCallback((text: string, kind: Toast['kind'] = 'info') => {
    const id = ++toastCounter
    setToasts(prev => [...prev, { id, text, kind }])
    setTimeout(() => setToasts(prev => prev.filter(item => item.id !== id)), 3500)
  }, [])

  // Derive local snapshot from the shared bd cache. Bumping dragGenRef on
  // every snapshot change prevents a stale mutation rollback from overwriting
  // newer refetched data (verified by Board.test.tsx).
  useEffect(() => {
    if (!snap.loaded) return
    dragGenRef.current += 1
    const scoped = filterByProject(snap.all, snap.ready, projectId, projectName)
    setLocalSnap(scoped)
  }, [snap, projectId, projectName])

  // Focus inline add input when opened.
  useEffect(() => {
    if (addingReady) addInputRef.current?.focus()
  }, [addingReady])

  const graph = useMemo(
    () => buildBoardGraph(localSnap.all, localSnap.ready),
    [localSnap.all, localSnap.ready],
  )

  const filteredIssues = useMemo(
    () => filterIssues(localSnap.all, query, graph),
    [localSnap.all, query, graph],
  )

  const nextUp = useMemo(
    () => nextUpIssues(filteredIssues, graph, 3),
    [filteredIssues, graph],
  )

  const statusOrFlatColumns = useMemo(() => {
    if (prefs.groupBy === 'epic') return []
    return groupBoardColumns(filteredIssues, graph, prefs.groupBy, prefs.hideDone)
  }, [filteredIssues, graph, prefs.groupBy, prefs.hideDone])

  const epicSwimlanes = useMemo(() => {
    if (prefs.groupBy !== 'epic') return []
    return buildEpicSwimlanes(filteredIssues, graph, prefs.hideDone)
  }, [filteredIssues, graph, prefs.groupBy, prefs.hideDone])

  // Build ordered navigation grid (array of columns, each an array of visible
  // issue ids) so h/j/k/l and arrows work across Status, Priority, Assignee,
  // and Epic swimlanes uniformly.
  const navColumns = useMemo<string[][]>(() => {
    if (prefs.groupBy === 'epic') {
      const colBuckets: Record<BoardColumnId, string[]> = {
        ready: [],
        in_progress: [],
        blocked: [],
        done: [],
      }
      for (const lane of epicSwimlanes) {
        if (collapsedLanes[lane.id]) continue
        for (const col of BOARD_COLUMNS) {
          if (prefs.hideDone && col.id === 'done') continue
          const list = col.id === 'done' && !showAllDone
            ? lane.columns.done.slice(0, DONE_DEFAULT_LIMIT)
            : lane.columns[col.id]
          for (const issue of list) colBuckets[col.id].push(issue.id)
        }
      }
      return BOARD_COLUMNS
        .filter(c => !(prefs.hideDone && c.id === 'done'))
        .map(c => colBuckets[c.id])
    }

    return statusOrFlatColumns.map(col => {
      const list = col.columnId === 'done' && !showAllDone
        ? col.items.slice(0, DONE_DEFAULT_LIMIT)
        : col.items
      return list.map(i => i.id)
    })
  }, [prefs.groupBy, prefs.hideDone, epicSwimlanes, collapsedLanes, statusOrFlatColumns, showAllDone])

  const allVisibleCardIds = useMemo(() => navColumns.flat(), [navColumns])

  // Keep roving tabindex aimed at a visible card when the active one leaves.
  const activeCardId = useMemo(() => {
    if (focusedCardId && allVisibleCardIds.includes(focusedCardId)) return focusedCardId
    return allVisibleCardIds[0] ?? null
  }, [focusedCardId, allVisibleCardIds])

  const focusCardById = useCallback((id: string) => {
    setFocusedCardId(id)
    setConfirmCloseId(prev => (prev && prev !== id ? null : prev))
    const el = cardElsRef.current.get(id)
    if (el) {
      el.focus()
      el.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    }
  }, [])

  const registerCardRef = useCallback((id: string, el: HTMLDivElement | null) => {
    if (el) cardElsRef.current.set(id, el)
    else cardElsRef.current.delete(id)
  }, [])

  const handleOpenIssue = useCallback((issue: Issue) => {
    window.dispatchEvent(new CustomEvent('issue:open', { detail: { id: issue.id, repoPath } }))
  }, [repoPath])

  const handleJumpToIssue = useCallback((targetId: string) => {
    if (allVisibleCardIds.includes(targetId)) {
      focusCardById(targetId)
      setHighlightedCardId(targetId)
      setTimeout(() => setHighlightedCardId(cur => (cur === targetId ? null : cur)), 1100)
      return
    }
    const target = graph.byId.get(targetId)
    if (target) handleOpenIssue(target)
  }, [allVisibleCardIds, focusCardById, graph.byId, handleOpenIssue])

  const markMoved = useCallback((id: string) => {
    setMovedCardId(id)
    setTimeout(() => setMovedCardId(cur => (cur === id ? null : cur)), 180)
  }, [])

  const applyOptimisticMove = useCallback(
    (prev: LocalSnapshot, id: string, toCol: BoardColumnId): LocalSnapshot => {
      const nextStatus =
        toCol === 'in_progress'
          ? 'in_progress'
          : toCol === 'blocked'
            ? 'blocked'
            : toCol === 'done'
              ? 'closed'
              : 'open'
      const nowIso = new Date().toISOString()
      let moved: Issue | null = null
      const nextAll = prev.all.map(issue => {
        if (issue.id !== id) return issue
        moved = {
          ...issue,
          status: nextStatus,
          updated_at: nowIso,
          closed_at: toCol === 'done' ? nowIso : null,
        }
        return moved
      })
      if (!moved) return prev
      const without = prev.ready.filter(i => i.id !== id)
      const nextReady = toCol === 'ready' ? [moved, ...without] : without
      return { all: nextAll, ready: nextReady }
    },
    [],
  )

  const moveIssueToColumn = useCallback(
    async (issue: Issue, targetCol: BoardColumnId, reason = 'Closed via Beads Station') => {
      const fromCol = boardColumnOf(issue, graph)
      if (fromCol === targetCol) return

      const gen = dragGenRef.current
      const snapshotBefore = localSnap
      setLocalSnap(prev => applyOptimisticMove(prev, issue.id, targetCol))
      markMoved(issue.id)

      const mutate = async () => {
        if (targetCol === 'in_progress' && fromCol === 'ready') {
          await bdClaim(repoPath, issue.id)
        } else if (targetCol === 'in_progress') {
          await bdSetStatus(repoPath, issue.id, 'in_progress')
        } else if (targetCol === 'blocked') {
          await bdSetStatus(repoPath, issue.id, 'blocked')
        } else if (targetCol === 'done') {
          await bdCloseIssue(repoPath, issue.id, reason)
        } else if (targetCol === 'ready') {
          await bdSetStatus(repoPath, issue.id, 'open')
        }
      }

      try {
        await mutate()
        invalidate(repoPath)
      } catch (err) {
        if (dragGenRef.current === gen) {
          setLocalSnap(snapshotBefore)
        }
        pushToast(`bd error: ${err}`, 'error')
      }
    },
    [applyOptimisticMove, graph, localSnap, markMoved, pushToast, repoPath],
  )

  const handleDragStart = useCallback(
    (event: DragStartEvent) => {
      const found = graph.byId.get(String(event.active.id)) ?? null
      setActiveIssue(found)
    },
    [graph.byId],
  )

  const handleDragEnd = useCallback(
    async (event: DragEndEvent) => {
      setActiveIssue(null)
      const overId = event.over?.id
      if (!overId) return
      const targetCol = parseDropColumn(String(overId))
      if (!targetCol) return
      const issue = graph.byId.get(String(event.active.id))
      if (!issue) return
      await moveIssueToColumn(issue, targetCol, 'Closed via Beads Station drag')
    },
    [graph.byId, moveIssueToColumn],
  )

  const handleStartIssue = useCallback(
    (issue: Issue) => {
      void moveIssueToColumn(issue, 'in_progress')
    },
    [moveIssueToColumn],
  )

  const goToPane = useCallback((paneId: string) => {
    window.dispatchEvent(new CustomEvent('terminal:show'))
    showPane(paneId)
  }, [])

  const handleGive = useCallback((issue: Issue) => {
    giveToAgent(repoPath, prefs.agent, { ticket: issue })
      .then(started => { if (started) pushToast(started === 'now' ? `${AGENT_NAME[prefs.agent]} started on ${issue.id}.` : startedText(prefs.agent, started)) })
      .catch(reason => pushToast(`Not started: ${reason}`, 'error'))
  }, [prefs.agent, pushToast, repoPath])

  const sideFor = (id: string): 'left' | 'right' => {
    const card = cardElsRef.current.get(id)?.getBoundingClientRect()
    return card && card.left + card.width / 2 > window.innerWidth / 2 ? 'left' : 'right'
  }
  const readCard = useCallback((issue: Issue) => {
    setFocusedCardId(issue.id)
    setReaderSide(sideFor(issue.id))
  }, [])
  // The panel follows the keyboard from card to card.
  useEffect(() => {
    if (activeCardId) setReaderSide(side => side && sideFor(activeCardId))
  }, [activeCardId])

  const handleConfirmClose = useCallback(
    (issue: Issue) => {
      setConfirmCloseId(null)
      void moveIssueToColumn(issue, 'done', 'Closed from Beads Station board')
    },
    [moveIssueToColumn],
  )

  // Where this folder's tickets carry a project label, a new one needs it too or it would not show here.
  const projectLabel = useMemo(() => {
    const labels = [`project=${projectId}`, ...(projectName ? [`project=${projectName}`] : [])]
    return labels.find(label => snap.all.some(issue => issue.labels?.includes(label))) ?? null
  }, [snap.all, projectId, projectName])

  const handleCreateReady = useCallback(async () => {
    const title = newTitle.trim()
    if (!title || creating) return
    setCreating(true)
    try {
      await bdCreate(repoPath, title, undefined, projectLabel ?? undefined)
      setNewTitle('')
      setAddingReady(false)
      invalidate(repoPath)
    } catch (err) {
      pushToast(`Could not create ticket: ${err}`, 'error')
    } finally {
      setCreating(false)
    }
  }, [creating, newTitle, projectLabel, pushToast, repoPath])

  const moveFocusGrid = useCallback(
    (axis: 'vertical' | 'horizontal', delta: number) => {
      if (allVisibleCardIds.length === 0) return
      let colIdx = -1
      let rowIdx = -1
      if (activeCardId) {
        for (let c = 0; c < navColumns.length; c++) {
          const r = navColumns[c].indexOf(activeCardId)
          if (r !== -1) {
            colIdx = c
            rowIdx = r
            break
          }
        }
      }
      if (colIdx === -1) {
        focusCardById(allVisibleCardIds[0])
        return
      }
      if (axis === 'vertical') {
        const col = navColumns[colIdx]
        const nextRow = Math.max(0, Math.min(col.length - 1, rowIdx + delta))
        focusCardById(col[nextRow])
        return
      }
      // Horizontal: step to next non-empty column in the requested direction.
      for (let c = colIdx + delta; c >= 0 && c < navColumns.length; c += delta) {
        if (navColumns[c].length > 0) {
          const nextRow = Math.min(rowIdx, navColumns[c].length - 1)
          focusCardById(navColumns[c][nextRow])
          return
        }
      }
    },
    [activeCardId, allVisibleCardIds, focusCardById, navColumns],
  )

  // Listen for useVimNav's `board:cursor` events when board is the logical pane.
  useEffect(() => {
    const onBoardCursor = (event: Event) => {
      const detail = (event as CustomEvent<{ delta?: number; axis?: 'vertical' | 'horizontal' }>).detail
      if (!detail?.axis || typeof detail.delta !== 'number') return
      moveFocusGrid(detail.axis, detail.delta)
    }
    window.addEventListener('board:cursor', onBoardCursor as EventListener)
    return () => window.removeEventListener('board:cursor', onBoardCursor as EventListener)
  }, [moveFocusGrid])

  const doneFooter = (total: number) => total > DONE_DEFAULT_LIMIT ? (
    <button type="button" className="bs-show-more-btn" onClick={() => setShowAllDone(prev => !prev)}>
      {showAllDone ? `Show newest ${DONE_DEFAULT_LIMIT}` : `Show all ${total}`}
    </button>
  ) : null

  // Keyboard navigation directly on the board element (roving tabindex model).
  // Stop propagation ONLY for keys handled here so Space leader, Cmd+K palette,
  // Cmd+P, and Shift+Tab still reach useVimNav untouched.
  const handleBoardKeyDown: KeyboardEventHandler<HTMLDivElement> = event => {
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return
    if (isEditableElement(event.target)) return

    const key = event.key
    // A focused button answers to Enter itself: Cancel must not close the ticket.
    // Stopped here, or the window listener would open the current card instead.
    if (key === 'Enter' && event.target instanceof Element && event.target.closest('button, a')) { event.stopPropagation(); return }
    const active = activeCardId ? graph.byId.get(activeCardId) ?? null : null

    if (confirmCloseId) {
      if (key === 'Enter') {
        const pending = graph.byId.get(confirmCloseId)
        event.preventDefault()
        event.stopPropagation()
        if (pending) handleConfirmClose(pending)
        return
      }
      if (key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        setConfirmCloseId(null)
        return
      }
    }

    if (key === 'Escape' && readerSide) {
      event.preventDefault()
      event.stopPropagation()
      setReaderSide(null)
      return
    }

    if (key === 'j' || key === 'ArrowDown') {
      event.preventDefault()
      event.stopPropagation()
      moveFocusGrid('vertical', 1)
      return
    }
    if (key === 'k' || key === 'ArrowUp') {
      event.preventDefault()
      event.stopPropagation()
      moveFocusGrid('vertical', -1)
      return
    }
    if (key === 'h' || key === 'ArrowLeft') {
      event.preventDefault()
      event.stopPropagation()
      moveFocusGrid('horizontal', -1)
      return
    }
    if (key === 'l' || key === 'ArrowRight') {
      event.preventDefault()
      event.stopPropagation()
      moveFocusGrid('horizontal', 1)
      return
    }
    if (key === '/') {
      event.preventDefault()
      event.stopPropagation()
      filterInputRef.current?.focus()
      filterInputRef.current?.select()
      return
    }
    if (key === 'g' && !event.shiftKey) {
      event.preventDefault()
      event.stopPropagation()
      cycleBoardGroupBy()
      return
    }
    if (key === 'Enter' && active) {
      event.preventDefault()
      event.stopPropagation()
      handleOpenIssue(active)
      return
    }
    if (key === 's' && active && active.status !== 'in_progress' && active.status !== 'closed') {
      event.preventDefault()
      event.stopPropagation()
      handleStartIssue(active)
      return
    }
    if (key === 'x' && active && active.status !== 'closed') {
      event.preventDefault()
      event.stopPropagation()
      setConfirmCloseId(active.id)
      return
    }
    if ((key === '1' || key === '2' || key === '3' || key === '4') && active) {
      event.preventDefault()
      event.stopPropagation()
      const target = BOARD_COLUMNS[Number(key) - 1]?.id
      if (target) void moveIssueToColumn(active, target)
    }
  }

  const nowMs = useMemo(() => Date.now(), [localSnap])

  const renderCard = useCallback(
    (issue: Issue, opts?: { hideEpicChip?: boolean }) => {
      const kind = classifyBoardItem(issue, graph)
      const waitingFor = kind === 'blocked' ? (graph.openBlockersById.get(issue.id) ?? []) : []
      const unblocksList = unblockedIssues(issue, graph)
      const epicId = graph.epicOfId.get(issue.id)
      const epicTitle =
        !opts?.hideEpicChip && epicId && epicId !== issue.id
          ? (graph.byId.get(epicId)?.title ?? null)
          : null
      const pane = paneByTicket.get(issue.id)
      const staleLabel = formatStaleness(stalenessDays(issue, nowMs))

      return (
        <Card
          key={issue.id}
          issue={issue}
          onOpen={handleOpenIssue}
          compact={prefs.density === 'compact'}
          itemKind={kind}
          waitingFor={waitingFor}
          unblocksList={unblocksList}
          epicTitle={epicTitle}
          staleLabel={staleLabel}
          isFocused={activeCardId === issue.id}
          isHighlighted={highlightedCardId === issue.id}
          isMoved={movedCardId === issue.id}
          confirmingClose={confirmCloseId === issue.id}
          tabIndex={activeCardId === issue.id ? 0 : -1}
          onFocusCard={setFocusedCardId}
          onRead={readCard}
          agentName={AGENT_NAME[prefs.agent]}
          onGive={(kind === 'ready' || kind === 'in_progress') && !pane ? handleGive : undefined}
          paneState={pane && issue.status !== 'closed' ? pane.state : null}
          paneLabel={pane ? WORK_LABEL[pane.state] : undefined}
          onGoToPane={pane ? () => goToPane(pane.paneId) : undefined}
          onRequestClose={item => setConfirmCloseId(item.id)}
          onConfirmClose={handleConfirmClose}
          onCancelClose={() => setConfirmCloseId(null)}
          onJumpToIssue={handleJumpToIssue}
          cardRef={el => registerCardRef(issue.id, el)}
        />
      )
    },
    [
      activeCardId,
      confirmCloseId,
      graph,
      handleConfirmClose,
      handleJumpToIssue,
      handleOpenIssue,
      handleGive,
      goToPane,
      paneByTicket,
      prefs.agent,
      readCard,
      highlightedCardId,
      movedCardId,
      nowMs,
      prefs.density,
      registerCardRef,
    ],
  )

  const renderInlineAddSlot = () => {
    if (!addingReady) return null
    return (
      <div className="bs-inline-add">
        <input
          ref={addInputRef}
          type="text"
          className="bs-inline-add-input"
          aria-label="New ticket title"
          placeholder="New ticket title..."
          value={newTitle}
          disabled={creating}
          onChange={e => setNewTitle(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter') {
              e.preventDefault()
              e.stopPropagation()
              void handleCreateReady()
            } else if (e.key === 'Escape') {
              e.preventDefault()
              e.stopPropagation()
              setAddingReady(false)
              setNewTitle('')
              addBtnRef.current?.focus()
            }
          }}
        />
        <div className="bs-inline-add-hint">Enter to create · Esc to cancel</div>
      </div>
    )
  }

  const readyAddButton = (
    <button
      ref={addBtnRef}
      type="button"
      className="bs-col-add-btn"
      aria-label="Add ticket to Ready"
      title="Add ticket to Ready"
      onClick={() => setAddingReady(prev => !prev)}
    >
      <span className="codicon codicon-add" aria-hidden="true" />
    </button>
  )

  const error = snap.error
  const loaded = snap.loaded
  const noBeadsDb = loaded && snap.noDb && !error
  const totalCount = localSnap.all.length
  // Kept while loading or after an error, so the Board does not jump.
  const hasTickets = totalCount > 0 || !loaded || Boolean(error)
  const reading = activeCardId ? graph.byId.get(activeCardId) ?? null : null
  const headerStatus = !loaded
    ? 'loading…'
    : error
      ? 'error'
      : noBeadsDb
        ? 'no list yet'
        : query.trim()
          ? `${filteredIssues.length} of ${totalCount} tickets`
          : `${totalCount} ${totalCount === 1 ? 'ticket' : 'tickets'}`

  const gridModifier =
    prefs.groupBy === 'status'
      ? prefs.hideDone
        ? ' bs-board-grid--3'
        : ' bs-board-grid--4'
      : ''

  return (
    <div
      className="bs-board-root"
      onMouseDown={() => setFocused('board')}
      onFocus={() => setFocused('board')}
      onKeyDown={handleBoardKeyDown}
      tabIndex={allVisibleCardIds.length === 0 ? 0 : -1}
      aria-label={`Board for ${projectName ?? projectId}`}
    >
      {/* Header */}
      <div className="bs-board-header">
        <div className="bs-board-title-group">
          <span className="bs-board-title-name">{projectName ?? projectId} · Board</span>
          <span className="bs-board-status">· {headerStatus}</span>
        </div>
        {error && <span className="bs-board-error">{error}</span>}
      </div>

      <BoardWork repoPath={repoPath} folderName={projectName ?? projectId} issues={localSnap.all} loaded={loaded} noTickets={noBeadsDb} projectLabel={projectLabel} running={running} toast={pushToast} />

      {/* Toolbar: nothing to sort or search until there is a ticket. */}
      {hasTickets && <div className="bs-board-toolbar" role="toolbar" aria-label="Board controls">
        <div className="bs-board-search">
          <span className="codicon codicon-search bs-board-search-icon" aria-hidden="true" />
          <input
            ref={filterInputRef}
            type="search"
            className="bs-board-search-input"
            aria-label="Filter board tickets"
            placeholder="Filter (/)"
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
              className="bs-board-search-clear"
              aria-label="Clear board filter"
              onClick={() => {
                setQuery('')
                filterInputRef.current?.focus()
              }}
            >
              <span className="codicon codicon-close" aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="bs-board-controls">
          <div className="bs-segmented" role="group" aria-label="Group board by">
            {GROUP_OPTIONS.map(opt => (
              <button
                key={opt.id}
                type="button"
                className={`bs-segmented-btn${prefs.groupBy === opt.id ? ' bs-segmented-btn--active' : ''}`}
                aria-pressed={prefs.groupBy === opt.id}
                onClick={() => setBoardPreferences({ groupBy: opt.id })}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            className={`bs-board-toggle${prefs.density === 'compact' ? ' bs-board-toggle--active' : ''}`}
            aria-pressed={prefs.density === 'compact'}
            aria-label={prefs.density === 'compact' ? 'Switch to comfortable cards' : 'Switch to compact cards'}
            onClick={() =>
              setBoardPreferences({
                density: prefs.density === 'compact' ? 'comfortable' : 'compact',
              })
            }
          >
            {prefs.density === 'compact' ? 'Compact' : 'Comfortable'}
          </button>

          <button
            type="button"
            className={`bs-board-toggle${prefs.hideDone ? ' bs-board-toggle--active' : ''}`}
            aria-pressed={prefs.hideDone}
            onClick={() => setBoardPreferences({ hideDone: !prefs.hideDone })}
          >
            Hide done
          </button>
        </div>
      </div>}

      {/* Next Up strip — hidden when nothing is ready, or when the Ready column is short enough to be the same list */}
      {nextUp.length > 0 && (
        <section className="bs-next-up" aria-label="Next up">
          <div className="bs-next-up-head">
            <span className="codicon codicon-target" aria-hidden="true" />
            <span>Next up</span>
          </div>
          <div className="bs-next-up-list">
            {nextUp.map(entry => (
              <div key={entry.issue.id} className="bs-next-up-item">
                <div className="bs-next-up-top">
                  <PriorityBadge priority={entry.issue.priority} compact />
                  <button
                    type="button"
                    className="bs-next-up-title-btn"
                    onClick={() => handleOpenIssue(entry.issue)}
                    title={entry.issue.title}
                  >
                    {entry.issue.title}
                  </button>
                  <span className="bs-card-id">{entry.issue.id}</span>
                </div>
                <div className="bs-next-up-bottom">
                  <span className="bs-next-up-reason">{entry.reason}</span>
                  <button
                    type="button"
                    className="bs-next-up-start"
                    aria-label={`Give ${entry.issue.id} to ${AGENT_NAME[prefs.agent]}`}
                    onClick={() => handleGive(entry.issue)}
                  >
                    Give to {AGENT_NAME[prefs.agent]}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Main board area */}
      <DndContext
        sensors={sensors}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
        onDragCancel={() => setActiveIssue(null)}
      >
        {!hasTickets ? null : prefs.groupBy === 'epic' ? (
          <div className="bs-swimlanes" aria-label="Epic swimlanes">
            {epicSwimlanes.length === 0 ? (
              <div className="bs-column-empty">No matching tickets.</div>
            ) : (
              epicSwimlanes.map(lane => {
                const collapsed = Boolean(collapsedLanes[lane.id])
                return (
                  <section
                    key={lane.id}
                    className={`bs-swimlane${collapsed ? ' bs-swimlane--collapsed' : ''}`}
                    aria-label={lane.title}
                  >
                    <div className="bs-swimlane-head">
                      <button
                        type="button"
                        className="bs-swimlane-toggle"
                        aria-expanded={!collapsed}
                        aria-label={`${collapsed ? 'Expand' : 'Collapse'} ${lane.title}`}
                        onClick={() =>
                          setCollapsedLanes(prev => ({ ...prev, [lane.id]: !prev[lane.id] }))
                        }
                      >
                        <span
                          className={`codicon ${collapsed ? 'codicon-chevron-right' : 'codicon-chevron-down'}`}
                          aria-hidden="true"
                        />
                      </button>
                      {lane.epic ? (
                        <button
                          type="button"
                          className="bs-swimlane-title-btn"
                          onClick={() => handleOpenIssue(lane.epic!)}
                        >
                          <span className="codicon codicon-milestone" aria-hidden="true" />
                          <span>{lane.title}</span>
                          <span className="bs-card-id">{lane.epic.id}</span>
                        </button>
                      ) : (
                        <span className="bs-swimlane-title-static">{lane.title}</span>
                      )}
                      <div className="bs-swimlane-progress">
                        <div
                          className="bs-progress-track"
                          role="progressbar"
                          aria-label={`${lane.title} progress`}
                          aria-valuenow={lane.done}
                          aria-valuemin={0}
                          aria-valuemax={lane.total}
                        >
                          <div className="bs-progress-fill" style={{ width: `${lane.percent}%` }} />
                        </div>
                        <span>
                          {lane.done}/{lane.total}
                        </span>
                      </div>
                    </div>

                    {!collapsed && (
                      <div className={`bs-swimlane-cols${prefs.hideDone ? ' bs-swimlane-cols--3' : ''}`}>
                        {BOARD_COLUMNS
                          .filter(col => !(prefs.hideDone && col.id === 'done'))
                          .map(col => {
                            const fullItems = lane.columns[col.id]
                            const visibleItems =
                              col.id === 'done' && !showAllDone
                                ? fullItems.slice(0, DONE_DEFAULT_LIMIT)
                                : fullItems
                            return (
                              <Column
                                key={`${lane.id}:${col.id}`}
                                id={`lane:${lane.id}:col:${col.id}`}
                                title={col.title}
                                count={fullItems.length}
                                items={visibleItems}
                                estimatedItemHeight={prefs.density === 'compact' ? 58 : 96}
                                renderItem={issue => renderCard(issue, { hideEpicChip: true })}
                                emptyText="Empty"
                                footerSlot={col.id === 'done' ? doneFooter(fullItems.length) : null}
                              />
                            )
                          })}
                      </div>
                    )}
                  </section>
                )
              })
            )}
          </div>
        ) : (
          <div className={`bs-board-grid${gridModifier}`}>
            {statusOrFlatColumns.map(col => {
              const isDoneCol = col.columnId === 'done'
              const isReadyCol = col.columnId === 'ready'
              const totalInCol = col.items.length
              const truncated = isDoneCol && !showAllDone && totalInCol > DONE_DEFAULT_LIMIT
              const visibleItems = truncated ? col.items.slice(0, DONE_DEFAULT_LIMIT) : col.items
              const footer = isDoneCol ? doneFooter(totalInCol) : null

              return (
                <Column
                  key={col.id}
                  id={col.id}
                  title={col.title}
                  count={totalInCol}
                  items={visibleItems}
                  estimatedItemHeight={prefs.density === 'compact' ? 58 : 96}
                  renderItem={issue => renderCard(issue)}
                  headerAction={isReadyCol ? readyAddButton : undefined}
                  topSlot={isReadyCol ? renderInlineAddSlot() : undefined}
                  footerSlot={footer}
                  droppableDisabled={prefs.groupBy !== 'status'}
                />
              )
            })}
          </div>
        )}

        <DragOverlay>
          {activeIssue ? <Card issue={activeIssue} onOpen={handleOpenIssue} compact={prefs.density === 'compact'} /> : null}
        </DragOverlay>
      </DndContext>

      {reading && readerSide && <BoardReader issue={reading} side={readerSide} status={statusLabelText(reading.status, classifyBoardItem(reading, graph))}
        waitingFor={graph.openBlockersById.get(reading.id) ?? []} unblocks={unblockedIssues(reading, graph)} agent={prefs.agent}
        pane={paneByTicket.get(reading.id) ?? null} canGive={['ready', 'in_progress'].includes(classifyBoardItem(reading, graph))}
        onGive={() => handleGive(reading)} onGoTo={() => goToPane(paneByTicket.get(reading.id)!.paneId)} onOpen={() => handleOpenIssue(reading)}
        onJump={handleJumpToIssue} onClose={() => setReaderSide(null)} />}

      {/* One-line key hint */}
      {hasTickets && <div className="bs-board-keyhint" aria-label="Board keyboard shortcuts">
        <kbd>h/j/k/l</kbd> move · <kbd>Enter</kbd> open · <kbd>s</kbd> mark started · <kbd>x</kbd> done · <kbd>1-4</kbd> column · <kbd>/</kbd> filter · <kbd>g</kbd> group
      </div>}

      {toasts.length > 0 && (
        <div className="bs-board-toasts" role="status" aria-live="polite">
          {toasts.map(toast => (
            <div
              key={toast.id}
              className={`bs-board-toast${toast.kind === 'error' ? ' bs-board-toast--error' : ''}`}
            >
              {toast.text}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// Issue detail dialog ("bd view") with graph walking: clickable parent,
// blockers, dependents, and children (each showing its status) plus a Back
// button after jumping across tickets.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { bdShow, type Issue } from '../types/issue'
import { BeadActions } from './BeadActions'
import { beadToDraft, openTodoistDraft, useTodoistPreferences } from '../lib/todoist'
import { useBdSnapshot } from '../lib/bdCache'
import { buildBoardGraph, classifyBoardItem } from './board/boardLogic'
import { PriorityBadge, statusLabelText } from './board/IssueBadges'
import './board/board.css'

interface Props {
  repoPath: string
}

interface OpenState {
  id: string
  issue: Issue | null
  error: string | null
  loading: boolean
}

function dedupe(ids: string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const id of ids) {
    if (!id || seen.has(id)) continue
    seen.add(id)
    out.push(id)
  }
  return out
}

export function IssueDetail({ repoPath }: Props) {
  const [open, setOpen] = useState<OpenState | null>(null)
  const [history, setHistory] = useState<string[]>([])
  const card = useRef<HTMLDivElement>(null)
  const todoist = useTodoistPreferences()
  const snap = useBdSnapshot(repoPath)
  const graph = useMemo(() => buildBoardGraph(snap.all, snap.ready), [snap.all, snap.ready])

  const closeDialog = useCallback(() => {
    setOpen(null)
    setHistory([])
  }, [])

  useEffect(() => {
    closeDialog()
  }, [repoPath, closeDialog])

  useEffect(() => {
    if (!open) return
    const previous = document.activeElement as HTMLElement | null
    card.current?.focus()
    return () => {
      if (previous?.isConnected) previous.focus()
    }
  }, [open?.id])

  useEffect(() => {
    const onOpen = (e: Event) => {
      const detail = (e as CustomEvent).detail as { id?: string; repoPath?: string } | undefined
      if (detail?.repoPath && detail.repoPath !== repoPath) return
      const id = detail?.id
      if (!id) return
      setHistory([])
      setOpen({ id, issue: null, error: null, loading: true })
    }
    window.addEventListener('issue:open', onOpen as EventListener)
    return () => window.removeEventListener('issue:open', onOpen as EventListener)
  }, [repoPath])

  // Fetch full issue details via bd_show whenever a new id is opened.
  useEffect(() => {
    if (!open || !open.loading) return
    let cancelled = false
    ;(async () => {
      try {
        const issue = await bdShow(repoPath, open.id)
        if (cancelled) return
        setOpen(o => (o && o.id === issue.id ? { ...o, issue, loading: false } : o))
      } catch (err) {
        if (cancelled) return
        setOpen(o => (o ? { ...o, error: String(err), loading: false } : o))
      }
    })()
    return () => {
      cancelled = true
    }
  }, [open, repoPath])

  // Escape closes the dialog.
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        closeDialog()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open, closeDialog])

  const jumpTo = useCallback((targetId: string) => {
    setOpen(current => {
      if (!current || current.id === targetId) return current
      setHistory(prev => [...prev, current.id])
      return { id: targetId, issue: null, error: null, loading: true }
    })
  }, [])

  const goBack = useCallback(() => {
    setHistory(prev => {
      if (prev.length === 0) return prev
      const previousId = prev[prev.length - 1]
      setOpen({ id: previousId, issue: null, error: null, loading: true })
      return prev.slice(0, -1)
    })
  }, [])

  const links = useMemo(() => {
    if (!open?.issue) {
      return { parentId: null, blockerIds: [], dependentIds: [], childIds: [], relatedIds: [] }
    }
    const issue = open.issue
    const rel = graph.relations.get(issue.id)
    const deps = issue.dependencies ?? []

    const parentFromDeps = deps.find(d => d.issue_id === issue.id && d.type === 'parent-child')?.depends_on_id ?? null
    const parentId = rel?.parent ?? issue.parent ?? parentFromDeps

    const blockerIds = dedupe([
      ...(rel?.blockedBy ?? []),
      ...deps
        .filter(d => d.issue_id === issue.id && (!d.type || d.type === 'blocks'))
        .map(d => d.depends_on_id),
    ]).filter(id => id !== issue.id)

    const dependentIds = dedupe(rel?.blocks ?? []).filter(id => id !== issue.id)
    const childIds = dedupe(rel?.children ?? []).filter(id => id !== issue.id)
    const relatedIds = dedupe([
      ...(rel?.related ?? []),
      ...deps
        .filter(d => d.issue_id === issue.id && d.type && d.type !== 'blocks' && d.type !== 'parent-child')
        .map(d => d.depends_on_id),
    ]).filter(id => id !== issue.id)

    return { parentId, blockerIds, dependentIds, childIds, relatedIds }
  }, [graph.relations, open?.issue])

  if (!open) return null

  const renderIssueLink = (targetId: string, relationLabel: string) => {
    const target = graph.byId.get(targetId)
    const kind = target ? classifyBoardItem(target, graph) : undefined
    const statusText = target ? statusLabelText(target.status, kind) : 'Unknown'
    const statusClass = target ? `bs-detail-link-status--${target.status}` : ''

    return (
      <button
        key={`${relationLabel}:${targetId}`}
        type="button"
        className="bs-detail-link"
        aria-label={`Open ${relationLabel} ${targetId}${target ? `: ${target.title}` : ''}`}
        onClick={() => jumpTo(targetId)}
      >
        <span className="bs-detail-link-id">{targetId}</span>
        {target && <span>{target.title}</span>}
        <span className={`bs-detail-link-status ${statusClass}`}>{statusText}</span>
      </button>
    )
  }

  const hasGraphLinks =
    Boolean(links.parentId) ||
    links.blockerIds.length > 0 ||
    links.dependentIds.length > 0 ||
    links.childIds.length > 0 ||
    links.relatedIds.length > 0

  return (
    <div className="bs-detail-backdrop" onClick={closeDialog}>
      <div
        className="bs-detail-card"
        onClick={e => e.stopPropagation()}
        role="dialog"
        aria-label="issue detail"
        aria-modal="true"
        ref={card}
        tabIndex={-1}
        onKeyDown={event => {
          if (event.key !== 'Tab') return
          const nodes = Array.from(
            card.current?.querySelectorAll<HTMLElement>(
              'button:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex="0"]',
            ) ?? [],
          )
          const first = nodes[0]
          const last = nodes[nodes.length - 1]
          if (event.shiftKey && (document.activeElement === first || document.activeElement === card.current)) {
            event.preventDefault()
            last?.focus()
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault()
            first?.focus()
          }
        }}
      >
        <div className="bs-detail-head">
          {history.length > 0 && (
            <button
              type="button"
              className="bs-detail-back"
              aria-label={`Back to ${history[history.length - 1]}`}
              onClick={goBack}
            >
              <span className="codicon codicon-arrow-left" aria-hidden="true" />
              Back
            </button>
          )}
          <span className="bs-detail-id">{open.id}</span>
          <button
            className="bs-detail-x"
            type="button"
            onClick={closeDialog}
            aria-label="close"
          >
            x
          </button>
        </div>

        {open.loading && <div className="bs-detail-loading">loading…</div>}

        {open.error && (
          <div className="bs-detail-error">
            failed to load {open.id}: {open.error}
          </div>
        )}

        {open.issue && (
          <div className="bs-detail-body">
            <div className="bs-detail-title">{open.issue.title}</div>
            <div className="bs-detail-meta">
              <span>{statusLabelText(open.issue.status, classifyBoardItem(open.issue, graph))}</span>
              <PriorityBadge priority={open.issue.priority} compact />
              <span>{open.issue.issue_type}</span>
              {open.issue.assignee && <span>@{open.issue.assignee}</span>}
            </div>

            {open.issue.labels && open.issue.labels.length > 0 && (
              <div className="bs-detail-labels">
                {open.issue.labels.map(label => (
                  <span key={label} className="bs-detail-label">
                    {label}
                  </span>
                ))}
              </div>
            )}

            {hasGraphLinks && (
              <div className="bs-detail-graph" aria-label="Ticket relationships">
                {links.parentId && (
                  <div className="bs-detail-graph-row">
                    <span className="bs-detail-graph-label">Parent</span>
                    {renderIssueLink(links.parentId, 'parent')}
                  </div>
                )}
                {links.blockerIds.length > 0 && (
                  <div className="bs-detail-graph-row">
                    <span className="bs-detail-graph-label">Blocked by</span>
                    {links.blockerIds.map(id => renderIssueLink(id, 'blocker'))}
                  </div>
                )}
                {links.dependentIds.length > 0 && (
                  <div className="bs-detail-graph-row">
                    <span className="bs-detail-graph-label">Dependents</span>
                    {links.dependentIds.map(id => renderIssueLink(id, 'dependent'))}
                  </div>
                )}
                {links.childIds.length > 0 && (
                  <div className="bs-detail-graph-row">
                    <span className="bs-detail-graph-label">Children</span>
                    {links.childIds.map(id => renderIssueLink(id, 'child'))}
                  </div>
                )}
                {links.relatedIds.length > 0 && (
                  <div className="bs-detail-graph-row">
                    <span className="bs-detail-graph-label">Related</span>
                    {links.relatedIds.map(id => renderIssueLink(id, 'related'))}
                  </div>
                )}
              </div>
            )}

            {open.issue.description && (
              <pre className="bs-detail-desc">{open.issue.description}</pre>
            )}
            {open.issue.acceptance_criteria && (
              <>
                <h3>Acceptance criteria</h3>
                <pre className="bs-detail-desc">{open.issue.acceptance_criteria}</pre>
              </>
            )}
            {open.issue.notes && (
              <>
                <h3>Notes</h3>
                <pre className="bs-detail-desc">{open.issue.notes}</pre>
              </>
            )}
            <div className="bs-detail-counts">
              deps={open.issue.dependency_count} · dependents=
              {open.issue.dependent_count} · comments={open.issue.comment_count}
            </div>
            {todoist.enabled && (
              <button type="button" onClick={() => openTodoistDraft(beadToDraft(open.issue!))}>
                Add to Todoist
              </button>
            )}
            <BeadActions
              key={open.id}
              repoPath={repoPath}
              id={open.id}
              onChanged={() =>
                setOpen(current => (current ? { ...current, loading: true, error: null } : current))
              }
            />
          </div>
        )}
      </div>
    </div>
  )
}

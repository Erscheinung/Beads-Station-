// Quick-capture Request modal (Cmd+Shift+N from Terminal or Designer).
// Creates a bead via bdCreate (and optional bdNote for context/parent epic).
// "Save & open in Session" hands the created ticket to SessionView without
// starting any agent automatically (launch-on-intent preserved).

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { bdCreate, bdNote, bdShow, type Issue } from '../../types/issue'
import { useBdSnapshot } from '../../lib/bdCache'
import { openDesignerView } from '../../state/designerNav'
import { applyTemplate, lastTemplate, rememberTemplate, REQUEST_TEMPLATES, type RequestTemplateId } from './requestTemplates'

let modalOpen = false
const listeners = new Set<() => void>()

export function openNewRequestModal(): void {
  if (modalOpen) return
  modalOpen = true
  listeners.forEach(l => l())
}

export function closeNewRequestModal(): void {
  if (!modalOpen) return
  modalOpen = false
  listeners.forEach(l => l())
}

export function useNewRequestModalOpen(): boolean {
  return useSyncExternalStore(
    l => { listeners.add(l); return () => { listeners.delete(l) } },
    () => modalOpen,
    () => false,
  )
}

export type RequestPriority = '1' | '2' | '3' | '4'

export function formatRequestNotes(context: string, parentEpic: string): string | null {
  const parts: string[] = []
  if (parentEpic.trim()) parts.push(`Parent epic: ${parentEpic.trim()}`)
  if (context.trim()) parts.push(`Designer request context:\n${context.trim()}`)
  return parts.length > 0 ? parts.join('\n\n') : null
}

/** Pending ticket handed from Quick Capture to DesignerShell Session view. */
let pendingSessionIssue: Issue | null = null
const sessionTicketListeners = new Set<() => void>()

export function handTicketToSession(issue: Issue): void {
  pendingSessionIssue = issue
  sessionTicketListeners.forEach(l => l())
}

export function consumePendingSessionTicket(): Issue | null {
  const next = pendingSessionIssue
  pendingSessionIssue = null
  return next
}

export function subscribePendingSessionTicket(listener: () => void): () => void {
  sessionTicketListeners.add(listener)
  return () => { sessionTicketListeners.delete(listener) }
}

export function NewRequestModal({ repoPath }: { repoPath: string }) {
  const open = useNewRequestModalOpen()
  const snap = useBdSnapshot(open ? repoPath : '')
  const epics = useMemo(
    () => snap.all.filter(item => item.issue_type === 'epic' && item.status !== 'closed'),
    [snap.all],
  )

  const [title, setTitle] = useState('')
  const [context, setContext] = useState('')
  const [priority, setPriority] = useState<RequestPriority>('2')
  const [parentEpic, setParentEpic] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [templateId, setTemplateId] = useState<RequestTemplateId>(() => lastTemplate().id)
  const titleRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!open) return
    setError(null)
    // Start from the template used last time, unless something is already written.
    const last = lastTemplate()
    setTemplateId(last.id)
    setContext(current => applyTemplate(current, last))
    const frame = requestAnimationFrame(() => titleRef.current?.focus())
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        closeNewRequestModal()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [open])

  if (!open) return null

  const submit = async (openInSession: boolean) => {
    const cleanTitle = title.trim()
    if (!cleanTitle || !repoPath || busy) return
    setBusy(true)
    setError(null)
    try {
      const id = await bdCreate(repoPath, cleanTitle, priority)
      const note = formatRequestNotes(context, parentEpic)
      if (note) await bdNote(repoPath, id, note)

      if (openInSession) {
        let created: Issue
        try {
          created = await bdShow(repoPath, id)
        } catch {
          created = {
            id,
            title: cleanTitle,
            description: context.trim(),
            status: 'open',
            priority: Number(priority),
            issue_type: 'task',
            assignee: null,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            closed_at: null,
            dependency_count: 0,
            dependent_count: 0,
            dependencies: [],
            acceptance_criteria: null,
            notes: note,
            parent: parentEpic.trim() || null,
            comment_count: 0,
            labels: [],
          }
        }
        handTicketToSession(created)
        openDesignerView('session')
      }

      setTitle('')
      setContext('')
      setPriority('2')
      setParentEpic('')
      closeNewRequestModal()
    } catch (failure) {
      setError(String(failure))
    } finally {
      setBusy(false)
    }
  }

  return createPortal(
    <div
      className="du-modal__backdrop"
      data-testid="new-request-modal"
      role="dialog"
      aria-modal="true"
      aria-label="New request"
      onMouseDown={e => { if (e.target === e.currentTarget) closeNewRequestModal() }}
    >
      <div className="du-modal__sheet">
        <header className="du-modal__header">
          <div>
            <p className="du-modal__eyebrow">NEW REQUEST</p>
            <h3 className="du-modal__title">Capture an outcome</h3>
          </div>
          <button type="button" className="du-btn" onClick={closeNewRequestModal} aria-label="Close new request">Close</button>
        </header>

        {!repoPath && (
          <p role="alert" className="du-modal__error">Open a workspace first to create a request.</p>
        )}

        <label className="du-modal__field">
          <span>Title</span>
          <input
            ref={titleRef}
            className="du-modal__input"
            value={title}
            onChange={e => setTitle(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void submit(false) } }}
            placeholder="What outcome do you need?"
          />
        </label>

        <div className="du-modal__templates" role="group" aria-label="Template">
          {REQUEST_TEMPLATES.map(template => (
            <button key={template.id} type="button" className="du-chip du-chip--filter" aria-pressed={templateId === template.id}
              onClick={() => { setTemplateId(template.id); rememberTemplate(template.id); setContext(current => applyTemplate(current, template)) }}>
              {template.label}
            </button>
          ))}
        </div>

        <label className="du-modal__field">
          <span>Context and acceptance criteria</span>
          <textarea
            className="du-modal__textarea"
            value={context}
            onChange={e => setContext(e.target.value)}
            placeholder="Constraints, references, what done looks like"
          />
        </label>

        <div className="du-modal__row">
          <label className="du-modal__field" style={{ flex: '0 0 150px' }}>
            <span>Priority</span>
            <select className="du-modal__input" aria-label="Priority" value={priority} onChange={e => setPriority(e.target.value as RequestPriority)}>
              {/* Same words as the rest of the Designer (beadPresentation PRIORITY_LABEL). */}
              <option value="1">P1 · High</option>
              <option value="2">P2 · Medium</option>
              <option value="3">P3 · Low</option>
              <option value="4">P4 · Backlog</option>
            </select>
          </label>
          <label className="du-modal__field" style={{ flex: 1 }}>
            <span>Parent epic (optional)</span>
            {epics.length > 0 ? (
              <select className="du-modal__input" aria-label="Parent epic" value={parentEpic} onChange={e => setParentEpic(e.target.value)}>
                <option value="">None</option>
                {epics.map(epic => <option key={epic.id} value={epic.id}>{epic.id} · {epic.title}</option>)}
              </select>
            ) : (
              <input
                className="du-modal__input"
                aria-label="Parent epic"
                value={parentEpic}
                onChange={e => setParentEpic(e.target.value)}
                placeholder="Epic ID (optional)"
              />
            )}
          </label>
        </div>

        {error && <p role="alert" className="du-modal__error">{error}</p>}

        <footer className="du-modal__actions">
          <button type="button" className="du-btn" onClick={closeNewRequestModal} disabled={busy}>Cancel</button>
          <button type="button" className="du-btn" disabled={!title.trim() || !repoPath || busy} onClick={() => void submit(false)}>
            {busy ? 'Saving…' : 'Save'}
          </button>
          <button type="button" className="du-btn du-btn--primary" disabled={!title.trim() || !repoPath || busy} onClick={() => void submit(true)}>
            Save & open in Session
          </button>
        </footer>
      </div>
    </div>,
    document.body,
  )
}

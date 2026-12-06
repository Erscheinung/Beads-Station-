import { useEffect, useRef, useState } from 'react'
import { openUrl } from '@tauri-apps/plugin-opener'
import { createTodoistTask, todoistProjects, todoistSections, TODOIST_DRAFT_EVENT, useTodoistPreferences, type CreatedTask, type TodoistDraft, type TodoistNamed } from '../lib/todoist'

const PRIORITIES = [{ value: 4, label: 'P1 urgent' }, { value: 3, label: 'P2 high' }, { value: 2, label: 'P3 medium' }, { value: 1, label: 'P4 normal' }]

/**
 * The editable draft for a Todoist task. It opens only from an explicit action and posts
 * only when Send is clicked (or Cmd/Ctrl+Enter). Plain Enter never sends from the description.
 */
export function TodoistDialog() {
  const prefs = useTodoistPreferences()
  const [draft, setDraft] = useState<TodoistDraft | null>(null)
  const [projects, setProjects] = useState<TodoistNamed[]>([])
  const [sections, setSections] = useState<TodoistNamed[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [created, setCreated] = useState<CreatedTask | null>(null)
  const sending = useRef(false)

  useEffect(() => {
    const onDraft = (event: Event) => {
      setDraft((event as CustomEvent<TodoistDraft>).detail)
      setCreated(null); setError('')
    }
    window.addEventListener(TODOIST_DRAFT_EVENT, onDraft)
    return () => window.removeEventListener(TODOIST_DRAFT_EVENT, onDraft)
  }, [])

  const open = draft !== null && prefs.enabled
  useEffect(() => {
    if (!open) return
    let cancelled = false
    todoistProjects().then(list => { if (!cancelled) setProjects(list) }).catch(e => { if (!cancelled) setError(String(e)) })
    return () => { cancelled = true }
  }, [open])
  const projectId = draft?.projectId ?? ''
  useEffect(() => {
    if (!open || !projectId) { setSections([]); return }
    let cancelled = false
    todoistSections(projectId).then(list => { if (!cancelled) setSections(list) }).catch(() => { if (!cancelled) setSections([]) })
    return () => { cancelled = true }
  }, [open, projectId])

  if (!open || !draft) return null
  const close = () => { setDraft(null); setCreated(null); setError('') }
  const update = (patch: Partial<TodoistDraft>) => setDraft(current => current && { ...current, ...patch })
  async function send() {
    if (sending.current || !draft || !draft.title.trim()) return
    sending.current = true; setBusy(true); setError('')
    try { setCreated(await createTodoistTask(draft)) } catch (e) { setError(String(e)) } finally { sending.current = false; setBusy(false) }
  }

  return (
    <div className="bs-detail-backdrop" onClick={close}>
      <div className="bs-detail-card bs-todoist" role="dialog" aria-modal="true" aria-label="Send to Todoist" onClick={e => e.stopPropagation()}
        onKeyDown={e => {
          if (e.key === 'Escape') { e.stopPropagation(); close() }
          else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); if (!created) void send() }
        }}>
        <div className="bs-detail-title">Send to Todoist</div>
        {created ? <>
          <p role="status">Task created.</p>
          <p><a href={created.url} onClick={e => { e.preventDefault(); void openUrl(created.url) }}>{created.url}</a></p>
          <div className="bs-todoist__actions"><button onClick={() => void openUrl(created.url)}>Open</button><button onClick={close}>Done</button></div>
        </> : <>
          <label className="bs-todoist__field"><span>Title</span><input aria-label="Task title" autoFocus value={draft.title} onChange={e => update({ title: e.target.value })} /></label>
          <label className="bs-todoist__field"><span>Description</span><textarea aria-label="Task description" rows={8} value={draft.description} onChange={e => update({ description: e.target.value })} /></label>
          <label className="bs-todoist__field"><span>Project</span>
            <select aria-label="Project" value={draft.projectId} onChange={e => update({ projectId: e.target.value, sectionId: '' })}>
              <option value="">Inbox</option>
              {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select></label>
          {sections.length > 0 && <label className="bs-todoist__field"><span>Section</span>
            <select aria-label="Section" value={draft.sectionId} onChange={e => update({ sectionId: e.target.value })}>
              <option value="">No section</option>
              {sections.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select></label>}
          <label className="bs-todoist__field"><span>Priority</span>
            <select aria-label="Priority" value={draft.priority} onChange={e => update({ priority: Number(e.target.value) })}>
              {PRIORITIES.map(p => <option key={p.value} value={p.value}>{p.label}</option>)}
            </select></label>
          {error && <p role="alert">{error}</p>}
          <div className="bs-todoist__actions">
            <button onClick={close}>Cancel</button>
            <button disabled={busy || !draft.title.trim()} onClick={() => void send()}>{busy ? 'Sending…' : 'Send (Cmd+Enter)'}</button>
          </div>
        </>}
      </div>
    </div>
  )
}

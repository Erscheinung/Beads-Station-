import { useEffect, useState } from 'react'
import { setTodoistPreferences, sourceLabel, todoistProjects, todoistRemoveToken, todoistSections, todoistSetToken, todoistStatus, useTodoistPreferences, type TodoistNamed, type TodoistStatus } from '../lib/todoist'

export function TodoistSettings() {
  const prefs = useTodoistPreferences()
  const [status, setStatus] = useState<TodoistStatus | null>(null)
  const [token, setToken] = useState('')
  const [error, setError] = useState('')
  const [projects, setProjects] = useState<TodoistNamed[]>([])
  const [sections, setSections] = useState<TodoistNamed[]>([])

  useEffect(() => {
    if (!prefs.enabled) return
    let cancelled = false
    todoistStatus().then(s => { if (!cancelled) setStatus(s) }).catch(e => { if (!cancelled) setError(String(e)) })
    return () => { cancelled = true }
  }, [prefs.enabled])
  const ready = prefs.enabled && status?.configured === true
  useEffect(() => {
    if (!ready) return
    let cancelled = false
    todoistProjects().then(list => { if (!cancelled) { setProjects(list); setError('') } }).catch(e => { if (!cancelled) setError(String(e)) })
    return () => { cancelled = true }
  }, [ready])
  useEffect(() => {
    if (!ready || !prefs.projectId) { setSections([]); return }
    let cancelled = false
    todoistSections(prefs.projectId).then(list => { if (!cancelled) setSections(list) }).catch(() => { if (!cancelled) setSections([]) })
    return () => { cancelled = true }
  }, [ready, prefs.projectId])

  const saveToken = async () => {
    setError('')
    try { setStatus(await todoistSetToken(token)); setToken('') } catch (e) { setError(String(e)) }
  }
  const removeToken = async () => {
    setError('')
    try { setStatus(await todoistRemoveToken()) } catch (e) { setError(String(e)) }
  }

  return <>
    <p className="bs-settings__intro">Off by default. When on, a ticket or a handoff note can be sent to Todoist as a task, but only after you review the draft and click Send. Nothing is ever posted in the background.</p>
    <label className="bs-settings__row"><span>Send tasks and handoffs to Todoist<small>Shows “Add to Todoist” on tickets and “Send handoff to Todoist” after a handoff note is saved.</small></span><input aria-label="Send tasks and handoffs to Todoist" type="checkbox" checked={prefs.enabled} onChange={e => setTodoistPreferences({ enabled: e.target.checked })} /></label>
    {prefs.enabled && <>
      <p className="bs-settings__note" role="status">
        {status === null ? 'Checking the token…'
          : status.configured ? `Token found in ${sourceLabel(status.source)}.`
          : status.problem ? status.problem
          : 'No token yet. Paste a Todoist API token below.'}
      </p>
      {status?.source !== 'omarchy-file' && <label className="bs-settings__row"><span>API token<small>Stored in the macOS Keychain (a private file on other systems). It is never shown again and never leaves this computer except to Todoist.</small></span>
        <input aria-label="Todoist API token" type="password" autoComplete="off" spellCheck={false} value={token} onChange={e => setToken(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && token.trim()) void saveToken() }} />
        <button disabled={!token.trim()} onClick={() => void saveToken()}>Save token</button>
        {status?.configured && <button onClick={() => void removeToken()}>Remove token</button>}
      </label>}
      {ready && <>
        <label className="bs-settings__row"><span>Default project</span><select aria-label="Default Todoist project" value={prefs.projectId} onChange={e => setTodoistPreferences({ projectId: e.target.value, sectionId: '' })}><option value="">Inbox</option>{projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        {sections.length > 0 && <label className="bs-settings__row"><span>Default section</span><select aria-label="Default Todoist section" value={prefs.sectionId} onChange={e => setTodoistPreferences({ sectionId: e.target.value })}><option value="">No section</option>{sections.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>}
        <label className="bs-settings__row"><span>Default priority</span><select aria-label="Default Todoist priority" value={prefs.priority} onChange={e => setTodoistPreferences({ priority: Number(e.target.value) })}><option value={4}>P1 urgent</option><option value={3}>P2 high</option><option value={2}>P3 medium</option><option value={1}>P4 normal</option></select></label>
      </>}
      {error && <p className="bs-settings__note" role="alert">{error}</p>}
    </>}
  </>
}

// Search every Claude and Codex session on this Mac (Code-d2o.6).
//
// Type words; sessions from any folder that contain all of them are listed
// newest first with a snippet. Choosing one opens its folder as a workspace
// and shows the conversation in History. Read-only: nothing is started.
// The search itself is bounded in Rust (transcript_search.rs).

import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { abbreviatePath } from '../lib/abbreviatePath'
import { openFolder, getActiveProjectId } from '../state/projects'
import { openDesignerView } from '../state/designerNav'
import { relativeTime, requestHistoryFocus } from './designer/transcripts'

export interface SearchHit { provider: 'claude' | 'codex'; id: string; cwd: string | null; title: string; snippet: string; role: 'user' | 'assistant'; matches: number; modifiedMs: number }
interface SearchResult { hits: SearchHit[]; filesSearched: number; partial: boolean }

let open = false
const listeners = new Set<() => void>()
export function openSessionSearch(): void { open = true; listeners.forEach(l => l()) }
function close(): void { open = false; listeners.forEach(l => l()) }
function useOpen(): boolean { return useSyncExternalStore(l => { listeners.add(l); return () => { listeners.delete(l) } }, () => open, () => false) }

/** Snippet split around the query words, for highlighting. Pure, for tests. */
export function highlightParts(text: string, query: string): { text: string; mark: boolean }[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean).map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  if (words.length === 0) return [{ text, mark: false }]
  return text.split(new RegExp(`(${words.join('|')})`, 'gi')).filter(Boolean).map(part => ({ text: part, mark: words.some(w => new RegExp(`^${w}$`, 'i').test(part)) }))
}

export function SessionSearch() {
  const visible = useOpen()
  const [query, setQuery] = useState('')
  const [result, setResult] = useState<SearchResult | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [days, setDays] = useState(90)
  const input = useRef<HTMLInputElement>(null)
  const runId = useRef(0)

  useEffect(() => { if (visible) window.setTimeout(() => input.current?.focus(), 0) }, [visible])
  useEffect(() => {
    if (!visible) return
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.stopPropagation(); close() } }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [visible])

  // Search as the user types, after a short pause; an older answer never replaces a newer one.
  useEffect(() => {
    if (!visible) return
    const text = query.trim()
    if (text.replace(/\s/g, '').length < 2) { setResult(null); setBusy(false); return }
    const id = ++runId.current
    setBusy(true)
    const timer = window.setTimeout(() => {
      invoke<SearchResult>('transcripts_search', { query: text, days })
        .then(found => { if (id === runId.current) { setResult(found); setError(null) } })
        .catch(failure => { if (id === runId.current) setError(String(failure)) })
        .finally(() => { if (id === runId.current) setBusy(false) })
    }, 250)
    return () => window.clearTimeout(timer)
  }, [query, days, visible])

  const choose = async (hit: SearchHit) => {
    close()
    if (hit.cwd) {
      try { await openFolder(hit.cwd) } catch { /* the folder is gone: History still opens */ }
    }
    const workspace = getActiveProjectId()
    if (workspace) requestHistoryFocus(workspace, { provider: hit.provider, id: hit.id })
    openDesignerView('history')
  }

  if (!visible) return null
  return <div className="bs-shortcuts__overlay" onMouseDown={close}>
    <div className="bs-shortcuts bs-sessionsearch" role="dialog" aria-label="Search all sessions" data-testid="session-search" onMouseDown={event => event.stopPropagation()}>
      <header>
        <strong>Search all sessions</strong>
        <span>Claude and Codex, every folder, newest first. Read-only. Esc closes.</span>
      </header>
      <div className="bs-sessionsearch__bar">
        <input ref={input} aria-label="Search all sessions" placeholder="Words that must all appear, e.g. stash project.godot" value={query} onChange={event => setQuery(event.target.value)} spellCheck={false} />
        <select aria-label="How far back" value={days} onChange={event => setDays(Number(event.target.value))}>
          <option value={7}>Last week</option>
          <option value={30}>Last month</option>
          <option value={90}>Last 3 months</option>
          <option value={365}>Last year</option>
        </select>
      </div>
      <p className="bs-agentconfig__muted" role="status">
        {error ?? (busy ? 'Searching…' : result ? `${result.hits.length} session${result.hits.length === 1 ? '' : 's'} in ${result.filesSearched} searched${result.partial ? ' (stopped early: narrow the words or the time range)' : ''}` : 'Type at least two letters.')}
      </p>
      <ul className="bs-sessionsearch__hits">
        {result?.hits.map(hit => <li key={`${hit.provider}:${hit.id}`}>
          <button onClick={() => void choose(hit)} data-testid="session-search-hit">
            <span className="bs-sessionsearch__meta">{hit.provider === 'claude' ? 'Claude' : 'Codex'} · {hit.cwd ? abbreviatePath(hit.cwd) : 'unknown folder'} · {relativeTime(hit.modifiedMs)}{hit.matches > 1 ? ` · ${hit.matches} messages` : ''}</span>
            <strong>{hit.title}</strong>
            <span className="bs-sessionsearch__snippet">{hit.role === 'user' ? 'You: ' : ''}{highlightParts(hit.snippet, query).map((part, index) => part.mark ? <mark key={index}>{part.text}</mark> : <span key={index}>{part.text}</span>)}</span>
          </button>
        </li>)}
      </ul>
    </div>
  </div>
}

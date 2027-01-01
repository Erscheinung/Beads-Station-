// The top of the Board: say what should get done, see the agents that are open,
// and pick up the notes already left in the code. All of it works in a folder
// that has never had a ticket.

import { useEffect, useMemo, useRef, useState } from 'react'
import { ProviderMark } from '../ProviderMark'
import { listTranscripts } from '../designer/transcripts'
import { initializeBeads, beadsInitErrorMessage } from '../../lib/beadsInit'
import { openInEditor } from '../../lib/openInEditor'
import { bdCloseIssue, bdCreate, type Issue } from '../../types/issue'
import { invalidate } from '../../lib/bdCache'
import { showPane } from '../../state/paneNotifications'
import { setBoardPreferences, useBoardPreferences } from '../../state/boardPreferences'
import type { LauncherId } from '../../state/sessionPreferences'
import { shownWorkspace } from '../../state/termPanes'
import { AGENT_NAME, WORK_LABEL, boardDrafts, giveToAgent, notePrompt, noteTitle, oneLine, openNotes, useCodeNotes, type CodeNote, type RunningAgent } from '../../lib/boardWork'

/** With tickets below, the notes fold to one line. */
const NOTES_SHOWN = 3

export function BoardWork({ repoPath, folderName, issues, loaded, noTickets, projectLabel, running, toast }: {
  repoPath: string
  folderName: string
  issues: readonly Issue[]
  loaded: boolean
  /** The folder keeps no tickets yet: saving the first one creates `.beads`. */
  noTickets: boolean
  /** Added to a new ticket where this folder's tickets carry one, or the Board would filter it out. */
  projectLabel: string | null
  running: readonly RunningAgent[]
  toast: (text: string, kind?: 'info' | 'error') => void
}) {
  const { agent } = useBoardPreferences()
  const [text, setText] = useState(boardDrafts.get(repoPath) ?? '')
  const [busy, setBusy] = useState(false)
  const inFlight = useRef(false)
  // The first save asks: it creates a folder in the project.
  const [asking, setAsking] = useState<{ title: string; clear: boolean } | null>(null)
  const { notes, hidden, setHiddenNote } = useCodeNotes(repoPath)
  const [allNotes, setAllNotes] = useState(false)

  const write = (next: string) => { setText(next); boardDrafts.set(repoPath, next) }

  /** One thing at a time, however often it is clicked. */
  const once = async (action: () => Promise<void>) => {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true)
    try { await action() } catch (reason) { toast(String(reason), 'error') } finally { inFlight.current = false; setBusy(false) }
  }

  const save = async (title: string): Promise<string> => {
    const id = await bdCreate(repoPath, title, undefined, projectLabel ?? undefined)
    invalidate(repoPath)
    return id
  }

  const start = (task: string, prompt?: string, clear = false) => once(async () => {
    const title = oneLine(task)
    if (!title) return
    // Saving takes a moment, and the user may switch workspace meanwhile.
    const workspace = shownWorkspace()
    // Where tickets are kept, the work is one, so it can be found again. Elsewhere it just starts.
    const work = noTickets ? { task: title, prompt } : { ticket: { id: await save(title), title, status: 'open' } }
    if (clear) write('')
    if (await giveToAgent(repoPath, agent, work, workspace) === 'now') toast(`${AGENT_NAME[agent]} started in a new pane.`)
  })

  const keep = (title: string, clear = false) => {
    if (!oneLine(title)) return
    if (noTickets) { setAsking({ title: oneLine(title), clear }); return }
    void once(async () => { await save(oneLine(title)); if (clear) write(''); toast('Saved. It is under Ready.') })
  }

  const createFolderAndSave = () => once(async () => {
    if (!asking) return
    try { await initializeBeads(repoPath) } catch (reason) { throw beadsInitErrorMessage(reason) }
    await save(asking.title)
    if (asking.clear) write('')
    setAsking(null)
    toast('Saved. This is your list now.')
  })

  // A note an agent is on is in the list above, not here.
  const open = useMemo(() => openNotes(notes ?? [], hidden, [...issues.map(issue => issue.title), ...running.flatMap(item => item.task ?? [])]), [notes, hidden, issues, running])
  const folded = noTickets || issues.length === 0 ? NOTES_SHOWN : 0
  const shown = allNotes ? open : open.slice(0, folded)

  return <div className={noTickets ? 'bs-work bs-work--only' : 'bs-work'}>
    <RunningNow running={running} issues={issues} repoPath={repoPath} toast={toast} />

    <form className="bs-work__ask" onSubmit={event => { event.preventDefault(); keep(text, true) }}>
      <input type="text" aria-label="What should get done?" placeholder="What should get done?" value={text} spellCheck
        onChange={event => write(event.target.value)}
        onKeyDown={event => { event.stopPropagation(); if (event.key === 'Escape') event.currentTarget.blur() }} />
      <select aria-label="Agent" value={agent} onChange={event => setBoardPreferences({ agent: event.target.value as LauncherId })}>
        {(Object.keys(AGENT_NAME) as LauncherId[]).map(id => <option key={id} value={id}>{AGENT_NAME[id]}</option>)}
      </select>
      <button type="button" className="bs-work__primary" disabled={busy || !loaded || !text.trim()} onClick={() => { void start(text, undefined, true) }}>Give to {AGENT_NAME[agent]}</button>
      <button type="submit" disabled={busy || !loaded || !text.trim()} title="Enter">Save for later</button>
    </form>

    {asking && <div className="bs-work__confirm" role="alertdialog" aria-label="Create a list in this folder?">
      <span><b>Create a list in this folder?</b> Your tasks are kept in a hidden <code>.beads</code> folder in {folderName}. Nothing starts by itself.</span>
      <button type="button" className="bs-work__primary" autoFocus disabled={busy} onClick={() => { void createFolderAndSave() }}>{busy ? 'Creating…' : 'Create and save'}</button>
      <button type="button" disabled={busy} onClick={() => setAsking(null)}>Cancel</button>
    </div>}

    {open.length > 0 && <section className="bs-work__section" aria-label="Notes left in the code">
      <h3>Notes left in the code <span>{open.length}</span>
        {open.length > folded && <button type="button" className="bs-work__link" onClick={() => setAllNotes(value => !value)}>{allNotes ? (folded ? 'Show fewer' : 'Hide') : folded ? 'Show all' : 'Show'}</button>}
      </h3>
      {shown.length > 0 && <ul>
        {shown.map(note => <NoteRow key={`${note.path}:${note.line}`} note={note} agent={agent} busy={busy || !loaded} repoPath={repoPath}
          onGive={() => { void start(noteTitle(note), notePrompt(note)) }} onKeep={() => keep(noteTitle(note))}
          onHide={() => setHiddenNote(note, true)} />)}
      </ul>}
    </section>}

    {noTickets && loaded && <p className="bs-work__empty">
      {notes !== null && open.length === 0 && running.length === 0
        ? 'Nothing here yet. Write a task above and give it to an agent, or save it to start a list.'
        : 'Give any of these to an agent, or save one to start a list. Your tickets then show below, with what is ready, running and done.'}
    </p>}
  </div>
}

function NoteRow({ note, agent, busy, repoPath, onGive, onKeep, onHide }: { note: CodeNote; agent: LauncherId; busy: boolean; repoPath: string; onGive: () => void; onKeep: () => void; onHide: () => void }) {
  return <li>
    <span className="bs-work__text" title={note.text}>{note.text}</span>
    <button type="button" className="bs-work__path" title={`Open ${note.path} at line ${note.line}`} onClick={() => { window.dispatchEvent(new CustomEvent('terminal:show')); void openInEditor({ path: note.path, line: note.line }, { cwd: repoPath }) }}>{note.path}:{note.line}</button>
    <span className="bs-work__actions">
      <button type="button" disabled={busy} onClick={onGive}>Give to {AGENT_NAME[agent]}</button>
      <button type="button" disabled={busy} onClick={onKeep}>Save</button>
      <button type="button" aria-label={`Hide: ${note.text}`} title="Hide it here. The file is not changed." onClick={onHide}>Hide</button>
    </span>
  </li>
}

/** Every agent open in this workspace, also those started by hand. */
function RunningNow({ running, issues, repoPath, toast }: { running: readonly RunningAgent[]; issues: readonly Issue[]; repoPath: string; toast: (text: string, kind?: 'info' | 'error') => void }) {
  // A pane started by hand has no task; its conversation has a title, read once per new session.
  const [titles, setTitles] = useState<Record<string, string>>({})
  const unknown = running.filter(item => !item.ticket && !item.task && item.sessionId && !titles[item.sessionId]).map(item => item.sessionId).sort().join(' ')
  useEffect(() => {
    if (!unknown) return
    let cancelled = false
    Promise.resolve(listTranscripts(repoPath)).then(all => {
      if (cancelled || !Array.isArray(all)) return
      const wanted = new Set(unknown.split(' '))
      const found = all.filter(item => wanted.has(item.id) && item.title).map(item => [item.id, item.title])
      if (found.length) setTitles(now => ({ ...now, ...Object.fromEntries(found) }))
    }).catch(() => undefined)
    return () => { cancelled = true }
  }, [unknown, repoPath])
  const [closing, setClosing] = useState<string | null>(null)
  if (running.length === 0) return null

  const close = (id: string) => {
    setClosing(null)
    bdCloseIssue(repoPath, id, 'Closed from Beads Station board').then(() => invalidate(repoPath)).catch(reason => toast(`Could not close ${id}: ${reason}`, 'error'))
  }
  return <section className="bs-work__section" aria-label="Agents">
    <h3>Agents <span>{running.length}</span></h3>
    <ul>
      {running.map(item => {
        const issue = item.ticket ? issues.find(other => other.id === item.ticket) : undefined
        const title = issue?.title ?? item.task ?? (item.sessionId ? titles[item.sessionId] : undefined) ?? `${item.cli ? AGENT_NAME[item.cli] : 'Shell'} in tab ${item.tab}`
        const open = issue && issue.status !== 'closed' ? issue.id : null
        return <li key={item.paneId} data-work-state={item.state}>
          <span className="bs-work__mark" title={item.cli ? AGENT_NAME[item.cli] : 'Shell'}>{item.cli ? <ProviderMark id={item.cli} size={14} /> : <span className="codicon codicon-terminal" aria-hidden />}</span>
          <span className="bs-work__text" title={title}>{title}</span>
          <span className="bs-work__state">{issue?.status === 'closed' ? 'Ticket done' : WORK_LABEL[item.state]}</span>
          <span className="bs-work__actions">
            {closing && closing === open
              ? <><button type="button" className="bs-work__primary" autoFocus onClick={() => close(closing)}>Mark done</button><button type="button" onClick={() => setClosing(null)}>Cancel</button></>
              : <>
                <button type="button" onClick={() => { window.dispatchEvent(new CustomEvent('terminal:show')); showPane(item.paneId) }}>Go to pane</button>
                {open && item.state !== 'working' && <button type="button" onClick={() => setClosing(open)}>Done…</button>}
              </>}
          </span>
        </li>
      })}
    </ul>
  </section>
}

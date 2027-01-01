// What the Board does besides filing: hand work to an agent in a pane, show the
// agents that are open, and offer the notes already left in the code.
//
// Every start is a click. State shown for an agent comes from its real pane:
// what it announced, or whether it is writing right now. Nothing is guessed.

import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { bdClaim, type Issue } from '../types/issue'
import { invalidate } from './bdCache'
import { pushNoticeToast } from './invokeErrorBoundary'
import { findTerminalSession } from './terminalSessions'
import { agentStartCommand } from '../state/agentHooks'
import { preflightLauncher } from '../state/commandProbe'
import type { LauncherId } from '../state/sessionPreferences'
import { launchWork, shownWorkspace, subscribeTermPanes, workspaceLeaves, type Leaf } from '../state/termPanes'
import { getPaneNotifications, notificationTone, showPane, subscribePaneNotifications } from '../state/paneNotifications'
import { ticketPrompt } from '../components/designer/sessionChanges'

export const AGENT_NAME: Record<LauncherId, string> = { claude: 'Claude', codex: 'Codex', gemini: 'Gemini' }

export interface CodeNote { path: string; line: number; kind: string; text: string }

// ---- running agents -------------------------------------------------------

export type WorkState = 'asks' | 'failed' | 'done' | 'working' | 'quiet' | 'stopped' | 'shell'
export const WORK_LABEL: Record<WorkState, string> = {
  asks: 'Needs you', failed: 'Hit an error', done: 'Finished its turn', working: 'Working', quiet: 'Quiet', stopped: 'Not running', shell: 'Pane open',
}
export interface RunningAgent { paneId: string; cli: Leaf['agentCli'] | null; ticket: string | null; task: string | null; sessionId: string | null; tab: number; state: WorkState }

/** The order you would want to deal with them in. */
const RANK: Record<WorkState, number> = { asks: 0, failed: 1, done: 2, working: 3, quiet: 4, shell: 5, stopped: 6 }

function runningAgents(): RunningAgent[] {
  const notifications = getPaneNotifications()
  return workspaceLeaves().filter(({ leaf }) => leaf.agentCli || leaf.ticket || leaf.task).map(({ leaf, tabNumber }): RunningAgent => {
    const notification = notifications.get(leaf.paneId)
    const phase = findTerminalSession(leaf.paneId)?.phase
    const state: WorkState = leaf.restored || phase === 'exited' ? 'stopped'
      : phase === 'error' ? 'failed'
      : notification ? notificationTone(notification)
      : findTerminalSession(leaf.paneId)?.isWriting() ? 'working'
      : leaf.agentCli ? 'quiet' : 'shell'
    return { paneId: leaf.paneId, cli: leaf.agentCli ?? null, ticket: leaf.ticket ?? null, task: leaf.task ?? null, sessionId: leaf.agentSessionId ?? null, tab: tabNumber, state }
  }).sort((a, b) => RANK[a.state] - RANK[b.state] || a.tab - b.tab)
}

function subscribe(listener: () => void): () => void {
  const offPanes = subscribeTermPanes(listener)
  const offNotifications = subscribePaneNotifications(listener)
  // "Working" is output arriving now, so it has to be asked for again.
  const timer = window.setInterval(() => { if (!document.hidden) listener() }, 2000)
  return () => { offPanes(); offNotifications(); window.clearInterval(timer) }
}

/** The snapshot is text, so the Board draws again only when something it shows has changed. */
export function useRunningAgents(): RunningAgent[] {
  const text = useSyncExternalStore(subscribe, () => JSON.stringify(runningAgents()))
  return useMemo(() => JSON.parse(text) as RunningAgent[], [text])
}

// ---- starting work --------------------------------------------------------

/** One line for a shell: no control characters, nothing that reads as a flag. */
export function oneLine(text: string): string {
  // eslint-disable-next-line no-control-regex
  return text.replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^-+\s*/, '')
}

const starting = new Set<string>()

/**
 * Hand a ticket or a plain task to an agent in a new pane. Work that already
 * has a pane is shown instead of started twice. The ticket is claimed
 * first: when that fails (someone else has it) nothing starts. Throws the
 * reason. Resolves to null when it only showed what was already there, and to
 * 'later' when the user switched workspace meanwhile: the pane is in the
 * workspace the work belongs to and starts when that one is shown.
 */
export async function giveToAgent(repoPath: string, cli: LauncherId, work: { ticket: Pick<Issue, 'id' | 'title' | 'status'> } | { task: string; prompt?: string }, workspace = shownWorkspace()): Promise<'now' | 'later' | null> {
  const ticket = 'ticket' in work ? work.ticket : null
  const title = oneLine(ticket ? ticket.title : (work as { task: string }).task)
  const key = `${repoPath}\n${ticket?.id ?? title}`
  if (!title || starting.has(key)) return null
  const open = shownWorkspace() === workspace && workspaceLeaves().find(({ leaf }) => ticket ? leaf.ticket === ticket.id : !leaf.ticket && leaf.task === title && leaf.agentCli)
  if (open) { showPane(open.leaf.paneId); return null }
  starting.add(key)
  try {
    // The Gemini command is often installed under another name; this explains it instead of printing "command not found".
    if (cli === 'gemini' && !(await preflightLauncher(cli))) return null
    if (ticket && ticket.status !== 'in_progress') {
      await bdClaim(repoPath, ticket.id)
      invalidate(repoPath)
    }
    const prompt = oneLine(ticket ? ticketPrompt(ticket) : ('prompt' in work && work.prompt) || title)
    // The Board can fill the window with the terminal folded away, and a pane that is not shown does not start.
    const here = shownWorkspace() === workspace
    if (here) window.dispatchEvent(new CustomEvent('terminal:show'))
    launchWork(repoPath, agentStartCommand(cli, prompt), { cli, ticket: ticket?.id, task: title }, workspace)
    // The Board that asked is no longer on screen, so its own messages are not either.
    if (!here) pushNoticeToast(`${AGENT_NAME[cli]} is ready in the workspace you left. It starts when you go back to it.`)
    return here ? 'now' : 'later'
  } catch (reason) {
    if (shownWorkspace() !== workspace) pushNoticeToast(`Not started in the workspace you left: ${oneLine(String(reason))}`)
    throw reason
  } finally {
    starting.delete(key)
  }
}

// ---- notes in the code ----------------------------------------------------

export const noteKey = (note: Pick<CodeNote, 'path' | 'text'>) => `${note.path}\n${note.text}`
/** A ticket made from a note says where it came from, which is also how the note leaves the list. */
export const noteTitle = (note: CodeNote) => oneLine(`${note.text} (${note.path}:${note.line})`)
export const notePrompt = (note: CodeNote) => `Look at ${note.path} line ${note.line}. A ${note.kind} note there says: ${note.text}. Do what it asks, remove the note, and run the relevant checks.`

/** Notes that are not hidden and have no ticket yet. The line may have moved since, so only the text and file count. */
export function openNotes(notes: readonly CodeNote[], hidden: ReadonlySet<string>, titles: readonly string[]): CodeNote[] {
  const kept = new Set(titles.map(title => title.replace(/:\d+\)$/, ')')))
  return notes.filter(note => !hidden.has(noteKey(note)) && !kept.has(oneLine(`${note.text} (${note.path})`)))
}

const HIDDEN_KEY = 'beads-station.board-hidden-notes.v1'
const MAX_HIDDEN = 300
function readHidden(): Record<string, string[]> {
  try {
    const parsed = JSON.parse(localStorage.getItem(HIDDEN_KEY) ?? '{}')
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch { return {} }
}

/** Read when the Board opens, once per folder every few minutes. Local and read only. */
const read = new Map<string, { at: number; notes: CodeNote[] }>()
export function useCodeNotes(repoPath: string) {
  const [notes, setNotes] = useState<CodeNote[] | null>(read.get(repoPath)?.notes ?? null)
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => new Set(Array.isArray(readHidden()[repoPath]) ? readHidden()[repoPath] : []))
  useEffect(() => {
    if (Date.now() - (read.get(repoPath)?.at ?? 0) < 5 * 60_000) return
    let cancelled = false
    invoke<CodeNote[] | null>('code_notes', { repoPath })
      .then(found => {
        const list = Array.isArray(found) ? found : []
        read.set(repoPath, { at: Date.now(), notes: list })
        if (!cancelled) setNotes(list)
      })
      .catch(() => { if (!cancelled) setNotes([]) })
    return () => { cancelled = true }
  }, [repoPath])
  const setHiddenNote = (note: CodeNote, hide: boolean) => {
    const next = new Set(hidden)
    if (hide) next.add(noteKey(note)); else next.delete(noteKey(note))
    setHidden(next)
    try { localStorage.setItem(HIDDEN_KEY, JSON.stringify({ ...readHidden(), [repoPath]: [...next].slice(-MAX_HIDDEN) })) } catch { /* this visit only */ }
  }
  return { notes, hidden, setHiddenNote }
}

// ---- what you were typing -------------------------------------------------

/** Per folder, so switching workspaces or a failed save never loses it. */
export const boardDrafts = new Map<string, string>()

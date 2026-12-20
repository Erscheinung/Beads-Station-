// 0.2.7: when an agent session ends and Todoist is on, offer a task draft.
// The offer is a toast with one button; the draft opens in the Todoist dialog
// for editing and is sent only when you press Send there. Nothing is posted,
// and no model is asked, by this file.
//
// TODO(you): the cooldown below keeps a flapping CLI (quit, restart, quit)
// from offering twice; tune COOLDOWN_MS if it feels too quiet or too chatty.

import { subscribeAgentSessionEnds, type AgentSessionEnd } from '../state/agentSessionEnds'
import { readTranscript } from '../components/designer/transcripts'
import { pushNoticeToast } from './invokeErrorBoundary'
import { openTodoistDraft, sessionToDraft, todoistEnabled, tildify } from './todoist'

const COOLDOWN_MS = 2 * 60_000
const offeredAt = new Map<string, number>()
const PROVIDER = { claude: 'Claude Code', codex: 'Codex', gemini: 'Gemini' } as const

function folderName(cwd: string): string {
  return cwd.split(/[\\/]/).filter(Boolean).pop() ?? 'workspace'
}

export async function draftForEnded(end: AgentSessionEnd): Promise<void> {
  const workspaceName = folderName(end.cwd)
  let turns: Parameters<typeof sessionToDraft>[0]['turns'] = []
  if (end.sessionId) {
    try { turns = (await readTranscript(end.cwd, end.cli, end.sessionId)).turns } catch { /* the draft still opens, just thinner */ }
  }
  const draft = sessionToDraft({ provider: end.cli, workspaceName, turns })
  if (turns.length === 0) draft.description = `${PROVIDER[end.cli]} session in ${tildify(end.cwd)} ended; its transcript was not found.`
  openTodoistDraft(draft)
}

export function offerTodoistOnSessionEnd(end: AgentSessionEnd, now: number = Date.now()): boolean {
  if (!todoistEnabled()) return false
  const last = offeredAt.get(end.paneId) ?? -Infinity
  if (now - last < COOLDOWN_MS) return false
  offeredAt.set(end.paneId, now)
  pushNoticeToast(`${PROVIDER[end.cli]} session ${end.reason === 'closed' ? 'closed' : 'ended'} in ${folderName(end.cwd)}. Send a follow-up to Todoist?`, {
    label: 'Draft Todoist task',
    run: () => { void draftForEnded(end) },
  })
  return true
}

export function installSessionEndHandoff(): () => void {
  return subscribeAgentSessionEnds(end => { offerTodoistOnSessionEnd(end) })
}

export function __resetSessionEndHandoffForTest(): void { offeredAt.clear() }

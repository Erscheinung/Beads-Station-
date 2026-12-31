// Read a ticket beside the Board: one click opens it, the arrow keys move on.
// Everything comes from the list already loaded; nothing is fetched.

import { MarkdownText } from '../LazyMarkdown'
import { PriorityBadge } from './IssueBadges'
import { AGENT_NAME, WORK_LABEL, type RunningAgent } from '../../lib/boardWork'
import type { LauncherId } from '../../state/sessionPreferences'
import type { Issue } from '../../types/issue'

export function BoardReader({ issue, side, status, waitingFor, unblocks, agent, pane, canGive, onGive, onGoTo, onOpen, onJump, onClose }: {
  issue: Issue
  side: 'left' | 'right'
  status: string
  waitingFor: readonly Issue[]
  unblocks: readonly Issue[]
  agent: LauncherId
  pane: RunningAgent | null
  canGive: boolean
  onGive: () => void
  onGoTo: () => void
  onOpen: () => void
  onJump: (id: string) => void
  onClose: () => void
}) {
  const links = (title: string, list: readonly Issue[]) => list.length > 0 && <div className="bs-reader__links">
    <h4>{title}</h4>
    {list.slice(0, 6).map(other => <button key={other.id} type="button" onClick={() => onJump(other.id)}>{other.title}</button>)}
  </div>
  return <aside className={`bs-reader bs-reader--${side}`} aria-label={`Ticket ${issue.id}`}>
    <header>
      <span className="bs-card-id">{issue.id}</span><PriorityBadge priority={issue.priority} compact /><span>{status}</span>
      <button type="button" aria-label="Close ticket" title="Close (Esc)" onClick={onClose}><span className="codicon codicon-close" aria-hidden /></button>
    </header>
    <h3>{issue.title}</h3>
    <div className="bs-reader__body">
      {issue.description?.trim() ? <MarkdownText text={issue.description} /> : <p className="bs-reader__none">No description. An agent will only have the title to go on.</p>}
      {links('Waiting for', waitingFor)}
      {links('Finishing this frees', unblocks)}
    </div>
    <footer>
      {pane
        ? <button type="button" className="bs-work__primary" onClick={onGoTo}>{WORK_LABEL[pane.state]} · Go to pane</button>
        : canGive && <button type="button" className="bs-work__primary" onClick={onGive}>Give to {AGENT_NAME[agent]}</button>}
      <button type="button" onClick={onOpen}>All details</button>
    </footer>
  </aside>
}

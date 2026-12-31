// A read-only transcript beside a live agent pane (Code-7xc.9): the exact
// session the pane runs, formatted like History, following the session file
// every few seconds while it is open. It never types into the pane; the only
// pane-adjacent action, Fork here, opens a new split of its own.

import { useRef, useState } from 'react'
import { ChatThread, TurnView } from './designer/ConversationView'
import { conversationTitle, lastAnswer } from './ConversationReader'
import { copyText } from '../lib/copyText'
import { openInEditor } from '../lib/openInEditor'
import { ProviderMark } from './ProviderMark'
import { ConversationSearch, useConversationFind } from './designer/ConversationSearch'
import { addShelfItem } from './designer/shelf'
import { filterTurns, turnProse, usageLine, type TranscriptTurn } from './designer/transcripts'
import { isRunningSession, lastTurnLabel, useNow, useSessionFollow, useStickToEnd } from './designer/follow'
import { canFork, forkSession } from '../lib/forkSession'
import { activeWorkspace } from '../lib/paneWorkspace'
import { AGENT_CLI_LABEL, type AgentCli } from '../state/agentHooks'
import { setTranscriptOpen } from '../state/paneTranscript'

export function PaneTranscript({ paneId, cwd, cli, sessionId }: { paneId: string; cwd: string; cli: AgentCli; sessionId: string }) {
  const label = AGENT_CLI_LABEL[cli]
  const { transcript, stamp, error } = useSessionFollow({ cwd, provider: cli, sessionId })
  const now = useNow()
  const [query, setQuery] = useState('')
  const [onlyMatching, setOnlyMatching] = useState(false)
  const [pinned, setPinned] = useState<number | null>(null)
  const turns = transcript ? (onlyMatching ? filterTurns(transcript.turns, query) : transcript.turns) : []
  const scroller = useRef<HTMLDivElement>(null)
  const find = useConversationFind(scroller, query, turns.length)
  const { behind, onScroll, jumpToEnd } = useStickToEnd(scroller, turns.length, sessionId, Boolean(query))
  const running = isRunningSession(stamp?.modifiedMs, now)
  const last = transcript ? lastTurnLabel(transcript.turns, stamp?.modifiedMs, now) : null

  const answer = lastAnswer(transcript)

  const pin = (turn: TranscriptTurn, index: number) => {
    const prose = turnProse(turn)
    const workspace = activeWorkspace()
    if (!prose || !workspace) return
    addShelfItem(workspace.id, { kind: 'note', value: prose, source: `${label} session` })
    setPinned(index)
    setTimeout(() => setPinned(current => current === index ? null : current), 1500)
  }

  return <aside className="bs-pane-transcript" data-testid="pane-transcript" data-transcript-pane={paneId} aria-label={`${label} transcript`}
    onMouseDown={event => event.stopPropagation()}>
    <div className="bs-restored__head">
      <span className="bs-restored__mark" data-provider={cli} title={label}><ProviderMark id={cli} size={18} /></span>
      <span className="bs-restored__names">
      <span className="bs-restored__title">{conversationTitle(transcript) ?? 'Transcript'}</span>
      <span className="bs-restored__meta">
        {transcript ? usageLine(transcript.usage) : 'Loading…'}
        {last ? ` · ${last}` : ''}
        {running && <span data-testid="pane-transcript-running" style={{ marginLeft: 6, color: 'var(--bs-green)' }}><span className="bs-pulse-dot" style={{ display: 'inline-block', width: 7, height: 7, borderRadius: '50%', background: 'var(--bs-green)', marginRight: 4 }} aria-hidden />running</span>}
      </span></span>
      {answer && <button className="bs-restored__link" title="Copy the newest answer as Markdown" onClick={() => copyText(answer)}>Copy answer</button>}
      <button className="bs-restored__link" aria-label="Hide transcript" title="Hide the transcript" onClick={() => setTranscriptOpen(paneId, false)}>Hide</button>
    </div>
    <div className="bs-restored__head">
      <ConversationSearch query={query} onQuery={setQuery} count={find.count} index={find.index} onNext={find.next} onPrev={find.prev} onlyMatching={onlyMatching} onOnlyMatching={setOnlyMatching} />
    </div>
    <div style={{ position: 'relative', flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
      {behind > 0 && <button className="bs-new-turns-pill" data-testid="pane-transcript-new-turns" onClick={jumpToEnd}>New turns ↓{behind > 1 ? ` (${behind})` : ''}</button>}
      <div ref={scroller} onScroll={onScroll} className="bs-restored__body bs-conv-reading" data-testid="pane-transcript-scroll" tabIndex={0}>
        {error && !transcript && <p className="bs-restored__note" role="alert">{error}</p>}
        {transcript?.truncated && <p className="bs-restored__note">This session is large; the most recent part is shown.</p>}
        {transcript && turns.length === 0 && <p className="bs-restored__note">{query ? 'No turn matches that search.' : 'Nothing readable in this session yet.'}</p>}
        <ChatThread turns={turns} lazy={!query && turns.length > 30} renderTurn={(turn, index) => <TurnView turn={turn} agentLabel={label} provider={cli} highlight={find.words}
          pinned={pinned === index} onPin={() => pin(turn, index)}
          onOpenFile={path => { void openInEditor({ path }, { cwd }) }} onOpenPath={(path, line, col) => { void openInEditor({ path, line, col }, { cwd }) }}
          onFork={canFork(cli) ? () => { forkSession({ cwd, provider: cli, sessionId }) } : undefined} />} />
      </div>
    </div>
  </aside>
}

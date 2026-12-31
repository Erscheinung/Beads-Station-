import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { plainText } from '../../../lib/plainMarkdown'
import { lastAnswer } from '../../ConversationReader'
import { agentResumeCommand, isAgentSessionId } from '../../../state/agentHooks'
import { openDesignerView } from '../../../state/designerNav'
import { ticketsForSession, useTicketLinks } from '../../../state/ticketLinks'
import type { Issue } from '../../../types/issue'
import { PROVIDER_NAME, ProviderMark } from '../../ProviderMark'
import { cleanTitle } from '../chatModel'
import { requestSessionStart, sessionIsRunning } from '../SessionView'
import { mentionsBead, readTranscript, relativeTime, requestHistoryFocus, type TranscriptSummary } from '../transcripts'
import { ribbonTarget, type RibbonSegment } from './deskLogic'

function read(workspaceId: string, summary: TranscriptSummary) {
  requestHistoryFocus(workspaceId, summary)
  openDesignerView('history')
}

interface Navigation {
  workspaceId: string
  openTicket: (issue: Issue) => void
}

/** Where the newest conversation stopped: one bounded read of one session file, again only when it grew. */
function useNewestAnswer(cwd: string, newest: TranscriptSummary | undefined) {
  const [answer, setAnswer] = useState<{ key: string; text: string; files: number } | null>(null)
  const key = newest ? `${newest.provider}:${newest.id}` : ''
  const modified = newest?.modifiedMs
  useEffect(() => {
    if (!newest) return
    let cancelled = false
    Promise.resolve(readTranscript(cwd, newest.provider, newest.id)).then(transcript => {
      if (cancelled || !Array.isArray(transcript?.turns)) return
      const text = lastAnswer(transcript)
      setAnswer(text ? { key, text: plainText(text), files: new Set(transcript.turns.flatMap(turn => turn.files)).size } : null)
    }).catch(() => undefined)
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cwd, key, modified])
  return answer?.key === key ? answer : null
}

export const Conversations = memo(function Conversations({ workspaceId, cwd, summaries, issues, openTicket, now }: Navigation & {
  cwd: string
  summaries: TranscriptSummary[]
  issues: Issue[]
  now: number
}) {
  const buttons = useRef<(HTMLButtonElement | null)[]>([])
  const links = useTicketLinks()
  const cards = useMemo(() => summaries.slice(0, 3).map(summary => {
    const linked = summary.provider === 'qwen' ? [] : ticketsForSession(workspaceId, summary.provider, summary.id)
    const ticket = issues.find(issue => linked.includes(issue.id))
      ?? issues.find(issue => summary.firstPrompt.includes(issue.id) && mentionsBead(summary, issue.id))
    return { summary, ticket }
  }), [summaries, issues, workspaceId, links])
  const newest = useNewestAnswer(cwd, summaries[0])
  if (!cards.length) return null
  const running = sessionIsRunning(workspaceId)
  return <section aria-label="Pick up where you left off">
    <div className="desk-heading">
      <h2>Pick up where you left off</h2>
      <button className="desk-link" onClick={() => openDesignerView('history')}>View history</button>
    </div>
    <div className="desk-cards">
      {cards.map(({ summary, ticket }, index) => {
        const { provider, id, modifiedMs, firstPrompt } = summary
        const lastMessage = index === 0 ? newest?.text : undefined
        const filesChanged = index === 0 ? newest?.files : undefined
        const prompt = cleanTitle(firstPrompt || summary.title)
        const resumable = provider !== 'qwen' && isAgentSessionId(id)
        const resume = () => {
          if (!running && resumable && !sessionIsRunning(workspaceId)) requestSessionStart(workspaceId, agentResumeCommand(provider, id))
          openDesignerView('session')
        }
        return <article key={`${provider}:${id}`} aria-label={prompt} className="desk-card"
          onKeyDown={event => {
            if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
            const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1
              : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0
            if (step) {
              event.preventDefault()
              buttons.current[(index + step + cards.length) % cards.length]?.focus()
            } else if (event.key === 'r' && resumable && !running && !event.repeat) {
              event.preventDefault()
              resume()
            }
          }}>
          <div className="desk-byline">
            <span aria-hidden style={{ color: `var(--bs-${provider})` }}><ProviderMark id={provider} size={index ? 17 : 21} /></span>
            {PROVIDER_NAME[provider]}
            {modifiedMs > 0 && <time title={new Date(modifiedMs).toLocaleString()}>{relativeTime(modifiedMs, now)}</time>}
          </div>
          <h3 className="desk-clamp" title={prompt}>{prompt}</h3>
          {lastMessage && <p className="desk-clamp">{lastMessage}</p>}
          <div className="desk-actions">
            <button className={index ? 'desk-btn' : 'desk-btn desk-primary'} ref={element => { buttons.current[index] = element }}
              title="Enter to read. Arrow keys move between conversations." onClick={() => read(workspaceId, summary)}>Read</button>
            {(running || resumable) && <button className="desk-btn" aria-keyshortcuts={running ? undefined : 'r'}
              title={running ? 'Go to the running session' : 'Resume in Session (r)'} onClick={resume}>{running ? 'Go to session' : 'Resume'}</button>}
            {ticket && <button className="desk-link" title={ticket.title} onClick={() => openTicket(ticket)}>{ticket.id}</button>}
            {typeof filesChanged === 'number' && filesChanged > 0 && <span>{filesChanged} file{filesChanged === 1 ? '' : 's'} changed</span>}
          </div>
        </article>
      })}
    </div>
  </section>
})

const clock = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' })

export const Today = memo(function Today({ workspaceId, segments, openTicket }: Navigation & { segments: RibbonSegment[] }) {
  if (!segments.length) return null
  const providers = new Set(segments.flatMap(event => event.kind === 'conversation' ? [event.summary.provider] : []))
  const lanes = 1 + Math.max(...segments.map(segment => segment.lane))
  return <section aria-label="Today">
    <div className="desk-heading">
      <h2>Today</h2>
      <div className="desk-legend">
        {[...providers].map(provider => <span key={provider}><i style={{ background: `var(--bs-${provider})` }} />{PROVIDER_NAME[provider]}</span>)}
        {segments.some(event => event.kind === 'ticket') && <span><i className="desk-tick" />Closed</span>}
      </div>
    </div>
    <div className="desk-panel desk-ribbon">
      <div className="desk-hours">{['00', '06', '12', '18', '24'].map(hour => <span key={hour}>{hour}</span>)}</div>
      <div className="desk-tracks" style={{ height: lanes * 24 + 8 }}>
        {segments.map(event => {
          const { start, end, lane, at } = event
          const ticket = event.kind === 'ticket'
          const key = ticket ? event.issue.id : `${event.summary.provider}:${event.summary.id}`
          const title = ticket ? `Closed ${key} · ${event.issue.title}` : `${PROVIDER_NAME[event.summary.provider]} · ${cleanTitle(event.summary.title)}`
          const label = `${clock.format(at)} · ${title}`
          const { left, width } = ribbonTarget(start, end)
          const point = start === end
          return <div key={key} className="desk-event">
            <button aria-label={label} title={label} style={{
              top: 4 + lane * 24, left: `${left / 14.4}%`, width: `${width / 14.4}%`,
              color: ticket ? 'var(--bs-orange)' : `var(--bs-${event.summary.provider})`,
            }} onClick={() => ticket ? openTicket(event.issue) : read(workspaceId, event.summary)}>
              <i className={ticket ? 'desk-tick' : point ? 'desk-point' : 'desk-segment'} style={{
                left: `${100 * (start - left) / width}%`,
                width: point ? undefined : `${100 * (end - start) / width}%`,
              }} />
            </button>
            <span>{label}</span>
          </div>
        })}
      </div>
      <p>Local time · Focus a mark for details</p>
    </div>
  </section>
})

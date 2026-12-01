// Rich formatted live viewer for headless child agents (`codex exec`, `claude -p`, `agy -p`).
//
// Renders either docked inside a split pane (`HeadlessAgentPane`) or as a
// floating workspace overlay + collapsible floating pill dock (`HeadlessWatcherDock`),
// complete with Claude / Codex / Gemini provider icons, markdown + ANSI color
// formatting, collapsible thinking, tool-call pills, and sticky-to-bottom scroll
// that yields immediately when the user scrolls up.

import { useEffect, useRef, useState } from 'react'
import './HeadlessAgentView.css'
import { ProviderMark, PROVIDER_NAME } from './ProviderMark'
import { MarkdownText } from './RenderItems'
import { AnsiLine } from '../lib/ansiScreen'
import {
  dismissHeadlessRun,
  setHeadlessRunMode,
  useHeadlessRuns,
  type HeadlessEvent,
  type HeadlessProvider,
  type HeadlessRun,
} from '../state/headlessWatch'

const PROVIDER_SHORT: Record<HeadlessProvider, string> = {
  claude: 'Claude',
  codex: 'Codex',
  gemini: 'Gemini',
}

function formatElapsed(startedAt: number, endedAt: number | null, now: number): string {
  const sec = Math.max(0, Math.floor(((endedAt ?? now) - startedAt) / 1000))
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return m > 0 ? `${m}m ${String(s).padStart(2, '0')}s` : `${s}s`
}

function EventRow({ event }: { event: HeadlessEvent }) {
  if (event.kind === 'thinking') {
    return (
      <details className="bs-hw-event bs-hw-event--thinking">
        <summary>
          <span className="bs-hw-dot bs-hw-dot--thinking" aria-hidden />
          <span>{event.label ?? 'Thinking'}</span>
          <span className="bs-hw-thinking-preview">{event.text.slice(0, 96)}{event.text.length > 96 ? '…' : ''}</span>
        </summary>
        <p className="bs-hw-thinking-body">{event.text}</p>
      </details>
    )
  }
  if (event.kind === 'tool') {
    return (
      <div className="bs-hw-event bs-hw-event--tool">
        <span className="bs-hw-dot bs-hw-dot--tool" aria-hidden />
        <span className="bs-hw-tool-name">{event.label ?? 'Tool'}</span>
        {event.text && <code className="bs-hw-tool-target">{event.text}</code>}
      </div>
    )
  }
  if (event.kind === 'ansi') {
    return (
      <pre className="bs-hw-event bs-hw-event--ansi">
        <AnsiLine text={event.text} />
      </pre>
    )
  }
  return (
    <div className={`bs-hw-event bs-hw-event--${event.kind}`}>
      {event.kind === 'result' && <div className="bs-hw-result-tag">{event.label ?? 'Final result'}</div>}
      <MarkdownText text={event.text} />
    </div>
  )
}

function HeadlessStreamCard({
  run,
  surface,
}: {
  run: HeadlessRun
  surface: 'split' | 'floating'
}) {
  const [now, setNow] = useState(() => Date.now())
  const [follow, setFollow] = useState(true)
  const scrollerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!run.alive) return
    const id = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [run.alive])

  useEffect(() => {
    if (!follow) return
    const el = scrollerRef.current
    if (!el) return
    el.scrollTop = el.scrollHeight
  }, [run.events.length, follow])

  const onScroll = () => {
    const el = scrollerRef.current
    if (!el) return
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight <= 28
    setFollow(nearBottom)
  }

  const jumpToBottom = () => {
    setFollow(true)
    const el = scrollerRef.current
    if (el) el.scrollTop = el.scrollHeight
  }

  const elapsed = formatElapsed(run.startedAt, run.endedAt, now)
  const label = PROVIDER_NAME[run.provider]

  return (
    <section
      className={`bs-hw-card bs-hw-card--${surface} bs-hw-card--${run.provider}`}
      data-testid={`headless-viewer-${surface}`}
      data-provider={run.provider}
      aria-label={`Headless ${label} watcher`}
    >
      <header className="bs-hw-head">
        <span className={`bs-hw-badge bs-hw-badge--${run.provider}`}>
          <ProviderMark id={run.provider} size={13} />
          <span>{PROVIDER_SHORT[run.provider]}</span>
        </span>
        <span className={`bs-hw-status ${run.alive ? 'bs-hw-status--live' : 'bs-hw-status--done'}`}>
          <span className="bs-hw-status__dot" aria-hidden />
          {run.alive ? 'Live' : 'Finished'} · {elapsed}
        </span>
        <span className="bs-hw-cmd" title={run.commandSummary}>{run.commandSummary}</span>
        <div className="bs-hw-actions">
          {surface === 'split' ? (
            <button
              type="button"
              className="bs-hw-btn"
              title="Pop out as a floating overlay in the workspace"
              onClick={() => setHeadlessRunMode(run.id, 'floating')}
            >
              Float
            </button>
          ) : (
            <button
              type="button"
              className="bs-hw-btn"
              title="Dock into a split pane beside the terminal"
              onClick={() => setHeadlessRunMode(run.id, 'split')}
            >
              Dock split
            </button>
          )}
          <button
            type="button"
            className="bs-hw-btn"
            title="Minimize to floating pill"
            onClick={() => setHeadlessRunMode(run.id, 'minimized')}
          >
            Hide
          </button>
          <button
            type="button"
            className="bs-hw-btn bs-hw-btn--close"
            aria-label="Close headless watcher"
            title="Dismiss watcher (does not stop the running process)"
            onClick={() => dismissHeadlessRun(run.id)}
          >
            <span className="codicon codicon-close" aria-hidden />
          </button>
        </div>
      </header>

      <div className="bs-hw-body" ref={scrollerRef} onScroll={onScroll} tabIndex={0}>
        {run.events.length === 0 ? (
          <div className="bs-hw-empty">
            <ProviderMark id={run.provider} size={18} />
            <div>
              <strong>{run.alive ? `Listening to headless ${label}…` : `Headless ${label} exited without log output.`}</strong>
              <span>{run.logPath ? `Tailing ${run.logPath.split('/').slice(-2).join('/')}` : 'Waiting for the agent to write its first event…'}</span>
            </div>
          </div>
        ) : (
          run.events.map((event, idx) => <EventRow key={idx} event={event} />)
        )}
      </div>

      {!follow && (
        <button type="button" className="bs-hw-jump" onClick={jumpToBottom}>
          Jump to live ↓
        </button>
      )}
    </section>
  )
}

/** Docked split-pane host for a headless child agent run. */
export function HeadlessAgentPane({ runId }: { runId: string }) {
  const runs = useHeadlessRuns()
  const run = runs.find(r => r.id === runId)
  if (!run) {
    return (
      <div className="bs-hw-empty" style={{ height: '100%' }}>
        <span>Headless watcher closed.</span>
      </div>
    )
  }
  return <HeadlessStreamCard run={run} surface="split" />
}

/**
 * Floating workspace dock: always lets the user bring up any active or recent
 * headless Claude / Codex / Gemini run as a sleek floating overlay, or toggle
 * it back into a split pane.
 */
export function HeadlessWatcherDock() {
  const runs = useHeadlessRuns()
  const visible = runs.filter(r => !r.dismissed)
  if (visible.length === 0) return null

  const floatingRun = visible.find(r => r.mode === 'floating') ?? null
  const pills = visible.filter(r => r.mode !== 'floating')

  return (
    <div className="bs-hw-dock" data-testid="headless-watcher-dock">
      {floatingRun && <HeadlessStreamCard run={floatingRun} surface="floating" />}
      {pills.length > 0 && (
        <div className="bs-hw-pills" role="region" aria-label="Headless agent watchers">
          {pills.map(run => (
            <button
              key={run.id}
              type="button"
              className={`bs-hw-pill bs-hw-pill--${run.provider}`}
              data-testid="headless-pill"
              data-provider={run.provider}
              title={`Open headless ${PROVIDER_NAME[run.provider]} stream (${run.commandSummary})`}
              onClick={() => setHeadlessRunMode(run.id, 'floating')}
            >
              <span className={`bs-hw-pill__pulse ${run.alive ? 'is-live' : ''}`} aria-hidden />
              <ProviderMark id={run.provider} size={13} />
              <span className="bs-hw-pill__label">{PROVIDER_SHORT[run.provider]}</span>
              <span className="bs-hw-pill__meta">
                {run.alive ? 'live' : 'done'}
                {run.events.length > 0 ? ` · ${run.events.length}` : ''}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

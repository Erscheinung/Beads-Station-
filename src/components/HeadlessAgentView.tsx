// Rich formatted live viewer for headless child agents (`codex exec`, `claude -p`, `agy -p`).
//
// Renders either docked inside a split pane (`HeadlessAgentPane`) or as a
// floating workspace overlay + a compact pill/stack dock (`HeadlessWatcherDock`),
// with Claude / Codex / Gemini provider icons, markdown, collapsible thinking,
// one-line tool pills (expandable to input and output), small coloured diffs, an
// order-of-invocation strip and a live "now:" line. When a provider writes no log
// we can read, it says so and shows what is known about the process instead.
// The dock sits in the status-bar row, never over the terminal's last rows.

import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import './HeadlessAgentView.css'
import { ProviderMark, PROVIDER_NAME } from './ProviderMark'
import { MarkdownText } from './LazyMarkdown'
import { AnsiLine } from '../lib/ansiScreen'
import { terminalTailLines } from '../lib/terminalSessions'
import { useSwipeDismiss } from '../lib/useSwipeDismiss'
import {
  clearFinishedHeadlessRuns,
  dismissHeadlessRun,
  setHeadlessRunMode,
  useHeadlessRuns,
  type HeadlessProvider,
  type HeadlessRun,
} from '../state/headlessWatch'
import {
  buildSteps,
  currentActivity,
  emptyState,
  groupEvents,
  processState,
  runOutcome,
  shouldStack,
  type PolicyEvent,
  type RenderItem,
  type ToolStep,
} from '../state/headlessPolicy'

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

function useNow(active: boolean, intervalMs = 1000): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return
    const id = window.setInterval(() => setNow(Date.now()), intervalMs)
    return () => window.clearInterval(id)
  }, [active, intervalMs])
  return now
}

function DiffView({ diff }: { diff: string }) {
  return (
    <pre className="bs-hw-diff" data-testid="headless-diff">
      {diff.split('\n').map((line, i) => (
        <span key={i} className={line.startsWith('+') ? 'bs-hw-diff__add' : line.startsWith('-') ? 'bs-hw-diff__del' : 'bs-hw-diff__ctx'}>{line}{'\n'}</span>
      ))}
    </pre>
  )
}

function ToolPill({ step }: { step: ToolStep }) {
  const { event, result } = step
  const failed = result?.isError === true || (result?.exitCode ?? 0) !== 0
  const badge = result === null ? 'running' : result.exitCode !== undefined ? `exit ${result.exitCode}` : failed ? 'error' : 'ok'
  return (
    <div className="bs-hw-toolwrap">
      <details className={`bs-hw-event bs-hw-event--tool ${result === null ? 'is-running' : failed ? 'is-failed' : ''}`}>
        <summary>
          <span className="bs-hw-dot bs-hw-dot--tool" aria-hidden />
          <span className="bs-hw-tool-name">{event.label ?? 'Tool'}</span>
          {event.text && <code className="bs-hw-tool-target">{event.text}</code>}
          <span className={`bs-hw-tool-badge bs-hw-tool-badge--${result === null ? 'run' : failed ? 'bad' : 'ok'}`}>{badge}</span>
        </summary>
        {event.input && <pre className="bs-hw-io" aria-label="Tool input">{event.input}</pre>}
        {result && result.text && <pre className="bs-hw-io" aria-label="Tool output">{result.text}</pre>}
      </details>
      {event.diff && <DiffView diff={event.diff} />}
    </div>
  )
}

function EventRow({ event }: { event: PolicyEvent }) {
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
  if (event.kind === 'status') {
    return (
      <div className="bs-hw-event bs-hw-event--status">
        <span className="bs-hw-status-tag">{event.label ?? 'Status'}</span>
        <span>{event.text}</span>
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
    <div className={`bs-hw-event bs-hw-event--${event.kind}${event.isError ? ' is-failed' : ''}`}>
      {event.kind === 'result' && <div className="bs-hw-result-tag">{event.label ?? 'Final result'}</div>}
      <MarkdownText text={event.text} />
    </div>
  )
}

function StepStrip({ items }: { items: RenderItem[] }) {
  const { steps, hidden } = useMemo(() => buildSteps(items), [items])
  if (steps.length === 0) return null
  return (
    <ol className="bs-hw-steps" aria-label="Order of invocation" data-testid="headless-steps">
      {hidden > 0 && <li className="bs-hw-step bs-hw-step--more">+{hidden}</li>}
      {steps.map(step => (
        <li key={step.n} className={`bs-hw-step${step.running ? ' is-running' : ''}${step.failed ? ' is-failed' : ''}`} title={`Step ${step.n}: ${step.label}`} aria-label={`Step ${step.n}: ${step.label}`} data-label={step.label} />
      ))}
    </ol>
  )
}

/** What is known when no readable log exists: process state, command, children, the pane's own tail. */
function ProcessPanel({ run, now }: { run: HeadlessRun; now: number }) {
  const name = PROVIDER_NAME[run.provider]
  const empty = emptyState(run, name, now)
  const state = processState(run, now)
  const tail = terminalTailLines(run.parentPaneId, 5)
  return (
    <div className="bs-hw-empty bs-hw-empty--process" data-testid="headless-empty" data-no-log={empty.noLog ? 'true' : 'false'}>
      <ProviderMark id={run.provider} size={18} />
      <div>
        <strong>{empty.headline}</strong>
        <span>{empty.detail}</span>
        <dl className="bs-hw-facts">
          <dt>Process</dt>
          <dd>{state === 'exited' ? 'exited (exit status is not visible: the shell owns it)' : state === 'cpu-active' ? 'running, CPU-active' : 'running, idle right now'}</dd>
          <dt>Elapsed</dt>
          <dd>{formatElapsed(run.startedAt, run.endedAt, now)}</dd>
          <dt>Command</dt>
          <dd><code className="bs-hw-fullcmd">{run.commandLine}</code></dd>
          {run.activity && run.activity.children.length > 0 && (<>
            <dt>Child processes</dt>
            <dd>{run.activity.children.map(c => <code key={c.pid} className="bs-hw-child" title={c.command}>{c.name}</code>)}</dd>
          </>)}
        </dl>
        {tail.length > 0 && (
          <pre className="bs-hw-parenttail" aria-label="Last lines in the terminal pane">{tail.join('\n')}</pre>
        )}
      </div>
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
  const now = useNow(run.alive)
  const [follow, setFollow] = useState(true)
  const scrollerRef = useRef<HTMLDivElement>(null)
  const swipe = useSwipeDismiss(() => dismissHeadlessRun(run.id))

  const items = useMemo(() => groupEvents(run.events), [run.events])
  const realEvents = run.events.some(e => e.kind !== 'status')
  const nowLine = currentActivity(run, items, now, () => run.lastEventAt)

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
  const outcome = runOutcome(run)
  const swipeable = surface === 'floating'

  return (
    <section
      className={`bs-hw-card bs-hw-card--${surface} bs-hw-card--${run.provider}${swipe.dragging ? ' is-swiping' : ''}`}
      data-testid={`headless-viewer-${surface}`}
      data-provider={run.provider}
      aria-label={`Headless ${label} watcher`}
      style={swipeable ? swipe.style : undefined}
    >
      <header className="bs-hw-head" onPointerDown={swipeable ? swipe.onPointerDown : undefined}>
        <span className={`bs-hw-badge bs-hw-badge--${run.provider}`}>
          <ProviderMark id={run.provider} size={13} />
          <span>{PROVIDER_SHORT[run.provider]}</span>
        </span>
        <span className={`bs-hw-status ${run.alive ? 'bs-hw-status--live' : outcome === 'failed' ? 'bs-hw-status--failed' : 'bs-hw-status--done'}`}>
          <span className="bs-hw-status__dot" aria-hidden />
          {run.alive ? 'Live' : outcome === 'failed' ? 'Failed' : 'Finished'} · {elapsed}
        </span>
        <span className="bs-hw-cmd" title={run.commandLine || run.commandSummary}>{run.commandSummary}</span>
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

      <StepStrip items={items} />
      {nowLine && <div className="bs-hw-now" data-testid="headless-now"><span className="bs-hw-now__dot" aria-hidden />now: {nowLine}</div>}

      <div className="bs-hw-body" ref={scrollerRef} onScroll={onScroll} tabIndex={0}>
        {run.droppedEvents > 0 && <div className="bs-hw-earlier" data-testid="headless-earlier">{run.droppedEvents} earlier steps not kept</div>}
        {items.map((item, idx) => item.type === 'tool'
          ? <ToolPill key={idx} step={item} />
          : <EventRow key={idx} event={item.event} />)}
        {!realEvents && <ProcessPanel run={run} now={now} />}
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

function Pill({ run, onOpen }: { run: HeadlessRun; onOpen: () => void }) {
  const swipe = useSwipeDismiss(() => dismissHeadlessRun(run.id))
  const outcome = runOutcome(run)
  return (
    <div
      className={`bs-hw-pillwrap${swipe.dragging ? ' is-swiping' : ''}`}
      style={swipe.style}
      onPointerDown={swipe.onPointerDown}
    >
      <button
        type="button"
        data-swipe-handle
        className={`bs-hw-pill bs-hw-pill--${run.provider}`}
        data-testid="headless-pill"
        data-provider={run.provider}
        data-state={outcome}
        title={`Open headless ${PROVIDER_NAME[run.provider]} stream (${run.commandSummary}). Drag sideways to dismiss.`}
        onClick={onOpen}
      >
        <span className={`bs-hw-pill__pulse ${run.alive ? 'is-live' : outcome === 'failed' ? 'is-failed' : ''}`} aria-hidden />
        <ProviderMark id={run.provider} size={12} />
        <span className="bs-hw-pill__label">{PROVIDER_SHORT[run.provider]}</span>
        <span className="bs-hw-pill__meta">
          {run.alive ? 'live' : outcome === 'failed' ? 'failed' : 'done'}
          {run.events.length > 0 ? ` · ${run.events.length}` : ''}
        </span>
      </button>
      <button
        type="button"
        className="bs-hw-pill__x"
        aria-label={`Dismiss ${PROVIDER_NAME[run.provider]} watcher`}
        title="Dismiss (does not stop the process)"
        onClick={() => dismissHeadlessRun(run.id)}
      >
        <span className="codicon codicon-close" aria-hidden />
      </button>
    </div>
  )
}

/** Past two pills, one chip ("3 agents") that opens a vertical list upwards. */
function StackChip({ pills }: { pills: HeadlessRun[] }) {
  const [open, setOpen] = useState(false)
  const live = pills.filter(r => r.alive).length
  const finished = pills.length - live
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])
  return (
    <div className="bs-hw-stack">
      <button
        type="button"
        className={`bs-hw-stackchip${live > 0 ? ' has-live' : ''}`}
        data-testid="headless-stack"
        aria-expanded={open}
        onClick={() => setOpen(o => !o)}
        title="Headless agents under your terminals"
      >
        <span className="bs-hw-stackchip__count">{pills.length} agents</span>
        {live > 0 && <span className="bs-hw-stackchip__live">{live} live</span>}
        <span aria-hidden>{open ? '▴' : '▾'}</span>
      </button>
      {open && (
        <div className="bs-hw-stacklist" role="region" aria-label="Headless agent watchers" data-testid="headless-stack-list">
          {finished > 0 && (
            <button type="button" className="bs-hw-clear" onClick={() => clearFinishedHeadlessRuns()}>Clear finished ({finished})</button>
          )}
          {pills.map(run => <Pill key={run.id} run={run} onOpen={() => { setHeadlessRunMode(run.id, 'floating'); setOpen(false) }} />)}
        </div>
      )}
    </div>
  )
}

/**
 * The dock lives in the status-bar row so pills never cover the terminal's
 * bottom rows. A floating overlay (the user's own pop-out) is drawn in a
 * portal above everything.
 */
export function HeadlessWatcherDock() {
  const runs = useHeadlessRuns()
  const visible = runs.filter(r => !r.dismissed)
  if (visible.length === 0) return null

  const floatingRun = visible.find(r => r.mode === 'floating') ?? null
  const pills = visible.filter(r => r.mode !== 'floating' && r.mode !== 'split')
  const finished = pills.filter(r => !r.alive).length

  return (
    <div className="bs-hw-dock" data-testid="headless-watcher-dock">
      {pills.length > 0 && (
        <div className="bs-hw-pills" role="region" aria-label="Headless agent watchers">
          {shouldStack(pills.length)
            ? <StackChip pills={pills} />
            : <>
                {pills.map(run => <Pill key={run.id} run={run} onOpen={() => setHeadlessRunMode(run.id, 'floating')} />)}
                {finished > 1 && <button type="button" className="bs-hw-clear" onClick={() => clearFinishedHeadlessRuns()}>Clear finished</button>}
              </>}
        </div>
      )}
      {floatingRun && createPortal(
        <div className="bs-hw-floatdock"><HeadlessStreamCard run={floatingRun} surface="floating" /></div>,
        document.body,
      )}
    </div>
  )
}

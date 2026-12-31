// Read-only viewer for child agents. The terminal owns the process.
import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import './HeadlessAgentView.css'
import { ProviderMark, PROVIDER_NAME } from './ProviderMark'
import { LimitsLeft } from './UsageCard'
import { MarkdownText } from './LazyMarkdown'
import { terminalTailLines } from '../lib/terminalSessions'
import { useSwipeDismiss } from '../lib/useSwipeDismiss'
import { Activity } from './headless/Activity'
import { Changes, Failures, FileList } from './headless/Changes'
import { readSetting, remember, useFloatSize, useInView, useViewerRuns } from './headless/viewHooks'
import {
  clearFinishedHeadlessRuns, dismissHeadlessRun, setHeadlessRunMode,
  type HeadlessProvider, type HeadlessRun,
} from '../state/headlessWatch'
import { emptyState, processState, runOutcome, shouldStack } from '../state/headlessPolicy'
import {
  advanceDigest, changeSummary, finalMessage, finishState, formatDuration, runDurationMs,
  statusPhrase, taskFromCommandLine, usageParts, type Digest, type FinishState,
} from '../state/headlessSummary'

const PROVIDER_SHORT: Record<HeadlessProvider, string> = {
  claude: 'Claude',
  codex: 'Codex',
  gemini: 'Gemini',
}

const QUIET_AFTER_MS = 20_000
const Reply = memo(MarkdownText)

/** A 1 Hz clock that only runs while `active` and the window is visible. */
function useNow(active: boolean, intervalMs = 1000): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return
    let id: number | null = null
    const start = () => {
      if (id !== null || document.hidden) return
      setNow(Date.now())
      id = window.setInterval(() => setNow(Date.now()), intervalMs)
    }
    const stop = () => {
      if (id === null) return
      window.clearInterval(id)
      id = null
    }
    const onVisibility = () => (document.hidden ? stop() : start())
    start()
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      stop()
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [active, intervalMs])
  return now
}

/** What is known when no readable log exists: process state, command, children, the pane's own tail. */
function ProcessPanel({ run }: { run: HeadlessRun }) {
  const now = useNow(run.alive)
  const name = PROVIDER_NAME[run.provider]
  const empty = emptyState(run, name, now)
  const state = processState(run, now)
  const tail = terminalTailLines(run.parentPaneId, 5)
  return (
    <div className="bs-hw-empty bs-hw-empty--process" data-testid="headless-empty" data-no-log={empty.noLog ? 'true' : 'false'}>
      <div>
        <strong>{empty.headline}</strong>
        <span>{empty.detail}</span>
        <dl className="bs-hw-facts">
          <dt>Process</dt>
          <dd>{state === 'exited' ? 'exited (exit status is not visible: the shell owns it)' : state === 'cpu-active' ? 'running, CPU-active' : 'running, idle right now'}</dd>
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

/** Elapsed time, in its own component so the 1 Hz tick re-renders one span, not the card. */
function Elapsed({ run }: { run: HeadlessRun }) {
  const { ref, visible } = useInView<HTMLSpanElement>()
  const now = useNow(run.alive && visible)
  const ms = runDurationMs(run, now)
  return <span ref={ref} className="bs-hw-elapsed">{ms === null ? '' : formatDuration(ms)}</span>
}

const FINISH_LABEL: Record<FinishState, string> = { running: 'Live', success: 'Completed', error: 'Failed', ended: 'Exited' }

/** Docked split-pane host for a headless child agent run. */
export function HeadlessAgentPane({ runId }: { runId: string }) {
  const runs = useViewerRuns(runId)
  const run = runs.find(r => r.id === runId)
  if (!run) {
    return (
      <div className="bs-hw-empty" style={{ height: '100%' }}>
        <span>Headless watcher closed.</span>
      </div>
    )
  }
  return <Viewer key={run.id} run={run} surface="split" />
}

function Pill({ run, onOpen }: { run: HeadlessRun; onOpen: () => void }) {
  const swipe = useSwipeDismiss(() => dismissHeadlessRun(run.id))
  const outcome = runOutcome(run)
  return (
    <div
      className={`bs-hw-pillwrap${swipe.dragging ? ' is-swiping' : ''}`}
      style={{ ...swipe.style, opacity: undefined }}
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
        <ProviderMark id={run.provider} size={15} />
        <span className="bs-hw-pill__label">{PROVIDER_SHORT[run.provider]}</span>
        <span className="bs-hw-pill__meta">
          {outcome} · <Elapsed run={run} />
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

/** Pills for the runs that are neither docked nor floating; past two they collapse into one chip. */
function PillCluster({ pills }: { pills: HeadlessRun[] }) {
  const finished = pills.filter(r => !r.alive).length
  return (
    <div className="bs-hw-pills" role="region" aria-label="Headless agent watchers">
      {shouldStack(pills.length)
        ? <StackChip pills={pills} />
        : <>
            {pills.map(run => <Pill key={run.id} run={run} onOpen={() => setHeadlessRunMode(run.id, 'floating')} />)}
            {finished > 1 && <button type="button" className="bs-hw-clear" onClick={() => clearFinishedHeadlessRuns()}>Clear finished</button>}
          </>}
    </div>
  )
}

/**
 * The dock lives in the status-bar row so pills never cover the terminal's
 * bottom rows. A floating overlay (the user's own pop-out) is drawn in a
 * portal above everything.
 */
export function HeadlessWatcherDock() {
  const runs = useViewerRuns()
  const visible = runs.filter(r => !r.dismissed)
  if (visible.length === 0) return null

  const floatingRun = visible.find(r => r.mode === 'floating') ?? null
  const pills = visible.filter(r => r.mode !== 'floating' && r.mode !== 'split')

  return (
    <div className="bs-hw-dock" data-testid="headless-watcher-dock">
      {pills.length > 0 && <PillCluster pills={pills} />}
      {floatingRun && createPortal(
        <Floating key={floatingRun.id} run={floatingRun} />,
        document.body,
      )}
    </div>
  )
}

/**
 * Fullscreen terminal hides the status bar, and the dock with it. This puts
 * the same pills in the right end of the pane's 24 px header band, a strip
 * that has no terminal rows under it. The floating overlay still comes from
 * `HeadlessWatcherDock`, which stays mounted. Clicking a pill reopens the
 * overlay exactly as in the status bar.
 */
export function HeadlessCornerStack() {
  const runs = useViewerRuns()
  const pills = runs.filter(r => !r.dismissed && r.mode !== 'floating' && r.mode !== 'split')
  if (pills.length === 0) return null
  return (
    <div className="bs-hw-corner" data-testid="headless-corner-stack">
      <PillCluster pills={pills} />
    </div>
  )
}

function Outcome({ run, digest, visible }: { run: HeadlessRun; digest: Digest; visible: boolean }) {
  const now = useNow(run.alive && visible)
  const state = finishState(run.alive, digest)
  const error = digest.result?.text.trim().split('\n', 1)[0]
  let phrase = statusPhrase(digest, run.alive, run.cwd)
  if (state === 'success') phrase = 'Finished'
  else if (state === 'error') phrase = error ? `Failed: ${error}` : 'Failed'
  else if (state === 'ended') phrase = 'Exited. No final result was reported.'
  else if (!phrase) phrase = digest.hasReal ? 'Working' : processState(run, now) === 'cpu-active'
    ? 'Working, nothing logged yet' : 'Waiting for its first event'
  const quiet = run.alive ? now - (run.lastEventAt ?? run.startedAt) : 0
  const icon = state === 'success' ? 'check' : state === 'error' ? 'error' : 'circle-outline'
  return (
    <div className="bs-hw-now" data-testid="headless-now" data-state={state}>
      <span className={`codicon codicon-${icon}`} aria-hidden />
      <strong role="status" title={phrase}>{phrase}</strong>
      {quiet >= QUIET_AFTER_MS && <span className="bs-hw-quiet">no new event for {formatDuration(quiet)}</span>}
    </div>
  )
}

function Task({ task, command }: { task: string | null; command: string }) {
  const [open, setOpen] = useState(false)
  const full = task || command
  return (
    <button type="button" className={`bs-hw-task${task ? '' : ' bs-hw-task--none'}`} aria-expanded={open}
      title={open ? 'Collapse task' : 'Show full task'} onClick={() => setOpen(!open)}>
      <span>{open ? full : full.trim().split('\n', 1)[0]}</span>
      <span className={`codicon codicon-chevron-${open ? 'up' : 'down'}`} aria-hidden />
    </button>
  )
}

function Action({ label, icon, onClick, title = label }: { label: string; icon: string; title?: string; onClick: () => void }) {
  return (
    <button type="button" title={title} aria-label={label} onClick={onClick}>
      <span className={`codicon codicon-${icon}`} aria-hidden />
    </button>
  )
}

function Usage({ digest }: { digest: Digest }) {
  const parts = digest.usage ? usageParts(digest.usage) : []
  if (!parts.length) return null
  return <div className="bs-hw-usage" aria-label="Reported usage">{parts.map(part => <span key={part}>{part}</span>)}</div>
}

function CopyActions({ reply, task, children }: { reply?: string; task: string | null; children: ReactNode }) {
  const [message, setMessage] = useState('')
  useEffect(() => {
    if (!message) return
    const timeout = window.setTimeout(() => setMessage(''), 2000)
    return () => window.clearTimeout(timeout)
  }, [message])
  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value)
      setMessage('Copied')
    } catch { setMessage('Could not copy') }
  }
  return (
    <footer className="bs-hw-foot">
      {children}
      <div className="bs-hw-copy">
        <button type="button" disabled={!reply} onClick={() => reply && void copy(reply)}>Copy reply</button>
        <button type="button" disabled={!task} onClick={() => task && void copy(task)}>Copy task</button>
        <span role="status">{message}</span>
      </div>
    </footer>
  )
}

const VIEWS = ['Summary', 'Changes', 'Activity'] as const
type View = typeof VIEWS[number]
const VIEW_KEY = 'bs.headless.view'
type ViewerProps = { run: HeadlessRun; surface: 'floating' | 'split' }

function Viewer(props: ViewerProps) {
  const { ref, visible } = useInView<HTMLDivElement>()
  return <div ref={ref} className="bs-hw-host"><Card {...props} visible={visible} /></div>
}

const Card = memo(function Card({ run, surface, visible }: ViewerProps & { visible: boolean }) {
  const [view, setView] = useState<View>(() => {
    const saved = readSetting(VIEW_KEY)
    return VIEWS.find(v => v === saved) ?? 'Summary'
  })
  const [selected, setSelected] = useState<string | null>(null)
  const swipe = useSwipeDismiss(() => dismissHeadlessRun(run.id))
  const floating = surface === 'floating'
  const digestRef = useRef<Digest | null>(null)
  const digest = useMemo(() => {
    const next = advanceDigest(digestRef.current, run.events, run.droppedEvents)
    digestRef.current = next
    return next
  }, [run.events, run.droppedEvents])
  const showFiles = view !== 'Activity'
  const { files, failures } = useMemo(() => changeSummary(showFiles ? digest.nodes : []), [digest.nodes, showFiles])
  const state = finishState(run.alive, digest)
  const task = useMemo(() => digest.prompt || taskFromCommandLine(run.commandLine, run.provider),
    [digest.prompt, run.commandLine, run.provider])
  const final = useMemo(() => run.alive ? null : finalMessage(digest, false), [digest, run.alive])
  const result = final?.event
  const duration = result && runDurationMs(run, Date.now())
  const select = (next: View, path: string | null = null) => {
    setView(next)
    remember(VIEW_KEY, next)
    setSelected(path)
  }
  return (
    <section className={`bs-hw-card bs-hw-card--${surface}`} data-testid={`headless-viewer-${surface}`}
      data-provider={run.provider} data-state={state} aria-label={`Headless ${PROVIDER_NAME[run.provider]} watcher`}
      style={floating ? { ...swipe.style, opacity: undefined } : undefined}>
      <header className="bs-hw-head" onPointerDown={floating ? swipe.onPointerDown : undefined}>
        <div className="bs-hw-identity">
          <ProviderMark id={run.provider} size={18} />
          <strong>{PROVIDER_SHORT[run.provider]}</strong>
          <span data-testid="headless-status">{FINISH_LABEL[state]} · <Elapsed run={run} /></span>
        </div>
        <div className="bs-hw-actions">
          {floating
            ? <Action label="Dock" icon="split-horizontal" title="Dock beside the terminal" onClick={() => setHeadlessRunMode(run.id, 'split')} />
            : <Action label="Float" icon="link-external" title="Float over the workspace" onClick={() => setHeadlessRunMode(run.id, 'floating')} />}
          <Action label="Hide" icon="chrome-minimize" onClick={() => setHeadlessRunMode(run.id, 'minimized')} />
          <Action label="Close headless watcher" icon="close" title="Close watcher and leave the process running" onClick={() => dismissHeadlessRun(run.id)} />
        </div>
        <Task task={task} command={run.commandLine || run.commandSummary} />
      </header>
      <Outcome run={run} digest={digest} visible={visible} />
      <div className="bs-hw-nav">
        <div role="group" aria-label="Run view">
          {VIEWS.map(v => <button type="button" key={v} aria-pressed={view === v} onClick={() => select(v)}>{v}</button>)}
        </div>
        <LimitsLeft provider={run.provider} />
      </div>
      {view === 'Activity'
        ? <Activity tools={digest.counts.tools} nodes={digest.nodes} dropped={run.droppedEvents} cwd={run.cwd} alive={run.alive} />
        : <div key={view} className="bs-hw-body" tabIndex={0} aria-label={view}>
            {run.droppedEvents > 0 && <p className="bs-hw-muted">Earlier events are missing. File and failure lists may be incomplete.</p>}
            {view === 'Changes'
              ? <Changes files={files} selected={selected} cwd={run.cwd} alive={run.alive} />
              : <div className="bs-hw-summary" data-testid="headless-summary">
                  {digest.reply && <div className="bs-hw-reply"><Reply text={digest.reply.text} /></div>}
                  {!digest.hasReal && visible && <ProcessPanel run={run} />}
                  {digest.hasReal && !digest.reply && !result && <p className="bs-hw-muted">{run.alive ? 'No reply yet.' : 'No reply reported.'} See Activity for steps.</p>}
                  <FileList files={files} cwd={run.cwd} alive={run.alive} onSelect={path => select('Changes', path)} />
                  <Failures failures={failures} />
                  {result && <section className="bs-hw-resultcard" data-testid="headless-result" aria-label="Result">
                    <h3>{FINISH_LABEL[state]}{duration != null && ` · ${formatDuration(duration)}`}</h3>
                    {result.isError && <Reply text={result.text} />}
                    <Usage digest={digest} />
                  </section>}
                </div>}
          </div>}
      <CopyActions reply={digest.reply?.text} task={task}>
        {(!result || view !== 'Summary') && <Usage digest={digest} />}
      </CopyActions>
    </section>
  )
}, (a, b) => {
  if (a.visible !== b.visible || a.surface !== b.surface) return false
  if (!b.visible || a.run === b.run) return true
  // Idle tail polls replace the run object even when the transcript is unchanged.
  return a.run.events.length > 0 && a.run.events === b.run.events && a.run.alive === b.run.alive
})

function Floating({ run }: { run: HeadlessRun }) {
  const { size, ref, drag, adjust } = useFloatSize()
  return (
    <div className="bs-hw-floatdock" ref={ref} style={size}>
      <Viewer run={run} surface="floating" />
      {(['width', 'height'] as const).map(dimension => {
        const horizontal = dimension === 'width'
        const label = horizontal ? 'Resize width with left and right arrows' : 'Resize height with up and down arrows'
        return <button key={dimension} type="button" className={`bs-hw-resize bs-hw-resize--${dimension}`}
          title={label} aria-label={label} onPointerDown={e => drag(e, dimension)}
          onKeyDown={e => {
            const increase = horizontal ? 'ArrowLeft' : 'ArrowUp'
            const decrease = horizontal ? 'ArrowRight' : 'ArrowDown'
            if (e.key !== increase && e.key !== decrease) return
            e.preventDefault()
            adjust(dimension, e.key === increase ? 16 : -16)
          }} />
      })}
    </div>
  )
}

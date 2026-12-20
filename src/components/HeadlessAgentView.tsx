// Rich formatted live viewer for headless child agents (`codex exec`, `claude -p`, `agy -p`).
//
// Renders either docked inside a split pane (`HeadlessAgentPane`) or as a
// floating workspace overlay + a compact pill/stack dock (`HeadlessWatcherDock`).
// A card reads top to bottom: who is running and for how long, the task, one
// live line for what the newest event says it is doing, a tally of what it has
// touched, then a timeline in which consecutive tool calls fold into steps
// ("Explored 6 files"), prose stays open, thinking is one collapsed line, and
// a finished run ends in a Result card. All of it is derived from the events
// the backend already emits (headlessSummary.ts); unknown values are left out.
// The dock sits in the status-bar row; in fullscreen terminal, where that row
// is hidden, `HeadlessCornerStack` puts the same pills in the pane's header
// band. Neither ever covers the terminal's rows.

import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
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
  emptyState,
  processState,
  runOutcome,
  shouldStack,
  type PolicyEvent,
} from '../state/headlessPolicy'
import {
  advanceDigest,
  usageParts,
  finalMessage,
  finishState,
  formatDuration,
  groupTitle,
  runDurationMs,
  shortPath,
  statusPhrase,
  stepFailed,
  stepStatus,
  taskFromCommandLine,
  type Digest,
  type DigestStep,
  type FinishState,
  type TimelineNode,
  type ToolKind,
} from '../state/headlessSummary'

const PROVIDER_SHORT: Record<HeadlessProvider, string> = {
  claude: 'Claude',
  codex: 'Codex',
  gemini: 'Gemini',
}

/** Timeline nodes drawn before "Show earlier steps"; older ones stay in the digest. */
const NODE_WINDOW = 60
/** A live run with no new event for this long says so. */
const QUIET_AFTER_MS = 20_000
/** File chips shown before "+N more". */
const FILE_CHIPS = 6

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

/** Open or close with a height transition; the body mounts on first open and then stays. */
function Collapse({ open, children }: { open: boolean; children: ReactNode }) {
  const [mounted, setMounted] = useState(open)
  useEffect(() => { if (open) setMounted(true) }, [open])
  return (
    <div className={`bs-hw-collapse${open ? ' is-open' : ''}`} aria-hidden={!open}>
      <div className="bs-hw-collapse__inner">{open || mounted ? children : null}</div>
    </div>
  )
}

function Chevron({ open }: { open: boolean }) {
  return <svg className={`bs-hw-chevron${open ? ' is-open' : ''}`} viewBox="0 0 16 16" width="10" height="10" aria-hidden><path d="M5 3l5 5-5 5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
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

const KIND_ICON: Record<ToolKind, ReactNode> = {
  read: <path d="M3 3.5h5a2 2 0 012 2V13a1.5 1.5 0 00-1.5-1.5H3v-8zM13 3.5H8" />,
  edit: <path d="M3 11.5V13h1.5l6.6-6.6-1.5-1.5L3 11.5zM11.9 3.6l.5-.5a1 1 0 011.4 1.4l-.5.5-1.4-1.4z" />,
  command: <path d="M3 4.5l3.5 3.5L3 11.5M8 12h5" />,
  search: <><circle cx="7" cy="7" r="3.5" /><path d="M9.8 9.8L13 13" /></>,
  web: <><circle cx="8" cy="8" r="5" /><path d="M3 8h10M8 3c2 1.6 2 8.4 0 10M8 3c-2 1.6-2 8.4 0 10" /></>,
  agent: <><circle cx="8" cy="5.5" r="2" /><path d="M3.5 13c.4-2.6 2-3.8 4.5-3.8s4.1 1.2 4.5 3.8" /></>,
  plan: <path d="M3 4h10M3 8h10M3 12h6" />,
  other: <path d="M9.5 2.5L4.5 9h3l-1 4.5 5-6.5h-3l1-4.5z" />,
}

function KindIcon({ kind }: { kind: ToolKind }) {
  return <svg className="bs-hw-kind" viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{KIND_ICON[kind]}</svg>
}

/** Cmd/Ctrl+click on a file opens it in the editor; a plain click only reads. */
function openFile(event: { metaKey: boolean; ctrlKey: boolean }, path: string, cwd: string | null) {
  if (!event.metaKey && !event.ctrlKey) return
  void import('../lib/openInEditor').then(m => m.openInEditor({ path }, { cwd })).catch(() => { /* no editor available */ })
}

/** One tool call: a single line that opens to its input, diff and output. */
function ToolRow({ step, alive, newest, cwd }: { step: DigestStep; alive: boolean; newest: boolean; cwd: string | null }) {
  const [open, setOpen] = useState(false)
  const { event, result, info } = step
  const status = stepStatus(step, { alive, isNewest: newest })
  const failed = status === 'failed'
  const badge = status === 'running' ? 'running' : status === 'unfinished' ? 'no result' : result?.exitCode !== undefined ? `exit ${result.exitCode}` : failed ? 'error' : status === 'done' && result ? 'ok' : ''
  const path = info.files[0]
  const target = path && (info.kind === 'read' || info.kind === 'edit') ? shortPath(path, 60, cwd) : info.target
  const hasBody = Boolean(event.input || result?.text || event.diff)
  return (
    <div className={`bs-hw-toolwrap${failed ? ' is-failed' : ''}${status === 'running' ? ' is-running' : ''}`} data-status={status}>
      <button type="button" className="bs-hw-toolrow" aria-expanded={hasBody ? open : undefined} onClick={() => hasBody && setOpen(o => !o)}>
        <KindIcon kind={info.kind} />
        <span className="bs-hw-tool-name">{event.label ?? 'Tool'}</span>
        {target && (
          <code
            className={`bs-hw-tool-target${path ? ' is-file' : ''}`}
            title={path ? `${path} (Cmd+click to open in your editor)` : target}
            onClick={path ? e => { if (e.metaKey || e.ctrlKey) { e.stopPropagation(); openFile(e, path, cwd) } } : undefined}
          >{target}</code>
        )}
        {badge && <span className={`bs-hw-tool-badge bs-hw-tool-badge--${status === 'running' ? 'run' : failed ? 'bad' : 'ok'}`}>{badge}</span>}
      </button>
      {event.diff && <DiffView diff={event.diff} />}
      {hasBody && (
        <Collapse open={open}>
          {event.input && <pre className="bs-hw-io" aria-label="Tool input">{event.input}</pre>}
          {result && result.text && <pre className={`bs-hw-io${failed ? ' is-failed' : ''}`} aria-label="Tool output">{result.text}</pre>}
        </Collapse>
      )}
    </div>
  )
}

/** Consecutive tool calls of one family: "Explored 6 files". A single call is just its row. */
function StepGroup({ node, alive, newest, cwd }: { node: Extract<TimelineNode, { type: 'group' }>; alive: boolean; newest: boolean; cwd: string | null }) {
  const [touched, setTouched] = useState<boolean | null>(null)
  const last = node.steps[node.steps.length - 1]
  const running = node.steps.some((s, i) => stepStatus(s, { alive, isNewest: newest && i === node.steps.length - 1 }) === 'running')
  const failedCount = node.steps.filter(stepFailed).length
  // The newest group opens while it runs; anything the person opened or closed stays that way.
  const open = touched ?? (running && newest)
  if (node.steps.length === 1) return <ToolRow step={last} alive={alive} newest={newest} cwd={cwd} />
  return (
    <div className={`bs-hw-group${running ? ' is-running' : ''}${failedCount ? ' is-failed' : ''}`} data-testid="headless-group" data-family={node.family}>
      <button type="button" className="bs-hw-grouphead" aria-expanded={open} onClick={() => setTouched(!open)}>
        <Chevron open={open} />
        <KindIcon kind={last.info.kind} />
        <span className="bs-hw-grouptitle">{groupTitle(node.steps, running)}</span>
        {failedCount > 0 && <span className="bs-hw-tool-badge bs-hw-tool-badge--bad">{failedCount} failed</span>}
        {running && <span className="bs-hw-tool-badge bs-hw-tool-badge--run">running</span>}
      </button>
      <Collapse open={open}>
        <div className="bs-hw-groupbody">
          {node.steps.map((step, i) => <ToolRow key={step.key} step={step} alive={alive} newest={newest && i === node.steps.length - 1} cwd={cwd} />)}
        </div>
      </Collapse>
    </div>
  )
}

function ThinkingRow({ event }: { event: PolicyEvent }) {
  const [open, setOpen] = useState(false)
  const preview = event.text.replace(/\s+/g, ' ').trim()
  return (
    <div className="bs-hw-thinking">
      <button type="button" className="bs-hw-thinking__head" aria-expanded={open} onClick={() => setOpen(o => !o)}>
        <Chevron open={open} />
        <span className="bs-hw-thinking__label">{event.label ?? 'Thinking'}</span>
        {!open && <span className="bs-hw-thinking-preview">{preview.slice(0, 120)}{preview.length > 120 ? '…' : ''}</span>}
      </button>
      <Collapse open={open}><p className="bs-hw-thinking-body">{event.text}</p></Collapse>
    </div>
  )
}

function ResultCard({ event, reported, state }: { event: PolicyEvent; reported: boolean; state: FinishState }) {
  const failed = state === 'error' || event.isError === true
  return (
    <section className={`bs-hw-resultcard${failed ? ' is-failed' : ''}`} data-testid="headless-result" aria-label={reported ? 'Result' : 'Final message'}>
      <div className="bs-hw-result-tag">{failed ? 'Error result' : reported ? 'Result' : 'Final message'}</div>
      <MarkdownText text={event.text} />
    </section>
  )
}

interface NodeCtx {
  alive: boolean
  cwd: string | null
  /** Node key of the final message / result card, or -1. */
  finalKey: number
  finalReported: boolean
  state: FinishState
}

const NodeView = memo(function NodeView({ node, newest, ctx }: { node: TimelineNode; newest: boolean; ctx: NodeCtx }) {
  if (node.type === 'group') return <StepGroup node={node} alive={ctx.alive} newest={newest} cwd={ctx.cwd} />
  const { event } = node
  if (node.key === ctx.finalKey) return <ResultCard event={event} reported={ctx.finalReported} state={ctx.state} />
  if (node.type === 'thinking') return <ThinkingRow event={event} />
  if (node.type === 'status') {
    return (
      <div className="bs-hw-event bs-hw-event--status">
        <span className="bs-hw-status-tag">{event.label ?? 'Status'}</span>
        <span>{event.text}</span>
      </div>
    )
  }
  if (node.type === 'ansi') {
    return (
      <pre className="bs-hw-event bs-hw-event--ansi">
        <AnsiLine text={event.text} />
      </pre>
    )
  }
  return (
    <div className={`bs-hw-event bs-hw-event--${node.type}${event.isError ? ' is-failed' : ''}`}>
      <MarkdownText text={event.text} />
    </div>
  )
})

/** What is known when no readable log exists: process state, command, children, the pane's own tail. */
function ProcessPanel({ run }: { run: HeadlessRun }) {
  const now = useNow(run.alive)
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
          <dd>{formatDuration(runDurationMs(run, now) ?? 0)}</dd>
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
  const now = useNow(run.alive)
  const ms = runDurationMs(run, now)
  return <span className="bs-hw-elapsed">{ms === null ? '' : formatDuration(ms)}</span>
}

const FINISH_LABEL: Record<FinishState, string> = { running: 'Live', success: 'Completed', error: 'Failed', ended: 'Exited' }

/** What the agent is doing now (live), or how it ended (finished). Ticks on its own for the "quiet" note. */
function NowLine({ run, digest }: { run: HeadlessRun; digest: Digest }) {
  const now = useNow(run.alive)
  const state = finishState(run.alive, digest)
  if (state !== 'running') {
    const duration = runDurationMs(run, now)
    const took = duration === null ? '' : ` in ${formatDuration(duration)}`
    const failedTools = digest.counts.failed
    const detail = state === 'success' ? `Completed${took}`
      : state === 'error' ? `The agent reported an error${took}`
      : `Exited${took}. No final result was reported, so this is not counted as success`
    return (
      <div className={`bs-hw-now bs-hw-now--${state}`} data-testid="headless-now" data-state={state}>
        <span className="bs-hw-now__mark" aria-hidden />
        <span>{detail}{failedTools > 0 ? ` · ${failedTools} tool ${failedTools === 1 ? 'call' : 'calls'} failed` : ''}</span>
      </div>
    )
  }
  let phrase = statusPhrase(digest, true, run.cwd)
  if (!phrase) phrase = !digest.hasReal ? (processState(run, now) === 'cpu-active' ? 'Working, nothing logged yet' : 'Waiting for its first event') : 'Working'
  const quiet = run.lastEventAt !== null && now - run.lastEventAt > QUIET_AFTER_MS ? now - run.lastEventAt : null
  return (
    <div className="bs-hw-now bs-hw-now--running" data-testid="headless-now" data-state="running">
      <span className="bs-hw-eq" aria-hidden><i /><i /><i /></span>
      <span className="bs-hw-now__phrase">{phrase}</span>
      {quiet !== null && <span className="bs-hw-now__quiet">no new event for {formatDuration(quiet)}</span>}
    </div>
  )
}

function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`
}

/** Counts and file chips from the digest, plus tokens and cost when the agent reported them (never estimated). */
function SummaryStrip({ digest, cwd }: { digest: Digest; cwd: string | null }) {
  const [all, setAll] = useState(false)
  const { counts, files } = digest
  const usage = digest.usage ? usageParts(digest.usage) : []
  if (counts.tools === 0 && usage.length === 0) return null
  const filesRead = files.filter(f => f.read).length || counts.read
  const filesEdited = files.filter(f => f.edited).length || counts.edit
  const stats: { key: string; text: string; tone?: string }[] = [
  ]
  if (counts.tools) stats.push({ key: 'tools', text: plural(counts.tools, 'tool call') })
  if (filesRead) stats.push({ key: 'read', text: `${plural(filesRead, 'file')} read` })
  if (filesEdited) stats.push({ key: 'edit', text: `${plural(filesEdited, 'file')} edited`, tone: 'edit' })
  if (counts.command) stats.push({ key: 'cmd', text: plural(counts.command, 'command') })
  if (counts.search) stats.push({ key: 'search', text: plural(counts.search, 'search', 'searches') })
  if (counts.web) stats.push({ key: 'web', text: plural(counts.web, 'web lookup') })
  if (counts.agent) stats.push({ key: 'agent', text: plural(counts.agent, 'subagent task') })
  if (counts.failed) stats.push({ key: 'failed', text: `${counts.failed} failed`, tone: 'bad' })
  if (usage.length) stats.push({ key: 'usage', text: usage.join(' · '), tone: 'usage' })
  // Edited files first: they are what changed.
  const ordered = [...files].sort((a, b) => Number(b.edited) - Number(a.edited))
  const shown = all ? ordered : ordered.slice(0, FILE_CHIPS)
  return (
    <div className="bs-hw-summary" data-testid="headless-summary">
      <div className="bs-hw-stats">
        {stats.map(stat => <span key={stat.key} className={`bs-hw-stat${stat.tone ? ` bs-hw-stat--${stat.tone}` : ''}`}>{stat.text}</span>)}
      </div>
      {ordered.length > 0 && (
        <div className="bs-hw-files" aria-label="Files touched">
          {shown.map(file => (
            <button
              key={file.path}
              type="button"
              className={`bs-hw-filechip${file.edited ? ' is-edited' : ''}`}
              title={`${file.path}${file.edited ? ' (edited)' : ' (read)'}. Cmd+click to open in your editor`}
              onClick={e => openFile(e, file.path, cwd)}
            >{shortPath(file.path, 28, cwd).split('/').slice(-2).join('/')}</button>
          ))}
          {ordered.length > FILE_CHIPS && (
            <button type="button" className="bs-hw-filechip bs-hw-filechip--more" onClick={() => setAll(a => !a)}>{all ? 'fewer' : `+${ordered.length - FILE_CHIPS} more`}</button>
          )}
        </div>
      )}
    </div>
  )
}

/** The prompt, one line; a click shows all of it. When the stream shows none, the command is the next best thing. */
function TaskLine({ run, task }: { run: HeadlessRun; task: string | null }) {
  const [open, setOpen] = useState(false)
  if (!task) {
    return <div className="bs-hw-task bs-hw-task--none" title={run.commandLine || run.commandSummary}><code>{run.commandSummary}</code></div>
  }
  return (
    <div className="bs-hw-task">
      <button type="button" className="bs-hw-task__line" aria-expanded={open} onClick={() => setOpen(o => !o)} title={open ? 'Collapse' : 'Show the whole task'}>
        <Chevron open={open} />
        <span className={open ? 'is-open' : ''}>{task}</span>
      </button>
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
  const [follow, setFollow] = useState(true)
  const [windowAll, setWindowAll] = useState(false)
  const scrollerRef = useRef<HTMLDivElement>(null)
  const swipe = useSwipeDismiss(() => dismissHeadlessRun(run.id))

  // Folded incrementally: only events not seen before are read, and counts keep going past the buffer cap.
  const digestRef = useRef<Digest | null>(null)
  const digest = useMemo(() => {
    const next = advanceDigest(digestRef.current, run.events, run.droppedEvents)
    digestRef.current = next
    return next
  }, [run.events, run.droppedEvents])

  const state = finishState(run.alive, digest)
  const final = useMemo(() => finalMessage(digest, run.alive), [digest, run.alive])
  const task = digest.prompt ?? taskFromCommandLine(run.commandLine, run.provider)

  // A Claude result repeats the last reply; show it once, as the card.
  const nodes = useMemo(() => {
    if (!digest.result) return digest.nodes
    const at = digest.nodes.findIndex(n => n.type === 'result')
    const before = at > 0 ? digest.nodes[at - 1] : null
    if (before?.type === 'text' && before.event.text.trim() === digest.result.text.trim()) return digest.nodes.filter((_, i) => i !== at - 1)
    return digest.nodes
  }, [digest])
  const shownFrom = windowAll ? 0 : Math.max(0, nodes.length - NODE_WINDOW)
  const visible = shownFrom > 0 ? nodes.slice(shownFrom) : nodes
  const ctx = useMemo<NodeCtx>(() => ({
    alive: run.alive,
    cwd: run.cwd,
    finalKey: final?.key ?? -1,
    finalReported: final?.reported ?? false,
    state,
  }), [run.alive, run.cwd, final, state])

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

  const label = PROVIDER_NAME[run.provider]
  const swipeable = surface === 'floating'

  return (
    <section
      className={`bs-hw-card bs-hw-card--${surface} bs-hw-card--${run.provider}${swipe.dragging ? ' is-swiping' : ''}`}
      data-testid={`headless-viewer-${surface}`}
      data-provider={run.provider}
      data-state={state}
      aria-label={`Headless ${label} watcher`}
      style={swipeable ? swipe.style : undefined}
    >
      <header className="bs-hw-head" onPointerDown={swipeable ? swipe.onPointerDown : undefined}>
        <span className={`bs-hw-badge bs-hw-badge--${run.provider}`}>
          <ProviderMark id={run.provider} size={13} />
          <span>{PROVIDER_SHORT[run.provider]}</span>
        </span>
        <span className={`bs-hw-status bs-hw-status--${state}`} data-testid="headless-status">
          <span className="bs-hw-status__dot" aria-hidden />
          {FINISH_LABEL[state]} · <Elapsed run={run} />
        </span>
        <span className="bs-hw-spacer" />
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

      <div className="bs-hw-brief">
        <TaskLine run={run} task={task} />
        <NowLine run={run} digest={digest} />
      </div>
      <SummaryStrip digest={digest} cwd={run.cwd} />

      <div className="bs-hw-body" ref={scrollerRef} onScroll={onScroll} tabIndex={0} data-testid="headless-timeline">
        {run.droppedEvents > 0 && <div className="bs-hw-earlier" data-testid="headless-earlier">{run.droppedEvents} earlier steps not kept</div>}
        {shownFrom > 0 && (
          <button type="button" className="bs-hw-showearlier" onClick={() => setWindowAll(true)}>Show {shownFrom} earlier {shownFrom === 1 ? 'step' : 'steps'}</button>
        )}
        {visible.map((node, i) => <NodeView key={node.key} node={node} newest={shownFrom + i === nodes.length - 1} ctx={ctx} />)}
        {!digest.hasReal && <ProcessPanel run={run} />}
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
  const runs = useHeadlessRuns()
  const visible = runs.filter(r => !r.dismissed)
  if (visible.length === 0) return null

  const floatingRun = visible.find(r => r.mode === 'floating') ?? null
  const pills = visible.filter(r => r.mode !== 'floating' && r.mode !== 'split')

  return (
    <div className="bs-hw-dock" data-testid="headless-watcher-dock">
      {pills.length > 0 && <PillCluster pills={pills} />}
      {floatingRun && createPortal(
        <div className="bs-hw-floatdock"><HeadlessStreamCard run={floatingRun} surface="floating" /></div>,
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
  const runs = useHeadlessRuns()
  const pills = runs.filter(r => !r.dismissed && r.mode !== 'floating' && r.mode !== 'split')
  if (pills.length === 0) return null
  return (
    <div className="bs-hw-corner" data-testid="headless-corner-stack">
      <PillCluster pills={pills} />
    </div>
  )
}

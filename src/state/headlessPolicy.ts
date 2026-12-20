// Pure rules for the headless child agent watcher: when to dismiss, stack,
// auto-clear, how events are bounded and grouped, and what the viewer may claim
// when a provider writes nothing we can read. Kept free of React and IPC so the
// thresholds are unit-tested (headlessPolicy.test.ts).

export type HeadlessProviderId = 'claude' | 'codex' | 'gemini'

export interface PolicyEvent {
  kind: 'text' | 'thinking' | 'tool' | 'tool_result' | 'result' | 'ansi' | 'status' | 'usage'
  label?: string
  text: string
  at?: string
  toolId?: string
  input?: string
  diff?: string
  exitCode?: number
  isError?: boolean
  /** Tokens and cost exactly as the agent reported them (0.2.7). */
  usage?: ReportedUsage
}

export interface ReportedUsage {
  inputTokens?: number
  outputTokens?: number
  cacheReadTokens?: number
  cacheWriteTokens?: number
  costUsd?: number
  /** A running total for the whole run: the newest replaces earlier reports instead of adding to them. */
  cumulative: boolean
}

export interface PolicyActivity {
  cpuMs: number
  zombie: boolean
  children: { pid: number; name: string; command: string }[]
}

export interface PolicyRun {
  provider: HeadlessProviderId
  alive: boolean
  startedAt: number
  endedAt: number | null
  logPath: string | null
  events: PolicyEvent[]
  pinned: boolean
  splitPaneId: string | null
  activity: PolicyActivity | null
  /** Wall-clock time of the last observed CPU growth, or null. */
  cpuActiveAt: number | null
}

/** Finished runs vanish this long after the process exits (unless kept). */
export const AUTO_CLEAR_MS = 8000
/** More than this many pills collapse into one stack chip. */
export const STACK_AFTER = 2
/** Events kept in memory per run; older ones become an "N earlier steps" marker. */
export const EVENT_CAP = 500
/** After this long without any event the viewer says what is actually known. */
export const NO_EVENTS_NOTICE_MS = 10_000
/** Sideways drag distance that dismisses a pill or overlay. */
export const SWIPE_DISMISS_X = 72
/** Downward drag distance that dismisses a pill or overlay. */
export const SWIPE_DISMISS_Y = 56
/** A process counts as CPU-active when its CPU grew within this window. */
export const CPU_ACTIVE_WINDOW_MS = 4000

export function shouldDismissSwipe(dx: number, dy: number): boolean {
  return Math.abs(dx) >= SWIPE_DISMISS_X || dy >= SWIPE_DISMISS_Y
}

/** 1 at rest, fading towards 0.35 as the drag nears the dismiss distance. */
export function swipeOpacity(dx: number, dy: number): number {
  const progress = Math.max(Math.abs(dx) / SWIPE_DISMISS_X, Math.max(0, dy) / SWIPE_DISMISS_Y)
  return Math.max(0.35, 1 - Math.min(1, progress) * 0.65)
}

export function shouldStack(count: number): boolean {
  return count > STACK_AFTER
}

export function isFinished(run: Pick<PolicyRun, 'alive'>): boolean {
  return !run.alive
}

export type RunOutcome = 'live' | 'done' | 'failed'

/** Failed only when the agent itself reported an error result; cancel is not completion and unknown stays "done". */
export function runOutcome(run: Pick<PolicyRun, 'alive' | 'events'>): RunOutcome {
  if (run.alive) return 'live'
  for (let i = run.events.length - 1; i >= 0; i--) {
    const e = run.events[i]
    if (e.kind === 'result') return e.isError ? 'failed' : 'done'
  }
  return 'done'
}

/** Time left before a finished run clears itself, or null when it never will. */
export function msUntilAutoClear(
  run: Pick<PolicyRun, 'alive' | 'endedAt' | 'pinned' | 'splitPaneId'>,
  now: number,
  options: { keepFinished: boolean; delayMs?: number },
): number | null {
  if (options.keepFinished || run.alive || run.endedAt === null) return null
  // A run the user touched after it finished, or docked into a split, stays until closed.
  if (run.pinned || run.splitPaneId) return null
  return Math.max(0, run.endedAt + (options.delayMs ?? AUTO_CLEAR_MS) - now)
}

export function autoClearDue(
  run: Pick<PolicyRun, 'alive' | 'endedAt' | 'pinned' | 'splitPaneId'>,
  now: number,
  options: { keepFinished: boolean; delayMs?: number },
): boolean {
  return msUntilAutoClear(run, now, options) === 0
}

/** Process exit: alive flips to false exactly once and the end time is kept. */
export function nextRunState(
  run: Pick<PolicyRun, 'alive' | 'endedAt'>,
  probeAlive: boolean,
  now: number,
): { alive: boolean; endedAt: number | null } {
  if (!run.alive) return { alive: false, endedAt: run.endedAt ?? now }
  if (probeAlive) return { alive: true, endedAt: null }
  return { alive: false, endedAt: now }
}

/** Append `incoming`, keep the newest `cap`, and report how many fell off. */
export function capEvents<T>(existing: T[], incoming: T[], cap = EVENT_CAP): { events: T[]; dropped: number } {
  if (incoming.length === 0) return { events: existing, dropped: 0 }
  const merged = existing.concat(incoming)
  if (merged.length <= cap) return { events: merged, dropped: 0 }
  return { events: merged.slice(merged.length - cap), dropped: merged.length - cap }
}

export interface LogSource {
  /** `file`: a transcript or log is being tailed. `none`: nothing readable. */
  kind: 'file' | 'none'
  note: string
}

/** Where a provider's headless output can be read from, and what to say when it cannot. */
export function logSource(provider: HeadlessProviderId, logPath: string | null): LogSource {
  if (logPath) return { kind: 'file', note: `Tailing ${logPath.split('/').slice(-2).join('/')}` }
  switch (provider) {
    case 'gemini':
      return { kind: 'none', note: 'Gemini -p writes no log we can read until its conversation folder appears; showing process activity instead.' }
    case 'codex':
      return { kind: 'none', note: 'Codex exec has not written a rollout file for this folder yet; showing process activity instead.' }
    default:
      return { kind: 'none', note: 'Claude -p has not written a session file for this folder yet (--no-session-persistence writes none); showing process activity instead.' }
  }
}

/** Tool events with their result folded in, so a pill can expand to input and output. */
export interface ToolStep {
  type: 'tool'
  event: PolicyEvent
  result: PolicyEvent | null
}
export type RenderItem = ToolStep | { type: 'event'; event: PolicyEvent }

export function groupEvents(events: PolicyEvent[]): RenderItem[] {
  const out: RenderItem[] = []
  const open = new Map<string, ToolStep>()
  for (const event of events) {
    if (event.kind === 'tool') {
      const step: ToolStep = { type: 'tool', event, result: null }
      out.push(step)
      if (event.toolId) open.set(event.toolId, step)
    } else if (event.kind === 'tool_result') {
      const step = event.toolId ? open.get(event.toolId) : undefined
      if (step) step.result = event
      // An orphan result (its call scrolled off) is dropped rather than shown bare.
    } else {
      out.push({ type: 'event', event })
    }
  }
  return out
}

export interface Step {
  n: number
  label: string
  /** True while no result has come back for it. */
  running: boolean
  failed: boolean
}

/** Numbered chips for the order of invocation: every tool call / subagent in sequence. */
export function buildSteps(items: RenderItem[], limit = 60): { steps: Step[]; hidden: number } {
  const all: Step[] = []
  for (const item of items) {
    if (item.type !== 'tool') continue
    all.push({
      n: all.length + 1,
      label: item.event.label ?? 'tool',
      running: item.result === null,
      failed: item.result?.isError === true || (item.result?.exitCode ?? 0) !== 0,
    })
  }
  const hidden = Math.max(0, all.length - limit)
  return { steps: hidden ? all.slice(hidden) : all, hidden }
}

function seconds(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  return s >= 60 ? `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s` : `${s}s`
}

/** The "now:" line: the newest tool without a result, else the newest thought, else null. */
export function currentActivity(run: Pick<PolicyRun, 'alive'>, items: RenderItem[], now: number, toolStartedAt: (event: PolicyEvent) => number | null = () => null): string | null {
  if (!run.alive) return null
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i]
    if (item.type === 'tool' && item.result === null) {
      const started = toolStartedAt(item.event)
      const target = item.event.text ? ` ${item.event.text.length > 60 ? item.event.text.slice(0, 59) + '…' : item.event.text}` : ''
      return `running ${item.event.label ?? 'tool'}${target}${started !== null ? ` · ${seconds(now - started)}` : ''}`
    }
    if (item.type === 'event' && item.event.kind === 'thinking') return 'thinking'
    if (item.type === 'event' && item.event.kind === 'text') return 'writing a reply'
    if (item.type === 'tool') return 'reading the result'
  }
  return null
}

export type ProcessState = 'running' | 'cpu-active' | 'exited'

export function processState(run: Pick<PolicyRun, 'alive' | 'cpuActiveAt'>, now: number): ProcessState {
  if (!run.alive) return 'exited'
  return run.cpuActiveAt !== null && now - run.cpuActiveAt <= CPU_ACTIVE_WINDOW_MS ? 'cpu-active' : 'running'
}

export interface EmptyState {
  headline: string
  detail: string
  /** True once we say plainly that nothing readable exists, instead of "waiting". */
  noLog: boolean
}

/** What the viewer says before any event exists; never "waiting" past `NO_EVENTS_NOTICE_MS`. */
export function emptyState(run: Pick<PolicyRun, 'alive' | 'provider' | 'logPath' | 'startedAt' | 'endedAt' | 'cpuActiveAt'>, name: string, now: number): EmptyState {
  const source = logSource(run.provider, run.logPath)
  if (!run.alive) {
    return {
      headline: `Headless ${name} finished without readable output.`,
      detail: source.kind === 'file' ? `${source.note}, but it held no events.` : source.note,
      noLog: true,
    }
  }
  const waited = now - run.startedAt
  if (waited < NO_EVENTS_NOTICE_MS) {
    return { headline: `Starting headless ${name}…`, detail: source.kind === 'file' ? source.note : 'Looking for its transcript…', noLog: false }
  }
  return {
    headline: source.kind === 'file' ? `Headless ${name} has not logged an event yet.` : `${name} writes no log we can read.`,
    detail: source.note,
    noLog: source.kind === 'none',
  }
}

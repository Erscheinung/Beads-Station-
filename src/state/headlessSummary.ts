// Pure derivation for the headless agent view: what a run is doing right now,
// how its tool calls group into steps, and a running tally of what it touched.
// Everything is read from the event stream the backend already emits; nothing
// is guessed. A value the stream does not carry (tokens, cost, the prompt of a
// provider that does not log it) stays null and the view says so or omits it.
//
// The digest is folded incrementally: `advanceDigest` consumes only the events
// it has not seen, so counts survive the bounded event buffer (they keep
// counting after old events fall off) and a long run is not re-scanned per poll.

import type { HeadlessProviderId, PolicyEvent, ReportedUsage } from './headlessPolicy'

export type ToolKind = 'read' | 'search' | 'edit' | 'command' | 'web' | 'agent' | 'plan' | 'other'
export type ToolFamily = 'explore' | 'edit' | 'command' | 'agent' | 'other'

export interface ToolInfo {
  kind: ToolKind
  /** The one-line thing the tool acts on: a path, a command, a pattern. */
  target: string
  /** Files the call reads or edits (empty for commands and searches). */
  files: string[]
}

const EDIT_TOOLS = new Set(['edit', 'multiedit', 'write', 'notebookedit', 'apply_patch', 'write_file', 'write_to_file', 'replace_file_content', 'multi_replace_file_content', 'replace', 'edit_file', 'str_replace_editor', 'str_replace_based_edit_tool', 'create_file'])
const READ_TOOLS = new Set(['read', 'notebookread', 'read_file', 'read_many_files', 'view_file', 'view_file_outline', 'view_code_item', 'open_file'])
const SEARCH_TOOLS = new Set(['grep', 'glob', 'ls', 'list_dir', 'list_directory', 'find_by_name', 'grep_search', 'search_file_content', 'codebase_search', 'tool_search'])
const COMMAND_TOOLS = new Set(['bash', 'shell', 'shell_command', 'exec_command', 'run_command', 'local_shell', 'command_status', 'bashoutput', 'killshell', 'write_stdin', 'send_command_input'])
const WEB_TOOLS = new Set(['webfetch', 'websearch', 'web_search', 'read_url_content', 'search_web', 'browser_subagent'])
const AGENT_TOOLS = new Set(['task', 'agent', 'spawn_agent', 'wait_agent', 'send_input'])
const PLAN_TOOLS = new Set(['todowrite', 'update_plan', 'exit_plan_mode', 'askuserquestion', 'enterplanmode'])

/** Shell commands that only look at files, so a run of them reads as exploring. */
const READ_COMMANDS = new Set(['cat', 'head', 'tail', 'nl', 'bat', 'less', 'more'])
const SEARCH_COMMANDS = new Set(['rg', 'grep', 'ag', 'find', 'fd', 'ls', 'tree', 'wc', 'git'])

function parseInput(event: PolicyEvent): Record<string, unknown> | null {
  if (!event.input) return null
  try {
    const value = JSON.parse(event.input)
    return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
  } catch {
    return null
  }
}

function unwrapShell(argv: string[]): string {
  if (argv.length >= 3 && /(^|\/)(ba|z|da)?sh$/.test(argv[0]) && /^-\w*c$/.test(argv[1])) return argv[2]
  return argv.join(' ')
}

/** The command a shell-style tool ran, from its input (Codex passes an argv array) or its summary. */
export function commandOf(event: PolicyEvent): string {
  const input = parseInput(event)
  const raw = input?.command ?? input?.cmd ?? input?.CommandLine
  let command = ''
  if (Array.isArray(raw)) command = unwrapShell(raw.map(String))
  else if (typeof raw === 'string') command = raw
  else if (event.text.startsWith('{')) {
    // The input was clipped, so it does not parse: pull the argv out by hand.
    const argv = /"command"\s*:\s*\[([^\]]*)/.exec(event.text)?.[1]
    if (argv) {
      const parts = [...argv.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map(m => m[1].replace(/\\"/g, '"').replace(/\\n/g, ' ').replace(/\\\\/g, '\\'))
      command = unwrapShell(parts)
    } else command = event.text
  } else command = event.text
  return command.trim().replace(/^cd\s+\S+\s*&&\s*/, '')
}

function firstToken(command: string): string {
  return command.split(/\s+/)[0]?.replace(/^.*\//, '') ?? ''
}

function patchFiles(event: PolicyEvent): string[] {
  const source = `${event.input ?? ''}\n${event.diff ?? ''}`
  const found = [...source.matchAll(/^\*\*\* (?:Update|Add|Delete) File: (.+)$/gm)].map(m => m[1].trim())
  return [...new Set(found)]
}

const PATH_KEYS = ['file_path', 'path', 'Path', 'AbsolutePath', 'TargetFile', 'notebook_path', 'filePath']

function pathOf(event: PolicyEvent): string | null {
  const input = parseInput(event)
  for (const key of PATH_KEYS) {
    const value = input?.[key]
    if (typeof value === 'string' && value.trim()) return value.trim()
  }
  const text = event.text.trim()
  if (text && !text.startsWith('{') && !text.endsWith('…') && (!/\s/.test(text) || text.includes('/'))) return text
  return null
}

/** What a tool call is, what it acts on and which files it touches. */
export function classifyTool(event: PolicyEvent): ToolInfo {
  const label = (event.label ?? '').trim()
  const name = label.toLowerCase()
  if (name.startsWith('mcp__') || name.startsWith('mcp:')) {
    return { kind: 'other', target: event.text, files: [] }
  }
  if (name === 'apply_patch' || event.diff?.startsWith('*** Begin Patch')) {
    const files = patchFiles(event)
    return { kind: 'edit', target: files.length === 1 ? files[0] : files.length > 1 ? `${files.length} files` : '', files }
  }
  if (EDIT_TOOLS.has(name)) {
    const path = pathOf(event)
    return { kind: 'edit', target: path ?? '', files: path ? [path] : [] }
  }
  if (READ_TOOLS.has(name)) {
    const path = pathOf(event)
    return { kind: 'read', target: path ?? event.text, files: path ? [path] : [] }
  }
  if (SEARCH_TOOLS.has(name)) return { kind: 'search', target: event.text, files: [] }
  if (WEB_TOOLS.has(name)) return { kind: 'web', target: event.text, files: [] }
  if (AGENT_TOOLS.has(name)) return { kind: 'agent', target: event.text, files: [] }
  if (PLAN_TOOLS.has(name)) return { kind: 'plan', target: '', files: [] }
  if (COMMAND_TOOLS.has(name)) {
    const command = commandOf(event)
    const head = firstToken(command)
    const simple = !/[|;&<>]/.test(command.replace(/2>&1|2>\/dev\/null/g, ''))
    if (simple && READ_COMMANDS.has(head)) {
      const args = command.split(/\s+/).slice(1).filter(a => !a.startsWith('-'))
      const path = args[args.length - 1]
      if (path) return { kind: 'read', target: command, files: [path.replace(/^['"]|['"]$/g, '')] }
    }
    if (simple && SEARCH_COMMANDS.has(head) && (head !== 'git' || /^git\s+(grep|ls-files|status|diff|log|show)\b/.test(command))) {
      return { kind: 'search', target: command, files: [] }
    }
    return { kind: 'command', target: command, files: [] }
  }
  return { kind: 'other', target: event.text, files: [] }
}

export function familyOf(kind: ToolKind): ToolFamily {
  switch (kind) {
    case 'read': case 'search': case 'web': return 'explore'
    case 'edit': return 'edit'
    case 'command': return 'command'
    case 'agent': return 'agent'
    default: return 'other'
  }
}

// ---------- Display helpers ----------

/** Home folders become `~`, and a long path keeps its tail. */
export function shortPath(path: string, max = 52, cwd?: string | null): string {
  let out = path.replace(/^\/(?:Users|home)\/[^/]+/, '~')
  if (cwd) {
    const base = cwd.replace(/^\/(?:Users|home)\/[^/]+/, '~').replace(/\/$/, '')
    if (base && out.startsWith(`${base}/`)) out = out.slice(base.length + 1)
  }
  return out.length > max ? `…${out.slice(out.length - max + 1)}` : out
}

function clip(text: string, max: number): string {
  const one = text.replace(/\s+/g, ' ').trim()
  return one.length > max ? `${one.slice(0, max - 1)}…` : one
}

function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`
}

// ---------- Prompt ----------

/** Flags that take a value, so the value is not mistaken for the prompt. */
const VALUE_FLAGS: Record<HeadlessProviderId, Set<string>> = {
  claude: new Set(['--output-format', '--input-format', '--model', '--permission-mode', '--max-turns', '--settings', '--allowedTools', '--disallowedTools', '--allowed-tools', '--disallowed-tools', '--append-system-prompt', '--system-prompt', '--mcp-config', '--resume', '-r', '--session-id', '--add-dir', '--fallback-model', '--agents', '--plugin-dir']),
  codex: new Set(['-m', '--model', '-C', '--cd', '-c', '--config', '-s', '--sandbox', '-p', '--profile', '-a', '--ask-for-approval', '-i', '--image', '--color', '--output-last-message', '-o', '--output-schema']),
  gemini: new Set(['--model', '-m', '--conversation', '--resume', '--approval-mode']),
}

/**
 * The prompt a headless run was started with, when the command line shows it.
 * The shell's quoting is gone by the time we see argv, so this is best effort:
 * a prompt read from stdin (`-`) or anything unclear returns null rather than a guess.
 */
export function taskFromCommandLine(commandLine: string, provider: HeadlessProviderId): string | null {
  const tokens = commandLine.match(/\S+/g) ?? []
  const gaps = commandLine.trim().match(/\s+/g) ?? []
  const words: string[] = []
  const append = (index: number, word = tokens[index]) => {
    if (words.length) words.push(gaps[index - 1] ?? ' ')
    words.push(word)
  }
  const task = () => {
    const value = words.join('').replace(/^['"]|['"]$/g, '').trim()
    return value && value !== '-' ? value : null
  }
  if (tokens.length < 2) return null
  if (provider === 'gemini') {
    // `-p <prompt>` / `--prompt <prompt>` / `--prompt=<prompt>`: everything after it up to the next flag.
    for (let i = 1; i < tokens.length; i++) {
      const t = tokens[i]
      const eq = /^--prompt=(.*)$/.exec(t)
      if (eq || t === '-p' || t === '--prompt' || t === '--print') {
        if (eq) append(i, eq[1])
        for (let j = i + 1; j < tokens.length && !tokens[j].startsWith('-'); j++) append(j)
        return task()
      }
    }
    return null
  }
  const valueFlags = VALUE_FLAGS[provider]
  for (let i = 1; i < tokens.length; i++) {
    const t = tokens[i]
    if (t.startsWith('-') && t !== '-') {
      if (!t.includes('=') && valueFlags.has(t)) i++
      continue
    }
    if (provider === 'codex' && words.length === 0 && (t === 'exec' || t === 'e')) continue
    append(i)
  }
  return task()
}

// ---------- Timeline ----------

export type StepStatus = 'running' | 'done' | 'failed' | 'unfinished'

export interface DigestStep {
  /** Absolute event index of the call (stable across buffer trims). */
  key: number
  event: PolicyEvent
  result: PolicyEvent | null
  info: ToolInfo
}

export type TimelineNode =
  | { type: 'group'; key: number; family: ToolFamily; steps: DigestStep[] }
  | { type: 'text' | 'thinking' | 'status' | 'ansi' | 'result'; key: number; event: PolicyEvent }

export function stepFailed(step: DigestStep): boolean {
  const r = step.result
  return r !== null && (r.isError === true || (r.exitCode ?? 0) !== 0)
}

/**
 * A tool with a result is done or failed. One without is still running only
 * while the run is alive and it is the newest thing; an agy call has no id to
 * pair a result with, so once anything follows it, it counts as done.
 */
export function stepStatus(step: DigestStep, ctx: { alive: boolean; isNewest: boolean }): StepStatus {
  if (step.result) return stepFailed(step) ? 'failed' : 'done'
  if (!ctx.alive) return 'unfinished'
  if (step.event.toolId || step.info.kind === 'edit') return 'running'
  return ctx.isNewest ? 'running' : 'done'
}

export interface Counts {
  tools: number
  read: number
  search: number
  edit: number
  command: number
  web: number
  agent: number
  failed: number
  messages: number
}

export interface FileTouch { path: string; read: boolean; edited: boolean }

export interface Digest {
  /** Absolute count of events folded so far (`droppedEvents + events.length` at the last advance). */
  consumed: number
  /** Absolute index of the first event still retained. */
  base: number
  nodes: TimelineNode[]
  counts: Counts
  files: FileTouch[]
  /** Tool call -> kind for results not seen yet, so a failure is counted once, under the right kind. */
  pending: Record<string, ToolKind>
  /** Prompt the stream itself reported (agy), else null. */
  prompt: string | null
  /** The agent's own final result event, if one arrived. */
  result: PolicyEvent | null
  /** True once any event of kind other than `status` arrived. */
  hasReal: boolean
  /** Tokens and cost the agent reported, or null: never estimated. */
  usage: RunUsage | null
  /** Keep the reply even when a burst of tools evicts it from the timeline. */
  reply: PolicyEvent | null
}

const EMPTY_COUNTS: Counts = { tools: 0, read: 0, search: 0, edit: 0, command: 0, web: 0, agent: 0, failed: 0, messages: 0 }

export function emptyDigest(): Digest {
  return { consumed: 0, base: 0, nodes: [], counts: EMPTY_COUNTS, files: [], pending: {}, prompt: null, result: null, hasReal: false, usage: null, reply: null }
}

function addFile(files: FileTouch[], path: string, mode: 'read' | 'edited'): FileTouch[] {
  const i = files.findIndex(f => f.path === path)
  if (i === -1) return [...files, { path, read: mode === 'read', edited: mode === 'edited' }]
  if (files[i][mode]) return files
  const next = files.slice()
  next[i] = { ...files[i], [mode]: true }
  return next
}

const add = (a?: number, b?: number) => (a === undefined && b === undefined ? undefined : (a ?? 0) + (b ?? 0))

// Context is a snapshot, never the sum of input tokens across turns.
export interface RunUsage extends ReportedUsage {
  contextTokens?: number
  contextWindow?: number
  contextPercent?: number
}

/** A running total replaces what came before; a per-turn report adds to it. */
export function mergeUsage(previous: RunUsage | null, next: RunUsage): RunUsage {
  if (next.cumulative || !previous) return next
  return {
    inputTokens: add(previous.inputTokens, next.inputTokens),
    outputTokens: add(previous.outputTokens, next.outputTokens),
    cacheReadTokens: add(previous.cacheReadTokens, next.cacheReadTokens),
    cacheWriteTokens: add(previous.cacheWriteTokens, next.cacheWriteTokens),
    costUsd: add(previous.costUsd, next.costUsd),
    contextTokens: next.contextTokens ?? previous.contextTokens,
    contextWindow: next.contextWindow ?? previous.contextWindow,
    contextPercent: next.contextPercent ?? previous.contextPercent,
    cumulative: false,
  }
}

const number = new Intl.NumberFormat('en-US', { maximumFractionDigits: 6 })

export function usageParts(usage: RunUsage): string[] {
  const parts: string[] = []
  const addPart = (value: number | undefined, label: string) => {
    if (value != null && Number.isFinite(value)) parts.push(`${number.format(value)} ${label}`)
  }
  addPart(usage.inputTokens, 'in')
  addPart(usage.outputTokens, 'out')
  addPart(usage.cacheReadTokens, 'cached')
  addPart(usage.cacheWriteTokens, 'cache write')
  if (usage.costUsd != null) parts.push(usage.costUsd.toLocaleString('en-US', {
    style: 'currency', currency: 'USD', maximumFractionDigits: 10,
  }))
  if (usage.contextTokens != null && usage.contextWindow != null) {
    parts.push(`${number.format(usage.contextTokens)} / ${number.format(usage.contextWindow)} context`)
  } else {
    addPart(usage.contextTokens, 'context')
    addPart(usage.contextWindow, 'context window')
  }
  if (usage.contextPercent != null) parts.push(`${number.format(usage.contextPercent)}% context`)
  return parts
}

function foldCounts(digest: Digest, event: PolicyEvent): Digest {
  let { counts, files, pending, prompt, result, hasReal, usage, reply } = digest
  if ((event.kind === 'text' || event.kind === 'result') && !event.isError && event.text.trim()) reply = event
  if (event.usage) usage = mergeUsage(usage, event.usage)
  if (event.kind !== 'status') hasReal = true
  if (event.kind === 'tool') {
    const info = classifyTool(event)
    counts = { ...counts, tools: counts.tools + 1 }
    if (info.kind === 'read' || info.kind === 'search' || info.kind === 'edit' || info.kind === 'command' || info.kind === 'web' || info.kind === 'agent') {
      counts = { ...counts, [info.kind]: counts[info.kind] + 1 }
    }
    for (const file of info.files) files = addFile(files, file, info.kind === 'edit' ? 'edited' : 'read')
    if (event.toolId) pending = { ...pending, [event.toolId]: info.kind }
  } else if (event.kind === 'tool_result') {
    if (event.toolId && event.toolId in pending) {
      if (event.isError === true || (event.exitCode ?? 0) !== 0) counts = { ...counts, failed: counts.failed + 1 }
      const rest = { ...pending }
      delete rest[event.toolId]
      pending = rest
    }
  } else if (event.kind === 'text') {
    counts = { ...counts, messages: counts.messages + 1 }
  } else if (event.kind === 'result') {
    result = event
  } else if (event.kind === 'status' && event.label === 'Prompt' && prompt === null) {
    prompt = event.text
  }
  return { ...digest, counts, files, pending, prompt, result, hasReal, usage, reply }
}

/** Append `events[from..]` to the timeline, copy-on-write so earlier nodes keep their identity. */
function appendNodes(nodes: TimelineNode[], events: PolicyEvent[], from: number, base: number): TimelineNode[] {
  const out = nodes.slice()
  // toolId -> where its step lives, for pairing a late result with its call.
  const open = new Map<string, { node: number; step: number }>()
  out.forEach((node, ni) => {
    if (node.type === 'group') node.steps.forEach((step, si) => { if (step.event.toolId && !step.result) open.set(step.event.toolId, { node: ni, step: si }) })
  })
  for (let i = from; i < events.length; i++) {
    const event = events[i]
    const key = base + i
    if (event.kind === 'tool') {
      const info = classifyTool(event)
      const family = familyOf(info.kind)
      const step: DigestStep = { key, event, result: null, info }
      const last = out[out.length - 1]
      let stepIndex = 0
      if (last?.type === 'group' && last.family === family) {
        stepIndex = last.steps.length
        out[out.length - 1] = { ...last, steps: [...last.steps, step] }
      } else {
        out.push({ type: 'group', key, family, steps: [step] })
      }
      if (event.toolId) open.set(event.toolId, { node: out.length - 1, step: stepIndex })
    } else if (event.kind === 'tool_result') {
      const at = event.toolId ? open.get(event.toolId) : undefined
      if (at) {
        const node = out[at.node]
        if (node?.type === 'group') {
          const steps = node.steps.slice()
          steps[at.step] = { ...steps[at.step], result: event }
          out[at.node] = { ...node, steps }
        }
        open.delete(event.toolId!)
      }
      // An orphan result (its call fell off the buffer) is dropped rather than shown bare.
    } else if (event.kind === 'status' && event.label === 'Prompt') {
      // The prompt is shown in the header, not the timeline.
    } else if (event.kind === 'usage') {
      // Usage is shown in the summary strip, not the timeline.
    } else {
      out.push({ type: event.kind, key, event })
    }
  }
  return out
}

/**
 * Fold the events not yet seen into the digest. `droppedEvents` is how many
 * events fell off the front of the bounded buffer; the digest's counts keep
 * counting through that, and only the timeline is rebuilt when it happens.
 */
export function advanceDigest(prev: Digest | null, events: PolicyEvent[], droppedEvents: number): Digest {
  const total = droppedEvents + events.length
  let digest = prev && prev.consumed <= total && prev.base <= droppedEvents ? prev : emptyDigest()
  if (digest.consumed === total && digest.base === droppedEvents) return digest
  const start = Math.max(0, digest.consumed - droppedEvents)
  for (let i = start; i < events.length; i++) digest = foldCounts(digest, events[i])
  const trimmed = digest.base !== droppedEvents
  const nodes = trimmed ? appendNodes([], events, 0, droppedEvents) : appendNodes(digest.nodes, events, start, droppedEvents)
  return { ...digest, consumed: total, base: droppedEvents, nodes }
}

// ---------- Run state ----------

export type FinishState = 'running' | 'success' | 'error' | 'ended'

/**
 * How a run finished, from what the stream says. `ended` means the process
 * exited and no final result was reported: that could be a cancel, a kill or a
 * provider that logs none (Codex), so it is never shown as success.
 */
export function finishState(alive: boolean, digest: Pick<Digest, 'result'>): FinishState {
  if (alive) return 'running'
  if (!digest.result) return 'ended'
  return digest.result.isError ? 'error' : 'success'
}

/** The agent's final message once finished: its result event, else its last text. */
export function finalMessage(digest: Pick<Digest, 'nodes' | 'result'>, alive: boolean): { event: PolicyEvent; key: number; reported: boolean } | null {
  if (digest.result) {
    const node = [...digest.nodes].reverse().find(n => n.type === 'result')
    return { event: digest.result, key: node?.key ?? -1, reported: true }
  }
  if (alive) return null
  for (let i = digest.nodes.length - 1; i >= 0; i--) {
    const node = digest.nodes[i]
    if (node.type === 'text') return { event: node.event, key: node.key, reported: false }
    if (node.type === 'group') return null
  }
  return null
}

// ---------- Status phrase ----------

function trailingKindRun(steps: DigestStep[]): DigestStep[] {
  const last = steps[steps.length - 1]
  let first = steps.length - 1
  while (first > 0 && steps[first - 1].info.kind === last.info.kind) first--
  return steps.slice(first)
}

/** A short present-tense phrase for what the newest event says the agent is doing; null when nothing is known. */
export function statusPhrase(digest: Pick<Digest, 'nodes'>, alive: boolean, cwd?: string | null): string | null {
  if (!alive) return null
  const last = digest.nodes[digest.nodes.length - 1]
  if (!last) return null
  if (last.type === 'thinking') return 'Thinking'
  if (last.type === 'text') return 'Writing a reply'
  if (last.type === 'result') return 'Wrapping up'
  if (last.type !== 'group') return null
  const newest = last.steps[last.steps.length - 1]
  const running = stepStatus(newest, { alive, isNewest: true }) === 'running'
  if (!running) return 'Reading the tool output'
  const run = trailingKindRun(last.steps)
  const n = run.filter(step => !step.result).length
  switch (newest.info.kind) {
    case 'read': {
      const files = new Set(run.flatMap(s => s.info.files))
      return files.size > 1 ? `Reading ${files.size} files` : `Reading ${shortPath(newest.info.files[0] ?? newest.info.target, 44, cwd)}`
    }
    case 'edit': {
      const files = new Set(run.flatMap(s => s.info.files))
      if (files.size > 1) return `Editing ${files.size} files`
      return newest.info.files[0] ? `Editing ${shortPath(newest.info.files[0], 44, cwd)}` : 'Editing files'
    }
    case 'command': return n > 1 ? `Running ${n} commands` : `Running ${clip(newest.info.target, 48) || 'a command'}`
    case 'search': return n > 1 ? `Searching (${n} lookups)` : `Searching ${clip(newest.info.target, 44)}`.trim()
    case 'web': return 'Looking something up on the web'
    case 'agent': return 'Waiting on a subagent'
    case 'plan': return 'Updating its plan'
    default: return `Waiting for ${newest.event.label ?? 'tool'} result`
  }
}

// ---------- Group titles ----------

/** "Explored 6 files", "Ran 2 commands", "Edited 3 files"; present tense while a step in it still runs. */
export function groupTitle(steps: DigestStep[], live: boolean): string {
  const count = (kind: ToolKind) => steps.filter(s => s.info.kind === kind).length
  const distinct = (kind: ToolKind) => new Set(steps.filter(s => s.info.kind === kind).flatMap(s => s.info.files)).size
  const family = familyOf(steps[0].info.kind)
  if (family === 'explore') {
    const files = Math.max(distinct('read'), count('read'))
    const parts: string[] = []
    if (files) parts.push(plural(files, 'file'))
    if (count('search')) parts.push(plural(count('search'), 'search', 'searches'))
    if (count('web')) parts.push(plural(count('web'), 'web lookup'))
    return `${live ? 'Exploring' : 'Explored'} ${parts.join(', ')}`
  }
  if (family === 'edit') {
    const files = distinct('edit')
    return `${live ? 'Editing' : 'Edited'} ${files > 0 ? plural(files, 'file') : plural(steps.length, 'file')}`
  }
  if (family === 'command') return `${live ? 'Running' : 'Ran'} ${plural(steps.length, 'command')}`
  if (family === 'agent') return `${live ? 'Delegating' : 'Delegated'} ${plural(steps.length, 'task')}`
  return `${live ? 'Using' : 'Used'} ${plural(steps.length, 'tool')}`
}

// ---------- Duration ----------

/** Milliseconds a run took (so far, while alive); null when the start is unknown. */
export function runDurationMs(run: { alive: boolean; startedAt: number; startedAtMs: number | null; endedAt: number | null }, now: number): number | null {
  // Process start from the OS is exact; discovery time can be several seconds late.
  const start = run.startedAtMs !== null && run.startedAtMs <= now ? run.startedAtMs : run.startedAt
  const end = run.alive ? now : run.endedAt
  if (end === null) return null
  return Math.max(0, end - start)
}

export function formatDuration(ms: number): string {
  const s = Math.floor(ms / 1000)
  if (s >= 3600) return `${Math.floor(s / 3600)}h ${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}m`
  if (s >= 60) return `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`
  return `${s}s`
}

// ---------- Changes ----------

export interface PatchLine {
  kind: 'add' | 'remove' | 'context' | 'header'
  text: string
  before?: number
  after?: number
}

export interface FilePatch {
  path: string
  lines: PatchLine[]
  shortened: boolean
  added: number
  removed: number
}

export interface FileChange {
  path: string
  edits: { step: DigestStep; patch: FilePatch }[]
}

/** Only numbered unified hunks have source coordinates. Other patches get sign gutters. */
function patchLines(lines: string[]): PatchLine[] {
  let before: number | undefined
  let after: number | undefined
  return lines.map(text => {
    if (text.startsWith('@@')) {
      const match = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(text)
      before = match ? Number(match[1]) : undefined
      after = match ? Number(match[2]) : undefined
      return { kind: 'header', text }
    }
    if (text.startsWith('*** ') || text.startsWith('\\ ')) return { kind: 'header', text }
    const kind = text.startsWith('+') ? 'add' : text.startsWith('-') ? 'remove' : 'context'
    return {
      kind, text: text.replace(/^[ +\-]/, ''),
      before: kind !== 'add' && before !== undefined ? before++ : undefined,
      after: kind !== 'remove' && after !== undefined ? after++ : undefined,
    }
  })
}

function editText(event: PolicyEvent) {
  const input = parseInput(event)
  const old = input?.old_string ?? input?.old_str
  const next = input?.new_string ?? input?.new_str ?? input?.content
  const lines = (value: unknown, sign: string) => typeof value === 'string' && value
    ? value.replace(/\r?\n$/, '').split(/\r?\n/).map(line => sign + line) : []
  return [...lines(old, '-'), ...lines(next, '+')]
}

/**
 * An edit tool sends the whole old text and the whole new text. Lines that are
 * the same at the start and end of that pair were not changed: show them once,
 * as context, and do not count them.
 */
export function foldUnchanged(lines: readonly string[]): string[] {
  const out: string[] = []
  for (let i = 0; i < lines.length;) {
    let mid = i
    while (mid < lines.length && lines[mid].startsWith('-')) mid++
    let end = mid
    while (end < lines.length && lines[end].startsWith('+')) end++
    if (mid === i || end === mid) { out.push(...lines.slice(i, Math.max(end, i + 1))); i = Math.max(end, i + 1); continue }
    const old = lines.slice(i, mid), next = lines.slice(mid, end)
    const same = (a: string, b: string) => a.slice(1) === b.slice(1)
    let head = 0
    while (head < old.length && head < next.length && same(old[head], next[head])) head++
    let tail = 0
    while (tail < old.length - head && tail < next.length - head && same(old[old.length - 1 - tail], next[next.length - 1 - tail])) tail++
    const context = (line: string) => ' ' + line.slice(1)
    out.push(...old.slice(0, head).map(context), ...old.slice(head, old.length - tail), ...next.slice(head, next.length - tail), ...old.slice(old.length - tail).map(context))
    i = end
  }
  return out
}

// Cache by immutable call so a late result or another tool doesn't reparse a patch.
const parsed = new WeakMap<PolicyEvent, FilePatch[]>()

export function filePatches(step: DigestStep): FilePatch[] {
  const { event, info } = step
  const cached = parsed.get(event)
  if (cached) return cached
  const fallback = editText(event)
  const source = event.diff || (event.label?.toLowerCase() === 'apply_patch' ? event.input : '') || fallback.join('\n')
  const raw = source ? source.replace(/\r?\n$/, '').split(/\r?\n/) : []
  const sections: { path: string; lines: string[] }[] = []
  let section = { path: info.files[0] ?? '', lines: [] as string[] }
  for (let i = 0; i < raw.length; i++) {
    const line = raw[i]
    const header = /^\*\*\* (?:Update|Add|Delete) File: (.+)$/.exec(line)
    if (header || (line.startsWith('--- ') && raw[i + 1]?.startsWith('+++ '))) {
      let path = header?.[1]
      if (!path) {
        const next = raw[++i].slice(4)
        path = (next === '/dev/null' ? line.slice(4) : next).split('\t')[0].replace(/^[ab]\//, '')
      }
      section = { path: path.trim(), lines: [] }
      sections.push(section)
    } else if (!/^\*\*\* (Begin|End) Patch$|^diff --git |^index /.test(line)) {
      section.lines.push(line)
    }
  }
  if (!sections.length) sections.push(section)
  // The native reader clips long strings with an ellipsis and caps Edit sides at 24 lines.
  const clipped = source.endsWith('…') || !!event.input?.endsWith('…') || fallback.length > raw.length
  const patches = sections.map(({ path, lines }, i) => {
    const rows = patchLines(foldUnchanged(lines))
    return {
      path, lines: rows, shortened: clipped && i === sections.length - 1,
      added: rows.filter(row => row.kind === 'add').length,
      removed: rows.filter(row => row.kind === 'remove').length,
    }
  })
  parsed.set(event, patches)
  return patches
}

export function changeSummary(nodes: TimelineNode[]) {
  const files = new Map<string, FileChange>()
  const failures: DigestStep[] = []
  for (const node of nodes) {
    if (node.type !== 'group') continue
    for (const step of node.steps) {
      if (stepFailed(step)) failures.push(step)
      if (step.info.kind !== 'edit') continue
      for (const patch of filePatches(step)) {
        const file = files.get(patch.path) ?? { path: patch.path, edits: [] }
        file.edits.push({ step, patch })
        files.set(patch.path, file)
      }
    }
  }
  return { files: [...files.values()], failures }
}

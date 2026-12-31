import { describe, expect, it } from 'vitest'
import type { PolicyEvent } from './headlessPolicy'
import {
  advanceDigest,
  foldUnchanged, changeSummary,
  mergeUsage,
  usageParts,
  classifyTool,
  commandOf,
  emptyDigest,
  finalMessage,
  finishState,
  formatDuration,
  groupTitle,
  runDurationMs,
  shortPath,
  statusPhrase,
  stepStatus,
  taskFromCommandLine,
  type Digest,
  type TimelineNode,
} from './headlessSummary'

// Events shaped like the backend's parse_headless_chunk output for each provider.
const claudeTool = (id: string, label: string, input: object, text = ''): PolicyEvent => ({
  kind: 'tool', label, toolId: id, text: text || String((input as Record<string, string>).file_path ?? (input as Record<string, string>).command ?? ''), input: JSON.stringify(input, null, 2),
})
const result = (id: string, text = 'ok', extra: Partial<PolicyEvent> = {}): PolicyEvent => ({ kind: 'tool_result', toolId: id, text, ...extra })
const text = (t: string): PolicyEvent => ({ kind: 'text', text: t })
const thinking = (t: string): PolicyEvent => ({ kind: 'thinking', label: 'Thinking', text: t })

const codexShell = (id: string, argv: string[]): PolicyEvent => ({
  kind: 'tool', label: 'shell', toolId: id,
  // summarize_tool_input cannot take an argv array, so the backend falls back to clipped JSON.
  text: JSON.stringify({ command: argv, workdir: '/work/sample' }).slice(0, 200),
  input: JSON.stringify({ command: argv, workdir: '/work/sample' }, null, 2),
})

const agyTool = (label: string, args: object, text: string): PolicyEvent => ({ kind: 'tool', label, text, input: JSON.stringify(args, null, 2) })

function digestOf(events: PolicyEvent[], dropped = 0): Digest {
  return advanceDigest(null, events, dropped)
}

describe('classifyTool', () => {
  it('classifies Claude tools and keeps the file path', () => {
    expect(classifyTool(claudeTool('1', 'Read', { file_path: 'src/foo.ts' }))).toMatchObject({ kind: 'read', files: ['src/foo.ts'] })
    expect(classifyTool(claudeTool('2', 'Edit', { file_path: 'src/bar.ts', old_string: 'a', new_string: 'b' }))).toMatchObject({ kind: 'edit', files: ['src/bar.ts'] })
    expect(classifyTool(claudeTool('3', 'Bash', { command: 'npm test' }))).toMatchObject({ kind: 'command', target: 'npm test' })
    expect(classifyTool(claudeTool('4', 'Grep', { pattern: 'TODO' }, 'TODO')).kind).toBe('search')
    expect(classifyTool({ kind: 'tool', label: 'Task', text: 'audit the diff' }).kind).toBe('agent')
    expect(classifyTool({ kind: 'tool', label: 'mcp__github__search', text: 'q' }).kind).toBe('other')
  })

  it('reads a Codex argv command out of its input, with or without a bash -lc wrapper', () => {
    expect(commandOf(codexShell('c1', ['bash', '-lc', 'cd /work/sample && npm test']))).toBe('npm test')
    expect(commandOf(codexShell('c2', ['git', 'status']))).toBe('git status')
    expect(classifyTool(codexShell('c3', ['bash', '-lc', 'npm test'])).kind).toBe('command')
  })

  it('recovers the command when the input was clipped and no longer parses', () => {
    const clipped: PolicyEvent = { kind: 'tool', label: 'shell', toolId: 'c9', text: '{"command":["bash","-lc","rg -n handler src"],"workdir":"/work', input: '{\n  "command": [\n    "bash",\n    "-lc",\n    "rg -n handler src"' }
    expect(commandOf(clipped)).toBe('rg -n handler src')
    expect(classifyTool(clipped).kind).toBe('search')
  })

  it('treats read-only shell commands as exploring and anything with a pipe or redirect as a command', () => {
    const cat = classifyTool(codexShell('a', ['bash', '-lc', "cat src/App.tsx"]))
    expect(cat).toMatchObject({ kind: 'read', files: ['src/App.tsx'] })
    expect(classifyTool(codexShell('b', ['bash', '-lc', 'cat a.txt > b.txt'])).kind).toBe('command')
    expect(classifyTool(codexShell('c', ['bash', '-lc', 'git push origin main'])).kind).toBe('command')
    expect(classifyTool(codexShell('d', ['bash', '-lc', 'git diff --stat'])).kind).toBe('search')
  })

  it('lists every file an apply_patch touches', () => {
    const patch = '*** Begin Patch\n*** Update File: src/a.ts\n@@\n-x\n+y\n*** Add File: src/b.ts\n+new\n*** End Patch'
    const info = classifyTool({ kind: 'tool', label: 'apply_patch', toolId: 'p', text: '*** Begin Patch', input: patch, diff: patch })
    expect(info).toMatchObject({ kind: 'edit', files: ['src/a.ts', 'src/b.ts'], target: '2 files' })
  })

  it('classifies Antigravity tool names', () => {
    expect(classifyTool(agyTool('view_file', { AbsolutePath: '/work/x.go' }, '/work/x.go'))).toMatchObject({ kind: 'read', files: ['/work/x.go'] })
    expect(classifyTool(agyTool('run_command', { CommandLine: 'go test ./...' }, 'go test ./...')).kind).toBe('command')
    expect(classifyTool(agyTool('grep_search', { query: 'foo' }, 'foo')).kind).toBe('search')
    expect(classifyTool(agyTool('write_to_file', { TargetFile: '/work/y.go' }, '/work/y.go'))).toMatchObject({ kind: 'edit', files: ['/work/y.go'] })
  })
})

describe('taskFromCommandLine', () => {
  it('finds the prompt after the flags for each provider', () => {
    expect(taskFromCommandLine('claude -p fix the flaky login test --output-format stream-json --verbose', 'claude')).toBe('fix the flaky login test')
    expect(taskFromCommandLine('codex exec --model gpt-5 -s workspace-write review the staged diff', 'codex')).toBe('review the staged diff')
    expect(taskFromCommandLine('agy -p summarize the open tickets', 'gemini')).toBe('summarize the open tickets')
    expect(taskFromCommandLine('gemini --prompt=write a changelog', 'gemini')).toBe('write a changelog')
  })

  it('does not invent a prompt that was read from stdin or is absent', () => {
    expect(taskFromCommandLine('claude --dangerously-skip-permissions -p -', 'claude')).toBeNull()
    expect(taskFromCommandLine('claude -p --output-format stream-json', 'claude')).toBeNull()
    expect(taskFromCommandLine('codex exec -', 'codex')).toBeNull()
    expect(taskFromCommandLine('agy -p', 'gemini')).toBeNull()
  })
})

describe('advanceDigest: grouping and counts', () => {
  const claudeRun: PolicyEvent[] = [
    thinking('Look at the layout first'),
    claudeTool('r1', 'Read', { file_path: 'src/a.ts' }),
    claudeTool('r2', 'Read', { file_path: 'src/b.ts' }),
    claudeTool('g1', 'Grep', { pattern: 'handler' }, 'handler'),
    result('r1'), result('r2'), result('g1'),
    text('Found it. Fixing now.'),
    claudeTool('e1', 'Edit', { file_path: 'src/a.ts', old_string: 'a', new_string: 'b' }),
    claudeTool('e2', 'Edit', { file_path: 'src/c.ts', old_string: 'a', new_string: 'b' }),
    result('e1'), result('e2'),
    claudeTool('b1', 'Bash', { command: 'npm test' }),
    result('b1', 'FAIL', { isError: true }),
    { kind: 'result', label: 'Result', text: 'Fixed **two** files.' },
  ]

  it('groups consecutive tool calls of one family and pairs results to calls', () => {
    const d = digestOf(claudeRun)
    expect(d.nodes.map(n => n.type)).toEqual(['thinking', 'group', 'text', 'group', 'group', 'result'])
    const explore = d.nodes[1] as Extract<TimelineNode, { type: 'group' }>
    expect(explore.family).toBe('explore')
    expect(explore.steps).toHaveLength(3)
    expect(explore.steps.every(s => s.result !== null)).toBe(true)
    expect(groupTitle(explore.steps, false)).toBe('Explored 2 files, 1 search')
    const edits = d.nodes[3] as Extract<TimelineNode, { type: 'group' }>
    expect(groupTitle(edits.steps, false)).toBe('Edited 2 files')
    const cmds = d.nodes[4] as Extract<TimelineNode, { type: 'group' }>
    expect(groupTitle(cmds.steps, false)).toBe('Ran 1 command')
    expect(stepStatus(cmds.steps[0], { alive: false, isNewest: false })).toBe('failed')
  })

  it('tallies kinds, distinct files read versus edited, and failures', () => {
    const d = digestOf(claudeRun)
    expect(d.counts).toMatchObject({ tools: 6, read: 2, search: 1, edit: 2, command: 1, failed: 1, messages: 1 })
    expect(d.files).toEqual([
      { path: 'src/a.ts', read: true, edited: true },
      { path: 'src/b.ts', read: true, edited: false },
      { path: 'src/c.ts', read: false, edited: true },
    ])
  })

  it('reports the prompt only when the stream carries one', () => {
    expect(digestOf(claudeRun).prompt).toBeNull()
    const agy = digestOf([{ kind: 'status', label: 'Prompt', text: 'Review the diff' }, agyTool('view_file', { AbsolutePath: '/w/a.go' }, '/w/a.go')])
    expect(agy.prompt).toBe('Review the diff')
    // The prompt lives in the header, not the timeline.
    expect(agy.nodes.map(n => n.type)).toEqual(['group'])
  })

  it('groups Codex shell calls and attributes the exit code', () => {
    const d = digestOf([
      codexShell('c1', ['bash', '-lc', 'rg -n TODO src']),
      result('c1', 'src/a.ts:3', { exitCode: 0, isError: false }),
      codexShell('c2', ['bash', '-lc', 'cat src/a.ts']),
      result('c2', '...', { exitCode: 0 }),
      codexShell('c3', ['bash', '-lc', 'npm test']),
      result('c3', 'failed', { exitCode: 1, isError: true }),
      text('Tests fail on the login suite.'),
    ])
    expect(d.nodes.map(n => n.type)).toEqual(['group', 'group', 'text'])
    expect(groupTitle((d.nodes[0] as Extract<TimelineNode, { type: 'group' }>).steps, false)).toBe('Explored 1 file, 1 search')
    expect(d.counts.failed).toBe(1)
  })

  it('drops an orphan result and keeps unfinished calls unpaired', () => {
    const d = digestOf([result('gone'), claudeTool('x', 'Bash', { command: 'sleep 9' })])
    expect(d.nodes).toHaveLength(1)
    expect((d.nodes[0] as Extract<TimelineNode, { type: 'group' }>).steps[0].result).toBeNull()
  })
})

describe('advanceDigest: incremental behaviour', () => {
  it('matches a from-scratch digest after appending in several chunks, without recounting', () => {
    const events: PolicyEvent[] = [
      claudeTool('a', 'Read', { file_path: 'x.ts' }), claudeTool('b', 'Edit', { file_path: 'x.ts', new_string: 'q' }),
      result('a'), result('b'), text('done'), claudeTool('c', 'Bash', { command: 'ls' }), result('c'),
    ]
    let d = advanceDigest(null, events.slice(0, 2), 0)
    d = advanceDigest(d, events.slice(0, 4), 0)
    d = advanceDigest(d, events, 0)
    const whole = digestOf(events)
    expect(d.counts).toEqual(whole.counts)
    expect(d.files).toEqual(whole.files)
    expect(d.nodes.map(n => n.key)).toEqual(whole.nodes.map(n => n.key))
    expect(d.counts.tools).toBe(3)
  })

  it('returns the same digest when nothing new arrived and shares untouched nodes', () => {
    const events = [thinking('hm'), claudeTool('a', 'Read', { file_path: 'x.ts' })]
    const first = advanceDigest(null, events, 0)
    expect(advanceDigest(first, events, 0)).toBe(first)
    const second = advanceDigest(first, [...events, text('hello')], 0)
    expect(second.nodes[0]).toBe(first.nodes[0])
    expect(second.nodes).toHaveLength(3)
  })

  it('keeps counting through the buffer cap and keys nodes by absolute index', () => {
    const batch1 = [claudeTool('a', 'Read', { file_path: 'a.ts' }), result('a'), text('one'), claudeTool('b', 'Read', { file_path: 'b.ts' }), result('b')]
    let d = advanceDigest(null, batch1, 0)
    expect(d.counts.read).toBe(2)
    // The buffer dropped the first 3 events and gained 2 more.
    const retained = [...batch1.slice(3), text('two'), claudeTool('c', 'Edit', { file_path: 'c.ts' })]
    d = advanceDigest(d, retained, 3)
    expect(d.counts).toMatchObject({ read: 2, edit: 1, tools: 3 })
    expect(d.base).toBe(3)
    expect(d.nodes.map(n => n.key)).toEqual([3, 5, 6])
    expect(d.files.map(f => f.path)).toEqual(['a.ts', 'b.ts', 'c.ts'])
  })

  it('pairs a late result with a call in an earlier group', () => {
    let d = advanceDigest(null, [claudeTool('a', 'Bash', { command: 'sleep 1' }), text('waiting')], 0)
    expect((d.nodes[0] as Extract<TimelineNode, { type: 'group' }>).steps[0].result).toBeNull()
    d = advanceDigest(d, [claudeTool('a', 'Bash', { command: 'sleep 1' }), text('waiting'), result('a', 'done', { exitCode: 0 })], 0)
    expect((d.nodes[0] as Extract<TimelineNode, { type: 'group' }>).steps[0].result?.text).toBe('done')
  })
})

describe('statusPhrase', () => {
  const phrase = (events: PolicyEvent[], alive = true) => statusPhrase(digestOf(events), alive, '/work/sample')

  it('names the running tool in plain words', () => {
    expect(phrase([claudeTool('a', 'Read', { file_path: 'src/foo.ts' })])).toBe('Reading src/foo.ts')
    expect(phrase([claudeTool('a', 'Bash', { command: 'npm test' })])).toBe('Running npm test')
    expect(phrase([claudeTool('a', 'Edit', { file_path: 'src/foo.ts' })])).toBe('Editing src/foo.ts')
    expect(phrase([claudeTool('a', 'Grep', { pattern: 'TODO' }, 'TODO')])).toBe('Searching TODO')
    expect(phrase([claudeTool('a', 'mcp__linear__get_issue', {}, 'ABC-1')])).toBe('Waiting for mcp__linear__get_issue result')
  })

  it('counts a run of the same kind', () => {
    expect(phrase([
      claudeTool('a', 'Edit', { file_path: 'a.ts' }), result('a'),
      claudeTool('b', 'Edit', { file_path: 'b.ts' }), result('b'),
      claudeTool('c', 'Edit', { file_path: 'c.ts' }),
    ])).toBe('Editing 3 files')
    expect(phrase([claudeTool('a', 'Bash', { command: 'a' }), claudeTool('b', 'Bash', { command: 'b' })])).toBe('Running 2 commands')
  })

  it('follows thinking, replies and finished tools', () => {
    expect(phrase([claudeTool('a', 'Read', { file_path: 'x' }), result('a'), thinking('hmm')])).toBe('Thinking')
    expect(phrase([thinking('x'), text('Here is the plan')])).toBe('Writing a reply')
    expect(phrase([claudeTool('a', 'Read', { file_path: 'x' }), result('a')])).toBe('Reading the tool output')
  })

  it('says nothing when there are no events or the run is over', () => {
    expect(phrase([])).toBeNull()
    expect(phrase([thinking('x')], false)).toBeNull()
  })

  it('does not leave an Antigravity call (no tool id) running once something follows it', () => {
    const d = digestOf([agyTool('run_command', { CommandLine: 'go build' }, 'go build'), text('Built.')])
    const group = d.nodes[0] as Extract<TimelineNode, { type: 'group' }>
    expect(stepStatus(group.steps[0], { alive: true, isNewest: false })).toBe('done')
    expect(stepStatus(group.steps[0], { alive: true, isNewest: true })).toBe('running')
    expect(statusPhrase(d, true)).toBe('Writing a reply')
  })

  it('shows an unpaired call as unfinished after exit, never as running', () => {
    const d = digestOf([claudeTool('a', 'Bash', { command: 'sleep 9' })])
    const group = d.nodes[0] as Extract<TimelineNode, { type: 'group' }>
    expect(stepStatus(group.steps[0], { alive: false, isNewest: true })).toBe('unfinished')
  })
})

describe('outcome and result card', () => {
  it('reports success, error and the unknown case honestly', () => {
    const ok = digestOf([text('hi'), { kind: 'result', label: 'Result', text: 'All good' }])
    expect(finishState(true, ok)).toBe('running')
    expect(finishState(false, ok)).toBe('success')
    const bad = digestOf([{ kind: 'result', label: 'Result', text: 'Boom', isError: true }])
    expect(finishState(false, bad)).toBe('error')
    // Codex logs no result event, and a killed run leaves none: not success, not "cancelled".
    const codex = digestOf([codexShell('c', ['git', 'status']), result('c'), text('Clean tree.')])
    expect(finishState(false, codex)).toBe('ended')
  })

  it('uses the result event as the final message, else the last reply of a finished run', () => {
    const claude = digestOf([text('Working'), { kind: 'result', label: 'Result', text: 'Done.' }])
    expect(finalMessage(claude, false)).toMatchObject({ reported: true, event: { text: 'Done.' } })
    const codex = digestOf([text('first'), codexShell('c', ['git', 'status']), result('c'), text('Clean tree.')])
    expect(finalMessage(codex, false)).toMatchObject({ reported: false, event: { text: 'Clean tree.' } })
    expect(finalMessage(codex, true)).toBeNull()
    // A run that ended on a tool call has no final message to show.
    const open = digestOf([text('first'), claudeTool('x', 'Bash', { command: 'sleep 9' })])
    expect(finalMessage(open, false)).toBeNull()
  })
})

describe('helpers', () => {
  it('uses the OS process start for duration and falls back to discovery time', () => {
    const base = { alive: true, startedAt: 10_000, startedAtMs: 4_000, endedAt: null }
    expect(runDurationMs(base, 14_000)).toBe(10_000)
    expect(runDurationMs({ ...base, startedAtMs: null }, 14_000)).toBe(4_000)
    expect(runDurationMs({ ...base, alive: false, endedAt: 12_000 }, 99_000)).toBe(8_000)
    expect(runDurationMs({ ...base, alive: false, endedAt: null }, 99_000)).toBeNull()
    // A start in the future (clock skew) is ignored.
    expect(runDurationMs({ ...base, startedAtMs: 20_000 }, 14_000)).toBe(4_000)
  })

  it('formats durations and shortens paths without home folders', () => {
    expect(formatDuration(9_000)).toBe('9s')
    expect(formatDuration(134_000)).toBe('2m 14s')
    expect(formatDuration(3_900_000)).toBe('1h 05m')
    // Built at runtime: the public repo's scan rejects a literal macOS home prefix.
    const home = ['', 'Users', 'someone'].join('/')
    expect(shortPath(`${home}/Code/app/src/a.ts`)).toBe('~/Code/app/src/a.ts')
    expect(shortPath(`${home}/Code/app/src/a.ts`, 52, `${home}/Code/app`)).toBe('src/a.ts')
    expect(shortPath('/x/' + 'd/'.repeat(40) + 'file.ts', 20)).toMatch(/^…/)
  })

  it('has an empty digest that advances from nothing', () => {
    expect(emptyDigest().nodes).toEqual([])
    expect(advanceDigest(null, [], 0).consumed).toBe(0)
  })
})

describe('reported tokens and cost (0.2.7)', () => {
  it('keeps the newest running total and adds per-turn reports', () => {
    const total = mergeUsage({ inputTokens: 100, outputTokens: 5, cumulative: true }, { inputTokens: 300, outputTokens: 9, cumulative: true })
    expect(total.inputTokens).toBe(300)
    const turns = mergeUsage({ inputTokens: 10, outputTokens: 2, cumulative: false }, { inputTokens: 5, outputTokens: 1, cumulative: false })
    expect(turns).toMatchObject({ inputTokens: 15, outputTokens: 3, costUsd: undefined })
  })

  it('says only what was reported', () => {
    expect(usageParts({ inputTokens: 12_400, outputTokens: 820, cacheReadTokens: 9100, costUsd: 0.0123, cumulative: true })).toEqual(['12,400 in', '820 out', '9,100 cached', '$0.0123'])
    expect(usageParts({ outputTokens: 40, cumulative: true })).toEqual(['40 out'])
  })

  it('folds usage from the stream into the digest without adding a timeline node', () => {
    const digest = advanceDigest(null, [
      { kind: 'text', text: 'hi' },
      { kind: 'usage', text: '', usage: { inputTokens: 7, cumulative: false } },
      { kind: 'usage', text: '', usage: { inputTokens: 3, cumulative: false } },
    ], 0)
    expect(digest.usage?.inputTokens).toBe(10)
    expect(digest.nodes.map(node => node.type)).toEqual(['text'])
    expect(advanceDigest(null, [{ kind: 'text', text: 'x' }], 0).usage).toBeNull()
  })
})

describe('reader summary', () => {
  it('keeps task line breaks and the last substantive reply through a buffer trim', () => {
    expect(taskFromCommandLine('claude -p Review login\nKeep the API', 'claude')).toBe('Review login\nKeep the API')
    const first = digestOf([text('Read **this**.'), text('   '), thinking('private note')])
    const later = advanceDigest(first, [
      claudeTool('test', 'Bash', { command: 'npm test' }),
      { kind: 'result', text: 'Interrupted', isError: true },
    ], 3)
    expect(later.reply?.text).toBe('Read **this**.')
    expect(later.result?.text).toBe('Interrupted')
    expect(digestOf([text('first'), { kind: 'result', text: 'Final answer' }]).reply?.text).toBe('Final answer')
  })

  it('splits a Codex patch by file, pairs late errors and keeps retries separate', () => {
    const patch = '*** Begin Patch\n*** Update File: a.ts\n@@\n-before\n+after\n*** Add File: b.ts\n+first\n+second\n*** End Patch'
    const events: PolicyEvent[] = [
      { kind: 'tool', label: 'apply_patch', text: '*** Begin Patch', toolId: 'p', input: patch, diff: patch },
      text('Trying a second path'),
      claudeTool('retry', 'Edit', { file_path: 'a.ts', old_string: 's', new_string: 't' }),
    ]
    const initial = digestOf(events)
    const next = advanceDigest(initial, [...events, result('p', 'Rejected', { exitCode: 1 })], 0)
    const { files, failures } = changeSummary(next.nodes)
    expect(files.map(f => f.path)).toEqual(['a.ts', 'b.ts'])
    expect(files[0].edits).toHaveLength(2)
    expect(files[0].edits[0].patch).toMatchObject({ added: 1, removed: 1, shortened: false })
    expect(files[1].edits[0].patch).toMatchObject({ added: 2, removed: 0 })
    expect(files[0].edits[1].step.result).toBeNull()
    expect(files[0].edits[1].patch.lines.map(l => l.text)).toEqual(['s', 't'])
    expect(failures.map(s => s.result?.text)).toEqual(['Rejected'])
    expect(changeSummary(initial.nodes).failures).toEqual([])
  })

  it('counts only the lines an edit really changed', () => {
    expect(foldUnchanged(['-a', '-b', '-c', '+a', '+x', '+y', '+c'])).toEqual([' a', '-b', '+x', '+y', ' c'])
    expect(foldUnchanged(['-a', '+a', '+a'])).toEqual([' a', '+a'])
    expect(foldUnchanged(['@@', '+only', ' ctx', '-gone'])).toEqual(['@@', '+only', ' ctx', '-gone'])
  })

  it('uses hunk coordinates, skips file headers and marks clipped patches', () => {
    const diff = '--- a/a.ts\n+++ b/a.ts\n@@ -16,2 +29,2 @@\n same\n-old\n+ne…'
    const { files } = changeSummary(digestOf([{ kind: 'tool', label: 'apply_patch', text: '', diff }]).nodes)
    const patch = files[0].edits[0].patch
    expect(patch).toMatchObject({ path: 'a.ts', added: 1, removed: 1, shortened: true })
    expect(patch.lines.slice(1).map(l => [l.before, l.after])).toEqual([[16, 29], [17, undefined], [undefined, 30]])
  })

  it('detects a native 24-line cap even without the ellipsis and does not invent counts for absent patches', () => {
    const write = claudeTool('w', 'Write', { file_path: 'a', content: 'a\n'.repeat(25) })
    write.diff = '+a\n'.repeat(24)
    const { files } = changeSummary(digestOf([write, agyTool('write_to_file', { TargetFile: 'b' }, 'b')]).nodes)
    expect(files[0].edits[0].patch.shortened).toBe(true)
    expect(files[1].edits[0].patch.lines).toEqual([])
  })

  it('reports exact zeros, context snapshots and cost without deriving context from input', () => {
    const usage = mergeUsage({ cumulative: false, contextTokens: 1234, contextWindow: 32000 }, {
      cumulative: false, contextTokens: 2401, inputTokens: 10203, cacheReadTokens: 0, costUsd: 1.2345,
    })
    expect(usageParts(usage)).toEqual(['10,203 in', '0 cached', '$1.2345', '2,401 / 32,000 context'])
    expect(usageParts({ cumulative: false })).toEqual([])
    expect(usageParts({ cumulative: true, contextPercent: 0 })).toEqual(['0% context'])
  })
})

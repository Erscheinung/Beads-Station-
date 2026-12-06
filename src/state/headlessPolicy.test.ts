import { describe, expect, it } from 'vitest'
import {
  AUTO_CLEAR_MS,
  EVENT_CAP,
  NO_EVENTS_NOTICE_MS,
  STACK_AFTER,
  SWIPE_DISMISS_X,
  SWIPE_DISMISS_Y,
  autoClearDue,
  buildSteps,
  capEvents,
  currentActivity,
  emptyState,
  groupEvents,
  logSource,
  msUntilAutoClear,
  nextRunState,
  processState,
  runOutcome,
  shouldDismissSwipe,
  shouldStack,
  swipeOpacity,
  type PolicyEvent,
} from './headlessPolicy'

const finished = { alive: false, endedAt: 1000, pinned: false, splitPaneId: null }

describe('swipe dismissal', () => {
  it('dismisses past the sideways or downward threshold and snaps back below it', () => {
    expect(shouldDismissSwipe(SWIPE_DISMISS_X, 0)).toBe(true)
    expect(shouldDismissSwipe(-SWIPE_DISMISS_X, 3)).toBe(true)
    expect(shouldDismissSwipe(SWIPE_DISMISS_X - 1, 0)).toBe(false)
    expect(shouldDismissSwipe(0, SWIPE_DISMISS_Y)).toBe(true)
    expect(shouldDismissSwipe(10, SWIPE_DISMISS_Y - 1)).toBe(false)
    // Dragging up never dismisses.
    expect(shouldDismissSwipe(0, -200)).toBe(false)
  })
  it('fades as the drag nears the threshold', () => {
    expect(swipeOpacity(0, 0)).toBe(1)
    expect(swipeOpacity(SWIPE_DISMISS_X, 0)).toBeCloseTo(0.35)
    expect(swipeOpacity(500, 0)).toBeCloseTo(0.35)
  })
})

describe('auto-clear timing', () => {
  const opts = { keepFinished: false }
  it('clears a finished run after the delay and never before', () => {
    expect(msUntilAutoClear(finished, 1000 + 3000, opts)).toBe(AUTO_CLEAR_MS - 3000)
    expect(autoClearDue(finished, 1000 + AUTO_CLEAR_MS - 1, opts)).toBe(false)
    expect(autoClearDue(finished, 1000 + AUTO_CLEAR_MS, opts)).toBe(true)
  })
  it('never clears live, kept, pinned or docked runs', () => {
    expect(msUntilAutoClear({ ...finished, alive: true, endedAt: null }, 99999, opts)).toBeNull()
    expect(msUntilAutoClear(finished, 99999, { keepFinished: true })).toBeNull()
    expect(msUntilAutoClear({ ...finished, pinned: true }, 99999, opts)).toBeNull()
    expect(msUntilAutoClear({ ...finished, splitPaneId: 'p1' }, 99999, opts)).toBeNull()
  })
})

describe('stacking', () => {
  it('stacks only past the threshold', () => {
    expect(shouldStack(STACK_AFTER)).toBe(false)
    expect(shouldStack(STACK_AFTER + 1)).toBe(true)
  })
})

describe('exit-state transitions', () => {
  it('flips alive to false once and keeps the first end time', () => {
    expect(nextRunState({ alive: true, endedAt: null }, true, 50)).toEqual({ alive: true, endedAt: null })
    expect(nextRunState({ alive: true, endedAt: null }, false, 50)).toEqual({ alive: false, endedAt: 50 })
    expect(nextRunState({ alive: false, endedAt: 50 }, true, 90)).toEqual({ alive: false, endedAt: 50 })
  })
  it('reports failed only for an error result; unknown stays done', () => {
    const ev = (isError?: boolean): PolicyEvent => ({ kind: 'result', text: 'x', isError })
    expect(runOutcome({ alive: true, events: [] })).toBe('live')
    expect(runOutcome({ alive: false, events: [] })).toBe('done')
    expect(runOutcome({ alive: false, events: [ev(true)] })).toBe('failed')
    expect(runOutcome({ alive: false, events: [ev(true), ev(false)] })).toBe('done')
  })
  it('classifies process state', () => {
    expect(processState({ alive: false, cpuActiveAt: 1 }, 2)).toBe('exited')
    expect(processState({ alive: true, cpuActiveAt: 1000 }, 2000)).toBe('cpu-active')
    expect(processState({ alive: true, cpuActiveAt: 1000 }, 60_000)).toBe('running')
    expect(processState({ alive: true, cpuActiveAt: null }, 2000)).toBe('running')
  })
})

describe('event buffer', () => {
  it('keeps the newest events and counts what fell off', () => {
    const a = Array.from({ length: EVENT_CAP - 2 }, (_, i) => i)
    const r = capEvents(a, [1000, 1001, 1002, 1003, 1004])
    expect(r.events).toHaveLength(EVENT_CAP)
    expect(r.dropped).toBe(3)
    expect(r.events[r.events.length - 1]).toBe(1004)
    expect(capEvents([1], [])).toEqual({ events: [1], dropped: 0 })
  })
})

describe('log source fallback', () => {
  it('names the file when one is tailed and says plainly when none exists', () => {
    expect(logSource('claude', '/h/.claude/projects/x/abc.jsonl')).toEqual({ kind: 'file', note: 'Tailing x/abc.jsonl' })
    for (const p of ['claude', 'codex', 'gemini'] as const) {
      const s = logSource(p, null)
      expect(s.kind).toBe('none')
      expect(s.note).toMatch(/process activity/)
    }
    expect(logSource('gemini', null).note).toMatch(/Gemini -p writes no log we can read/)
  })
  it('stops saying "waiting" after the notice delay', () => {
    const base = { provider: 'gemini' as const, logPath: null, startedAt: 0, endedAt: null, cpuActiveAt: null }
    const early = emptyState({ ...base, alive: true }, 'Gemini', NO_EVENTS_NOTICE_MS - 1)
    expect(early.noLog).toBe(false)
    const late = emptyState({ ...base, alive: true }, 'Gemini', NO_EVENTS_NOTICE_MS)
    expect(late.noLog).toBe(true)
    expect(late.headline).toMatch(/writes no log we can read/)
    expect(late.headline).not.toMatch(/Waiting|Listening/)
    expect(emptyState({ ...base, alive: false }, 'Gemini', 5).headline).toMatch(/finished without readable output/)
  })
})

describe('grouping, steps and the now line', () => {
  const events: PolicyEvent[] = [
    { kind: 'tool', label: 'Bash', text: 'npm test', toolId: 'a' },
    { kind: 'tool_result', text: 'fail', toolId: 'a', exitCode: 1 },
    { kind: 'tool', label: 'Edit', text: 'src/x.ts', toolId: 'b' },
    { kind: 'tool_result', text: 'orphan', toolId: 'gone' },
  ]
  it('folds results into their tool and drops orphans', () => {
    const items = groupEvents(events)
    expect(items).toHaveLength(2)
    expect(items[0].type === 'tool' && items[0].result?.exitCode).toBe(1)
  })
  it('numbers steps in order, flags failures and running ones', () => {
    const { steps, hidden } = buildSteps(groupEvents(events))
    expect(steps.map(s => [s.n, s.label, s.running, s.failed])).toEqual([[1, 'Bash', false, true], [2, 'Edit', true, false]])
    expect(hidden).toBe(0)
    const many = groupEvents(Array.from({ length: 70 }, (_, i) => ({ kind: 'tool' as const, label: 'T', text: '', toolId: String(i) })))
    expect(buildSteps(many, 60)).toMatchObject({ hidden: 10 })
  })
  it('describes what the agent is doing right now', () => {
    const items = groupEvents(events)
    expect(currentActivity({ alive: true }, items, 14_000, () => 0)).toBe('running Edit src/x.ts · 14s')
    expect(currentActivity({ alive: false }, items, 14_000)).toBeNull()
  })
})

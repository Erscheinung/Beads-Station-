import { describe, expect, it } from 'vitest'
import { GROUP_MS, MIN_GAP_MS, describeWaiting, planReminder, reminderTitle, settleReminders, workspaceLabel, type WaitingPane } from './phoneReminderPlan'

const pane = (paneId: string, extra: Partial<WaitingPane> = {}): WaitingPane => ({ paneId, workspace: 'sample-project', who: 'Codex', what: 'needs you', since: 0, ...extra })
const plan = (extra: Partial<Parameters<typeof planReminder>[0]>) => planReminder({ waiting: [pane('a')], handled: new Set(), away: true, now: 0, delayMs: 60_000, lastSentAt: -Infinity, ...extra })

describe('reminder text', () => {
  it('names the workspace and who is waiting', () => {
    expect(reminderTitle([pane('a')])).toBe('sample-project: Codex needs you')
    expect(reminderTitle([pane('a', { who: 'Gemini', what: 'finished' })])).toBe('sample-project: Gemini finished and is waiting')
    expect(reminderTitle([pane('a', { who: 'command', what: 'failed' })])).toBe('sample-project: a long command failed')
  })

  it('never carries what the terminal said', () => {
    const secret = 'Approval requested: curl -H "Authorization: Bearer abc123" example.com'
    const described = describeWaiting('osc', secret, 'codex', false)!
    expect(described).toEqual({ who: 'Codex', what: 'needs you' })
    expect(reminderTitle([pane('a', described)])).not.toMatch(/curl|abc123|Approval/)
  })

  it('groups several panes and names at most three', () => {
    const panes = ['a', 'b', 'c', 'd', 'e'].map(id => pane(id, { workspace: `w-${id}` }))
    expect(reminderTitle(panes)).toBe('5 panes are waiting: w-a (Codex), w-b (Codex), w-c (Codex) and 2 more')
  })

  it('keeps a workspace name to one short line', () => {
    expect(workspaceLabel('a\nb')).toBe('a b')
    expect(workspaceLabel('x'.repeat(90))).toHaveLength(40)
    expect(workspaceLabel(null)).toBe('Beads Station')
  })
})

describe('who gets a reminder', () => {
  it('covers Codex, Gemini and long commands, and Claude only when asked to', () => {
    expect(describeWaiting('quiet', '', 'gemini', false)).toEqual({ who: 'Gemini', what: 'finished' })
    expect(describeWaiting('command', 'Command failed after 2m (exit 1)', null, false)).toEqual({ who: 'command', what: 'failed' })
    expect(describeWaiting('osc', 'needs your permission', 'claude', false)).toBeNull()
    expect(describeWaiting('osc', 'needs your permission', 'claude', true)).toEqual({ who: 'Claude', what: 'needs you' })
    // An ordinary shell that rang its bell or went quiet.
    expect(describeWaiting('bell', '', null, true)).toBeNull()
  })
})

describe('when a reminder is sent', () => {
  it('only while away, and only after the delay plus the grouping time', () => {
    expect(plan({ away: false, now: 1e9 })).toEqual({ kind: 'idle' })
    expect(plan({ now: 60_000 })).toEqual({ kind: 'wait', ms: GROUP_MS })
    expect(plan({ now: 60_000 + GROUP_MS })).toEqual({ kind: 'send', panes: [pane('a')] })
  })

  it('puts a burst in one reminder and leaves out a pane that has not waited long enough', () => {
    const waiting = [pane('a'), pane('b', { since: 5_000 }), pane('c', { since: 50_000 })]
    const result = plan({ waiting, now: 60_000 + GROUP_MS })
    expect(result.kind === 'send' && result.panes.map(item => item.paneId)).toEqual(['a', 'b'])
  })

  it('never sends a second one for the same pane, and keeps a gap between reminders', () => {
    expect(plan({ handled: new Set(['a']), now: 1e9 })).toEqual({ kind: 'idle' })
    expect(plan({ now: 100_000, lastSentAt: 90_000 })).toEqual({ kind: 'wait', ms: MIN_GAP_MS - 10_000 })
  })

  it('completes a grouped reminder only when every pane in it was seen to', () => {
    const open = [{ id: '1', paneIds: ['a', 'b'] }, { id: '2', paneIds: ['c'] }, { id: 'old', paneIds: [] }]
    const settled = settleReminders(open, new Set(['b']))
    expect(settled.open.map(item => item.id)).toEqual(['1'])
    expect(settled.done.map(item => item.id)).toEqual(['2', 'old'])
  })
})

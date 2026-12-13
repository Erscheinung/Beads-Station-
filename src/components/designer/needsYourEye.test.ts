import { describe, expect, it, beforeEach } from 'vitest'
import { buildAttentionItems } from './needsYourEye'
import { DEFAULT_COLLAPSED_VIEWS, isRightRailCollapsed, setRightRailCollapsed, __resetRightRailForTest } from './DesignerSideCards'
import type { Gate } from '../../lib/gateBridge'
import type { NativeRunState } from './nativeRuns'
import type { PaneNotification } from '../../state/paneNotifications'

describe('buildAttentionItems', () => {
  it('orders open human gates, unapproved runs for active workspace, and waiting panes newest-first', () => {
    const gates: Gate[] = [
      { id: 'gate-1', title: 'Approve schema migration', description: null, status: 'open', await_type: 'human', is_template: false, created_at: '' },
    ]
    const runs: NativeRunState[] = [
      { key: 'ws-a:t-1', runId: 'r-1', workspaceId: 'ws-a', ticketId: 't-1', attemptId: 'a-1', cwd: '/tmp', provider: 'claude', status: 'needs_review', output: [], workers: [] },
      { key: 'ws-a:t-2', runId: 'r-2', workspaceId: 'ws-a', ticketId: 't-2', attemptId: 'a-2', cwd: '/tmp', provider: 'codex', status: 'running', output: [], workers: [] },
      { key: 'ws-b:t-3', runId: 'r-3', workspaceId: 'ws-b', ticketId: 't-3', attemptId: 'a-3', cwd: '/tmp', provider: 'claude', status: 'needs_review', output: [], workers: [] },
    ]
    const paneNotifications = new Map<string, PaneNotification>([
      ['pane-old', { paneId: 'pane-old', source: 'quiet', message: 'Build finished', at: 100 }],
      ['pane-new', { paneId: 'pane-new', source: 'agent', message: 'Claude needs approval', at: 200 }],
    ])

    const items = buildAttentionItems({ gates, runs, activeWorkspaceId: 'ws-a', paneNotifications })
    expect(items.map(i => [i.kind, i.targetId])).toEqual([
      ['gate', 'gate-1'],
      ['review', 't-1'],
      ['pane', 'pane-new'],
      ['pane', 'pane-old'],
    ])
  })

  it('returns empty array when nothing needs attention', () => {
    expect(buildAttentionItems({ gates: [], runs: [], activeWorkspaceId: 'ws-a', paneNotifications: new Map() })).toEqual([])
  })
})

describe('DesignerSideCards per-view right rail', () => {
  beforeEach(() => {
    __resetRightRailForTest()
  })

  it('defaults wide analytical views to collapsed and other views to open', () => {
    expect(DEFAULT_COLLAPSED_VIEWS.has('session')).toBe(true)
    expect(DEFAULT_COLLAPSED_VIEWS.has('history')).toBe(true)
    expect(DEFAULT_COLLAPSED_VIEWS.has('graph')).toBe(true)

    expect(isRightRailCollapsed('session')).toBe(true)
    expect(isRightRailCollapsed('history')).toBe(true)
    expect(isRightRailCollapsed('graph')).toBe(true)
    expect(isRightRailCollapsed('requests')).toBe(false)
    expect(isRightRailCollapsed('agents')).toBe(false)
  })

  it('remembers explicit per-view overrides independently', () => {
    setRightRailCollapsed(false, 'session')
    setRightRailCollapsed(true, 'requests')

    expect(isRightRailCollapsed('session')).toBe(false)
    expect(isRightRailCollapsed('requests')).toBe(true)
    expect(isRightRailCollapsed('history')).toBe(true)
    expect(isRightRailCollapsed('agents')).toBe(false)
  })
})

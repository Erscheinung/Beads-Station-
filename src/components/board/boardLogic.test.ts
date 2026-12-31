import { describe, expect, it } from 'vitest'
import type { Issue } from '../../types/issue'
import {
  buildBoardGraph,
  buildEpicSwimlanes,
  classifyBoardItem,
  criticalPath,
  epicProgress,
  filterIssues,
  formatStaleness,
  groupBoardColumns,
  knownAssignee,
  nextUpIssues,
  sortIssues,
  stalenessDays,
  unblockedIssues,
  unblocks,
} from './boardLogic'

function makeIssue(over: Partial<Issue> & Pick<Issue, 'id'>): Issue {
  return {
    title: `Title ${over.id}`,
    description: null,
    status: 'open',
    priority: 2,
    issue_type: 'task',
    assignee: null,
    created_at: '2026-09-01T00:00:00Z',
    updated_at: '2026-09-01T00:00:00Z',
    closed_at: null,
    dependency_count: 0,
    dependent_count: 0,
    comment_count: 0,
    labels: null,
    parent: null,
    dependencies: [],
    ...over,
  }
}

function blocksEdge(blockedId: string, blockerId: string) {
  return { issue_id: blockedId, depends_on_id: blockerId, type: 'blocks' }
}

describe('boardLogic', () => {
  it('memoizes buildBoardGraph per (all, ready) snapshot pair', () => {
    const all = [makeIssue({ id: 'A' })]
    const ready = [all[0]]
    const g1 = buildBoardGraph(all, ready)
    const g2 = buildBoardGraph(all, ready)
    expect(g1).toBe(g2)
  })

  it('counts transitive open unblocks while ignoring closed tickets and non-blocker links', () => {
    const a = makeIssue({ id: 'A', status: 'open' })
    const b = makeIssue({ id: 'B', status: 'open', dependencies: [blocksEdge('B', 'A')] })
    const c = makeIssue({ id: 'C', status: 'open', dependencies: [blocksEdge('C', 'B')] })
    const d = makeIssue({ id: 'D', status: 'closed', dependencies: [blocksEdge('D', 'A')] })
    const e = makeIssue({
      id: 'E',
      status: 'open',
      dependencies: [
        { issue_id: 'E', depends_on_id: 'A', type: 'relates-to' },
        { issue_id: 'E', depends_on_id: 'A', type: 'parent-child' },
      ],
    })
    const all = [a, b, c, d, e]
    const graph = buildBoardGraph(all, [a])

    expect(unblocks(a, graph)).toBe(2)
    expect(unblockedIssues(a, graph).map(i => i.id)).toEqual(['B', 'C'])
    expect(unblocks(b, graph)).toBe(1)
    expect(unblocks(c, graph)).toBe(0)
    // relates-to and parent-child are never blockers
    expect(graph.openBlockersById.get('E')).toEqual([])
  })

  it('handles dependency cycles safely in unblocks() and criticalPath()', () => {
    const a = makeIssue({ id: 'A', priority: 1, dependencies: [blocksEdge('A', 'C')] })
    const b = makeIssue({ id: 'B', priority: 2, dependencies: [blocksEdge('B', 'A')] })
    const c = makeIssue({ id: 'C', priority: 3, dependencies: [blocksEdge('C', 'B')] })
    const d = makeIssue({ id: 'D', priority: 2, dependencies: [blocksEdge('D', 'C')] })
    const all = [a, b, c, d]
    const graph = buildBoardGraph(all)

    expect(unblocks(a, graph)).toBe(3) // B, C, D
    const cp = criticalPath(graph)
    expect(cp.length).toBeGreaterThanOrEqual(2)
    // Never repeats a node in the path
    expect(new Set(cp.map(i => i.id)).size).toBe(cp.length)
  })

  it('computes criticalPath as the longest chain of open blockers', () => {
    // Chain 1: A -> B -> C -> D (length 4)
    // Chain 2: X -> Y (length 2)
    // Closed node Z blocks A, should not extend the open chain.
    const z = makeIssue({ id: 'Z', status: 'closed' })
    const a = makeIssue({ id: 'A', dependencies: [blocksEdge('A', 'Z')] })
    const b = makeIssue({ id: 'B', dependencies: [blocksEdge('B', 'A')] })
    const c = makeIssue({ id: 'C', dependencies: [blocksEdge('C', 'B')] })
    const d = makeIssue({ id: 'D', dependencies: [blocksEdge('D', 'C')] })
    const x = makeIssue({ id: 'X' })
    const y = makeIssue({ id: 'Y', dependencies: [blocksEdge('Y', 'X')] })

    expect(criticalPath([z, a, b, c, d, x, y]).map(i => i.id)).toEqual(['A', 'B', 'C', 'D'])
    expect(criticalPath([x])).toEqual([])
  })

  it('computes epic progress over direct and nested descendants', () => {
    const epic = makeIssue({ id: 'E-1', issue_type: 'epic', title: 'Auth' })
    const t1 = makeIssue({ id: 'T-1', status: 'closed', parent: 'E-1' })
    const t2 = makeIssue({
      id: 'T-2',
      status: 'open',
      dependencies: [{ issue_id: 'T-2', depends_on_id: 'E-1', type: 'parent-child' }],
    })
    const sub = makeIssue({ id: 'T-2.1', status: 'closed', parent: 'T-2' })
    const standalone = makeIssue({ id: 'S-1', status: 'open' })

    const graph = buildBoardGraph([epic, t1, t2, sub, standalone])
    expect(epicProgress('E-1', graph)).toEqual({ done: 2, total: 3, percent: 67 })
    expect(epicProgress('missing', graph)).toEqual({ done: 0, total: 0, percent: 0 })
  })

  it('separates truly blocked tickets from open tickets that are simply not ready', () => {
    const blocker = makeIssue({ id: 'B-1', status: 'open' })
    const blocked = makeIssue({ id: 'B-2', status: 'open', dependencies: [blocksEdge('B-2', 'B-1')] })
    const notReady = makeIssue({ id: 'N-1', status: 'open' })
    const explicitBlocked = makeIssue({ id: 'X-1', status: 'blocked' })

    const graph = buildBoardGraph([blocker, blocked, notReady, explicitBlocked], [blocker])
    expect(classifyBoardItem(blocker, graph)).toBe('ready')
    expect(classifyBoardItem(blocked, graph)).toBe('blocked')
    expect(classifyBoardItem(notReady, graph)).toBe('not_ready')
    expect(classifyBoardItem(explicitBlocked, graph)).toBe('blocked')
  })

  it('computes staleness only for in-progress issues', () => {
    const now = Date.parse('2026-09-05T12:00:00Z')
    const stale = makeIssue({ id: 'I-1', status: 'in_progress', updated_at: '2026-09-02T00:00:00Z' })
    const fresh = makeIssue({ id: 'I-2', status: 'in_progress', updated_at: '2026-09-05T00:00:00Z' })
    const open = makeIssue({ id: 'I-3', status: 'open', updated_at: '2026-08-01T00:00:00Z' })

    expect(stalenessDays(stale, now)).toBe(3)
    expect(formatStaleness(stalenessDays(stale, now))).toBe('3 days without an update')
    expect(stalenessDays(fresh, now)).toBe(0)
    expect(formatStaleness(stalenessDays(fresh, now))).toBeNull()
    expect(stalenessDays(open, now)).toBeNull()
  })

  it('ranks Next up by transitive unblocks desc, then priority asc, capped at 3', () => {
    const r1 = makeIssue({ id: 'R-1', priority: 3 }) // unblocks 2
    const r2 = makeIssue({ id: 'R-2', priority: 0 }) // unblocks 0
    const r3 = makeIssue({ id: 'R-3', priority: 1 }) // unblocks 1
    const r4 = makeIssue({ id: 'R-4', priority: 2 }) // unblocks 0
    const dep1 = makeIssue({ id: 'D-1', dependencies: [blocksEdge('D-1', 'R-1')] })
    const dep2 = makeIssue({ id: 'D-2', dependencies: [blocksEdge('D-2', 'D-1')] })
    const dep3 = makeIssue({ id: 'D-3', dependencies: [blocksEdge('D-3', 'R-3')] })
    const all = [r1, r2, r3, r4, dep1, dep2, dep3]
    const ready = [r1, r2, r3, r4]
    const graph = buildBoardGraph(all, ready)

    const top = nextUpIssues(all, graph, 3)
    expect(top.map(t => t.issue.id)).toEqual(['R-1', 'R-3', 'R-2'])
    expect(top[0].reason).toBe('Unblocks 2 tickets')
    expect(top[1].reason).toBe('Unblocks 1 ticket')
    expect(top[2].reason).toBe('Ready · P0')
    expect(nextUpIssues([dep1], buildBoardGraph([dep1], []))).toEqual([])
  })

  it('filters, sorts, and builds epic swimlanes and priority/assignee columns', () => {
    const epic = makeIssue({ id: 'E-1', issue_type: 'epic', title: 'Payments', priority: 1 })
    const c1 = makeIssue({ id: 'C-1', title: 'Stripe hook', parent: 'E-1', assignee: 'alice', priority: 2, updated_at: '2026-09-02T00:00:00Z' })
    const c2 = makeIssue({ id: 'C-2', title: 'Retry job', parent: 'E-1', status: 'closed', priority: 1, updated_at: '2026-09-04T00:00:00Z', closed_at: '2026-09-04T00:00:00Z' })
    const solo = makeIssue({ id: 'S-1', title: 'Fix typo', assignee: null, priority: 3, updated_at: '2026-09-05T00:00:00Z' })
    const all = [epic, c1, c2, solo]
    const graph = buildBoardGraph(all, [c1, solo])

    // Filter matches epic title too
    expect(filterIssues(all, 'payments', graph).map(i => i.id)).toEqual(['E-1', 'C-1', 'C-2'])

    // Sort by recently updated
    expect(sortIssues([c1, c2, solo], 'updated', graph).map(i => i.id)).toEqual(['S-1', 'C-2', 'C-1'])

    // Epic swimlanes do not duplicate epic as a card
    const lanes = buildEpicSwimlanes(all, graph, false)
    expect(lanes.map(l => l.title)).toEqual(['Payments', 'Without an epic'])
    expect(lanes[0].done).toBe(1)
    expect(lanes[0].total).toBe(2)
    expect(lanes[0].columns.ready.map(i => i.id)).toEqual(['C-1'])
    expect(lanes[0].columns.done.map(i => i.id)).toEqual(['C-2'])

    // Assignee grouping places Unassigned last
    const byAssignee = groupBoardColumns([c1, solo], graph, 'assignee', false)
    expect(byAssignee.map(c => c.title)).toEqual(['@alice', 'Unassigned'])

    // Known assignee inference
    expect(knownAssignee([c1, solo])).toBe('alice')
    expect(knownAssignee([solo])).toBeNull()
  })
})

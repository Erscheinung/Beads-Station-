import { describe, expect, it } from 'vitest'
import type { Issue } from '../types/issue'
import { buildTree, firstIssueId, flattenVisible, idToPath } from './tree'

function issue(over: Partial<Issue> & Pick<Issue, 'id'>): Issue {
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

describe('state/tree', () => {
  it('groups epics at the top with progress without duplicating epics or showing (unlabeled)', () => {
    const epic = issue({ id: 'E-1', issue_type: 'epic', title: 'Checkout', priority: 1 })
    const child1 = issue({ id: 'T-1', parent: 'E-1', status: 'closed', priority: 1 })
    const child2 = issue({ id: 'T-2', parent: 'E-1', status: 'open', priority: 2 })
    const solo = issue({ id: 'S-1', status: 'open', priority: 3 })

    const roots = buildTree([epic, child1, child2, solo], { ready: [child2, solo] })
    expect(roots.map(r => r.label)).toEqual(['Checkout', 'Without an epic'])
    expect(roots[0].doneCount).toBe(1)
    expect(roots[0].totalCount).toBe(2)

    // Epic itself must not appear as a child row anywhere
    const expanded = new Set(roots.map(r => r.id))
    const flat = flattenVisible(roots, expanded)
    expect(flat.some(r => r.node.kind === 'issue' && r.node.id === 'E-1')).toBe(false)
    expect(flat.some(r => r.node.label.toLowerCase().includes('unlabeled'))).toBe(false)
    expect(firstIssueId(roots)).toBe('T-1')
    expect(idToPath(roots, 'T-2')).toEqual(['epic:E-1', 'T-2'])
  })

  it('filters by status chip, assignee, query, and sorts by priority / updated / unblocks', () => {
    const a = issue({ id: 'A', priority: 3, updated_at: '2026-09-01T00:00:00Z', assignee: 'sam' })
    const b = issue({
      id: 'B',
      priority: 1,
      updated_at: '2026-09-05T00:00:00Z',
      dependencies: [{ issue_id: 'B', depends_on_id: 'A', type: 'blocks' }],
    })
    const c = issue({ id: 'C', status: 'in_progress', priority: 2, updated_at: '2026-09-03T00:00:00Z' })
    const all = [a, b, c]

    const byUnblocks = buildTree(all, { ready: [a], sort: 'unblocks' })
    expect(byUnblocks[0].children.map(n => n.id)).toEqual(['A', 'B', 'C'])

    const byUpdated = buildTree(all, { ready: [a], sort: 'updated' })
    expect(byUpdated[0].children.map(n => n.id)).toEqual(['B', 'C', 'A'])

    const blockedOnly = buildTree(all, { ready: [a], filter: 'blocked' })
    expect(blockedOnly[0].children.map(n => n.id)).toEqual(['B'])

    const mineOnly = buildTree(all, { ready: [a], filter: 'mine', mineAssignee: 'sam' })
    expect(mineOnly[0].children.map(n => n.id)).toEqual(['A'])
  })
})

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import type { Issue } from '../types/issue'

const issue = (over: Partial<Issue> & Pick<Issue, 'id'>): Issue => ({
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
})

const epic = issue({ id: 'E-1', issue_type: 'epic', title: 'Platform', status: 'in_progress' })
const blocker = issue({ id: 'B-1', title: 'Schema migration', parent: 'E-1', status: 'open' })
const current = issue({
  id: 'C-1',
  title: 'API endpoint',
  parent: 'E-1',
  status: 'open',
  dependencies: [{ issue_id: 'C-1', depends_on_id: 'B-1', type: 'blocks' }],
})
const dependent = issue({
  id: 'D-1',
  title: 'UI integration',
  parent: 'E-1',
  status: 'open',
  dependencies: [{ issue_id: 'D-1', depends_on_id: 'C-1', type: 'blocks' }],
})

const ALL = [epic, blocker, current, dependent]

const invokeMock = vi.fn(async (cmd: string, args?: Record<string, unknown>) => {
  if (cmd === 'bd_snapshot') return { ready: [blocker], all: ALL, no_db: false }
  if (cmd === 'bd_show') return ALL.find(i => i.id === args?.id) ?? current
  return undefined
})

vi.mock('../lib/invokeErrorBoundary', () => ({
  safeInvoke: async <T,>(cmd: string, args?: Record<string, unknown>): Promise<T> =>
    (await invokeMock(cmd, args)) as unknown as T,
}))

vi.mock('../lib/BdLiveProvider', () => ({
  BdLiveProvider: ({ children }: { children: ReactNode }) => children,
  useBdLiveContext: () => {},
}))

import { IssueDetail } from './IssueDetail'
import { __resetBdCacheForTest } from '../lib/bdCache'

describe('IssueDetail graph walking', () => {
  beforeEach(() => {
    invokeMock.mockClear()
    __resetBdCacheForTest()
  })

  it('shows clickable parent, blockers, and dependents with status and Back navigation after jumping', async () => {
    render(<IssueDetail repoPath="/repo" />)

    act(() => {
      window.dispatchEvent(new CustomEvent('issue:open', { detail: { id: 'C-1', repoPath: '/repo' } }))
    })

    expect(await screen.findByText('API endpoint')).toBeInTheDocument()
    const parentBtn = screen.getByRole('button', { name: /Open parent E-1: Platform/ })
    const blockerBtn = screen.getByRole('button', { name: /Open blocker B-1: Schema migration/ })
    const depBtn = screen.getByRole('button', { name: /Open dependent D-1: UI integration/ })

    expect(parentBtn).toHaveTextContent('In progress')
    expect(blockerBtn).toHaveTextContent('Ready')
    expect(depBtn).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Back/ })).toBeNull()

    // Jump to blocker
    fireEvent.click(blockerBtn)
    expect(await screen.findByText('Schema migration')).toBeInTheDocument()

    // Back button returns to C-1
    const backBtn = screen.getByRole('button', { name: 'Back to C-1' })
    fireEvent.click(backBtn)
    expect(await screen.findByText('API endpoint')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Back/ })).toBeNull()
  })
})

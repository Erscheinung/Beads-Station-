import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import type { Issue } from '../types/issue'

const base = (over: Partial<Issue> & Pick<Issue, 'id'>): Issue => ({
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

let snapData: { ready: Issue[]; all: Issue[]; no_db: boolean } = { ready: [], all: [], no_db: false }
const invokeMock = vi.fn(async (cmd: string) => {
  if (cmd === 'bd_snapshot') return snapData
  return undefined
})

vi.mock('../lib/invokeErrorBoundary', () => ({
  safeInvoke: async <T,>(cmd: string): Promise<T> => (await invokeMock(cmd)) as unknown as T,
}))

vi.mock('../lib/BdLiveProvider', () => ({
  BdLiveProvider: ({ children }: { children: ReactNode }) => children,
  useBdLiveContext: () => {},
}))

// jsdom has zero layout height; mock virtualizer to render all rows linearly.
vi.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: ({ count, estimateSize }: { count: number; estimateSize: () => number }) => ({
    getTotalSize: () => count * estimateSize(),
    getVirtualItems: () =>
      Array.from({ length: count }, (_, index) => ({
        index,
        key: index,
        start: index * estimateSize(),
        size: estimateSize(),
      })),
    scrollToIndex: () => {},
  }),
}))

import { IssueList } from './IssueList'
import { __resetBdCacheForTest } from '../lib/bdCache'
import { BOARD_PREFERENCES_KEY, resetBoardPreferences } from '../state/boardPreferences'

describe('IssueList Explorer', () => {
  beforeEach(() => {
    invokeMock.mockClear()
    __resetBdCacheForTest()
    localStorage.removeItem(BOARD_PREFERENCES_KEY)
    resetBoardPreferences()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('shows epics with progress, Without an epic, in-progress mark, blocked tooltip, and remembers filter/sort', async () => {
    const epic = base({ id: 'E-1', issue_type: 'epic', title: 'Search Overhaul' })
    const wip = base({ id: 'T-1', parent: 'E-1', title: 'Index builder', status: 'in_progress', assignee: 'alex', description: 'Build inverted index' })
    const blocked = base({
      id: 'T-2',
      parent: 'E-1',
      title: 'Query parser',
      status: 'open',
      dependencies: [{ issue_id: 'T-2', depends_on_id: 'T-1', type: 'blocks' }],
    })
    const solo = base({ id: 'S-1', title: 'Standalone fix', status: 'open', priority: 1 })
    snapData = { ready: [solo], all: [epic, wip, blocked, solo], no_db: false }

    render(<IssueList repoPath="/repo" />)

    expect(await screen.findByText('Search Overhaul')).toBeInTheDocument()
    expect(screen.getByText('Without an epic')).toBeInTheDocument()
    expect(screen.queryByText(/unlabeled/i)).toBeNull()
    expect(screen.getByText('in progress')).toBeInTheDocument()

    // Blocked row tooltip lists its blocker
    const blockedRow = screen.getByText('Query parser').closest('[role="treeitem"]') as HTMLElement
    expect(blockedRow.getAttribute('title')).toContain('Blocked by: Index builder')

    // Mine chip appears because an assignee is known
    expect(screen.getByRole('button', { name: 'Mine' })).toBeInTheDocument()

    // Filter to Blocked
    fireEvent.click(screen.getByRole('button', { name: 'Blocked' }))
    expect(screen.getByText('Query parser')).toBeInTheDocument()
    expect(screen.queryByText('Standalone fix')).toBeNull()

    // Sort persists
    fireEvent.change(screen.getByLabelText('Sort explorer tickets'), { target: { value: 'unblocks' } })
    expect(JSON.parse(localStorage.getItem(BOARD_PREFERENCES_KEY)!).explorerSort).toBe('unblocks')
  })

  it('shows hover peek popover after 250ms using only the snapshot (no extra IPC)', async () => {
    const t1 = base({ id: 'P-1', title: 'Peek target', description: 'First line of description' })
    const t2 = base({
      id: 'P-2',
      title: 'Dependent ticket',
      dependencies: [{ issue_id: 'P-2', depends_on_id: 'P-1', type: 'blocks' }],
    })
    snapData = { ready: [t1], all: [t1, t2], no_db: false }

    render(<IssueList repoPath="/repo" />)
    const row = (await screen.findByText('Peek target')).closest('[role="treeitem"]') as HTMLElement
    const callsBeforeHover = invokeMock.mock.calls.length

    vi.useFakeTimers()
    fireEvent.mouseEnter(row)
    act(() => {
      vi.advanceTimersByTime(260)
    })

    const dialog = screen.getByRole('dialog', { name: 'Preview P-1' })
    expect(dialog).toBeInTheDocument()
    expect(dialog).toHaveTextContent('First line of description')
    expect(dialog).toHaveTextContent('Dependent ticket')
    expect(invokeMock.mock.calls.length).toBe(callsBeforeHover)
  })
})

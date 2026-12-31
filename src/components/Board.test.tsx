import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, act, fireEvent, within } from '@testing-library/react'
import type { DragEndEvent } from '@dnd-kit/core'
import type { ReactNode } from 'react'
import type { Issue } from '../types/issue'

// ---------------------------------------------------------------------------
// Board tests: R3 drag generation-counter guard + elevated Board capabilities.
// ---------------------------------------------------------------------------

const base = (over: Partial<Issue> & Pick<Issue, 'id'>): Issue => ({
  title: `Title ${over.id}`,
  description: null,
  status: 'open',
  priority: 3,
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

let customSnapshot: { ready: Issue[]; all: Issue[]; no_db: boolean } | null = null
let refetchedWorld = false
let rejectMutation = false

function readyFixture(): Issue[] {
  return [base({ id: 'ISSUE-1', title: 'DRAG ME' })]
}

function listFixture(): Issue[] {
  if (refetchedWorld) {
    return [
      base({ id: 'ISSUE-1', title: 'DRAG ME' }),
      base({ id: 'ISSUE-NEW', title: 'FROM REFETCH' }),
    ]
  }
  return [base({ id: 'ISSUE-1', title: 'DRAG ME' })]
}

// Hoisted: the Board now reaches the terminals, which call invoke while they load.
const invokeMock = vi.hoisted(() => vi.fn()) as ReturnType<typeof vi.fn>
const answer = async (cmd: string, _args?: Record<string, unknown>) => {
  switch (cmd) {
    case 'bd_ready':
      return customSnapshot ? customSnapshot.ready : readyFixture()
    case 'bd_list':
      return customSnapshot ? customSnapshot.all : listFixture()
    case 'bd_snapshot':
      return customSnapshot ?? { ready: readyFixture(), all: listFixture(), no_db: false }
    case 'watcher_start':
      return undefined
    case 'bd_create':
      return 'ISSUE-CREATED'
    case 'bd_claim':
    case 'bd_set_status':
    case 'bd_close':
      if (rejectMutation) {
        await new Promise(r => setTimeout(r, 20))
        throw new Error('bd mutate failed')
      }
      return undefined
    default:
      return undefined
  }
}
invokeMock.mockImplementation(answer)

vi.mock('@tauri-apps/api/core', () => ({
  invoke: (...args: unknown[]) => invokeMock(...(args as [string, Record<string, unknown>])),
}))

vi.mock('../lib/invokeErrorBoundary', async () => {
  return {
    safeInvoke: async <T,>(
      cmd: string,
      args?: Record<string, unknown>,
      opts?: { rethrow?: boolean },
    ): Promise<T | undefined> => {
      try {
        return (await invokeMock(cmd, args)) as unknown as T
      } catch (err) {
        if (opts?.rethrow) throw err
        return undefined
      }
    },
    pushInvokeToast: () => 0,
  }
})

let capturedOnChange: (() => void) | null = null

vi.mock('../lib/BdLiveProvider', () => ({
  BdLiveProvider: ({ children }: { children: ReactNode }) => children,
  useBdLiveContext: (_repoPath: string, onChange: () => void) => {
    capturedOnChange = onChange
  },
}))

let capturedOnDragEnd: ((e: DragEndEvent) => void | Promise<void>) | null = null

vi.mock('@dnd-kit/core', async importOriginal => {
  const actual = await importOriginal<typeof import('@dnd-kit/core')>()
  return {
    ...actual,
    DndContext: (props: {
      onDragEnd?: (e: DragEndEvent) => void | Promise<void>
      children?: ReactNode
    }) => {
      capturedOnDragEnd = props.onDragEnd ?? null
      return props.children
    },
    useDraggable: () => ({
      attributes: {},
      listeners: {},
      setNodeRef: () => {},
      isDragging: false,
    }),
    DragOverlay: ({ children }: { children?: ReactNode }) => children ?? null,
  }
})

import { Board } from './Board'
import { __resetBdCacheForTest } from '../lib/bdCache'
import { BOARD_PREFERENCES_KEY, resetBoardPreferences } from '../state/boardPreferences'

const dragEnd = (activeId: string, overId: string): DragEndEvent =>
  ({
    active: { id: activeId },
    over: { id: overId },
  }) as unknown as DragEndEvent

describe('Board', () => {
  beforeEach(() => {
    customSnapshot = null
    refetchedWorld = false
    rejectMutation = false
    capturedOnChange = null
    capturedOnDragEnd = null
    invokeMock.mockClear()
    __resetBdCacheForTest()
    localStorage.removeItem(BOARD_PREFERENCES_KEY)
    resetBoardPreferences()
  })

  it('preserves refetched data over the pre-drag snapshot on rejected mutation', async () => {
    render(<Board repoPath="/x" projectId="p" />)

    await screen.findAllByText('DRAG ME')
    expect(capturedOnDragEnd).toBeTypeOf('function')
    expect(capturedOnChange).toBeTypeOf('function')

    rejectMutation = true

    const dragDone = Promise.resolve(
      capturedOnDragEnd!(dragEnd('ISSUE-1', 'in_progress')),
    )

    refetchedWorld = true
    await act(async () => {
      capturedOnChange!()
      await Promise.resolve()
      await Promise.resolve()
    })

    await screen.findByText('FROM REFETCH')

    await act(async () => {
      await dragDone
      await new Promise(r => setTimeout(r, 40))
    })

    expect(screen.getByText('FROM REFETCH')).toBeInTheDocument()
  })

  it('shows Next up, separates Blocked ("Waiting for") from "Not ready", and supports epic swimlanes', async () => {
    const epic = base({ id: 'E-1', issue_type: 'epic', title: 'Core Engine', priority: 1 })
    const readyA = base({ id: 'T-1', title: 'Unblocker task', parent: 'E-1', priority: 2 })
    const blockedB = base({
      id: 'T-2',
      title: 'Waiting task',
      parent: 'E-1',
      status: 'open',
      dependencies: [{ issue_id: 'T-2', depends_on_id: 'T-1', type: 'blocks' }],
    })
    const notReadyC = base({ id: 'T-3', title: 'Backlog task', status: 'open', priority: 4 })
    const doneD = base({ id: 'T-4', title: 'Shipped task', parent: 'E-1', status: 'closed', closed_at: '2026-09-02T00:00:00Z' })

    customSnapshot = {
      ready: [readyA],
      all: [epic, readyA, blockedB, notReadyC, doneD],
      no_db: false,
    }

    render(<Board repoPath="/x" projectId="p" />)

    // Next up strip explains why T-1 is next
    const nextUp = await screen.findByRole('region', { name: 'Next up' })
    expect(within(nextUp).getByText('Unblocker task')).toBeInTheDocument()
    expect(within(nextUp).getByText('Unblocks 1 ticket')).toBeInTheDocument()

    // Blocked card shows clickable "Waiting for <title>", while T-3 says "Not ready"
    const blockedCard = document.querySelector('[data-card-id="T-2"]') as HTMLElement
    expect(within(blockedCard).getByText('Waiting for')).toBeInTheDocument()
    expect(within(blockedCard).getByRole('button', { name: /Jump to blocker Unblocker task/ })).toBeInTheDocument()

    const notReadyCard = document.querySelector('[data-card-id="T-3"]') as HTMLElement
    expect(within(notReadyCard).getByText('Not ready')).toBeInTheDocument()
    expect(within(notReadyCard).queryByText(/blocked/i)).toBeNull()

    // Switch to Epic swimlanes
    fireEvent.click(screen.getByRole('button', { name: 'Epic' }))
    const swimlanes = screen.getByLabelText('Epic swimlanes')
    expect(within(swimlanes).getByText('Core Engine')).toBeInTheDocument()
    expect(within(swimlanes).getByText('1/3')).toBeInTheDocument()
    expect(within(swimlanes).getByText('Without an epic')).toBeInTheDocument()
  })

  it('supports keyboard shortcuts (/, g, x inline close confirm, Escape, inline + create)', async () => {
    const t1 = base({ id: 'K-1', title: 'First ready' })
    customSnapshot = { ready: [t1], all: [t1], no_db: false }

    render(<Board repoPath="/x" projectId="p" />)
    await screen.findAllByText('First ready')

    const board = screen.getByLabelText('Board for p')
    const card = document.querySelector('[data-card-id="K-1"]') as HTMLElement
    card.focus()

    // `/` focuses filter input and Escape clears it
    fireEvent.keyDown(board, { key: '/' })
    const search = screen.getByLabelText('Filter board tickets') as HTMLInputElement
    expect(document.activeElement).toBe(search)
    fireEvent.change(search, { target: { value: 'nomatch' } })
    expect(search.value).toBe('nomatch')
    fireEvent.keyDown(search, { key: 'Escape' })
    expect(search.value).toBe('')

    // `x` asks once inline, Escape cancels, then `x` + Enter closes
    card.focus()
    fireEvent.keyDown(board, { key: 'x' })
    expect(screen.getByText('Close K-1? Enter / Esc')).toBeInTheDocument()
    fireEvent.keyDown(board, { key: 'Escape' })
    expect(screen.queryByText('Close K-1? Enter / Esc')).toBeNull()

    fireEvent.keyDown(board, { key: 'x' })
    await act(async () => {
      fireEvent.keyDown(board, { key: 'Enter' })
    })
    expect(invokeMock).toHaveBeenCalledWith('bd_close', expect.objectContaining({ id: 'K-1' }))

    // Inline add in Ready calls bd_create
    fireEvent.click(screen.getByRole('button', { name: 'Add ticket to Ready' }))
    const addInput = screen.getByLabelText('New ticket title')
    fireEvent.change(addInput, { target: { value: 'Inline task' } })
    await act(async () => {
      fireEvent.keyDown(addInput, { key: 'Enter' })
    })
    expect(invokeMock).toHaveBeenCalledWith('bd_create', expect.objectContaining({ title: 'Inline task' }))

    // `g` cycles grouping
    fireEvent.keyDown(board, { key: 'g' })
    expect(screen.getByRole('button', { name: 'Epic' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('caps Done at 20 newest closed by default with "Show all N" and supports Hide done', async () => {
    const closed = Array.from({ length: 24 }, (_, idx) =>
      base({
        id: `D-${String(idx + 1).padStart(2, '0')}`,
        title: `Closed item ${idx + 1}`,
        status: 'closed',
        closed_at: `2026-09-${String((idx % 28) + 1).padStart(2, '0')}T00:00:00Z`,
      }),
    )
    customSnapshot = { ready: [], all: closed, no_db: false }

    render(<Board repoPath="/x" projectId="p" />)
    const showAllBtn = await screen.findByRole('button', { name: 'Show all 24' })
    const doneCol = document.querySelector('[data-column-id="done"]') as HTMLElement
    expect(doneCol.querySelectorAll('.bs-card').length).toBe(20)

    fireEvent.click(showAllBtn)
    expect(doneCol.querySelectorAll('.bs-card').length).toBe(24)

    fireEvent.click(screen.getByRole('button', { name: 'Hide done' }))
    expect(document.querySelector('[data-column-id="done"]')).toBeNull()
  })
})

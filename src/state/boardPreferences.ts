import { useSyncExternalStore } from 'react'
import type { LauncherId } from './sessionPreferences'
import { persistDurableUserConfigKey } from '../lib/durableUserConfig'

export type BoardGroupBy = 'status' | 'epic' | 'priority' | 'assignee'
export type BoardDensity = 'comfortable' | 'compact'
export type ExplorerFilter = 'all' | 'ready' | 'in_progress' | 'blocked' | 'mine'
export type ExplorerSort = 'priority' | 'updated' | 'unblocks'

export interface BoardPreferences {
  groupBy: BoardGroupBy
  density: BoardDensity
  hideDone: boolean
  /** The agent the Board's "Give to" buttons start. */
  agent: LauncherId
  explorerFilter: ExplorerFilter
  explorerSort: ExplorerSort
}

export const BOARD_PREFERENCES_KEY = 'beads-station.board-preferences.v1'

export const DEFAULT_BOARD_PREFERENCES: Readonly<BoardPreferences> = {
  groupBy: 'status',
  density: 'comfortable',
  hideDone: false,
  agent: 'claude',
  explorerFilter: 'all',
  explorerSort: 'priority',
}

const VALID_GROUP_BY: ReadonlySet<string> = new Set(['status', 'epic', 'priority', 'assignee'])
const VALID_DENSITY: ReadonlySet<string> = new Set(['comfortable', 'compact'])
const VALID_EXPLORER_FILTER: ReadonlySet<string> = new Set(['all', 'ready', 'in_progress', 'blocked', 'mine'])
const VALID_EXPLORER_SORT: ReadonlySet<string> = new Set(['priority', 'updated', 'unblocks'])

function parsePreferences(raw: string | null): BoardPreferences {
  if (!raw) return { ...DEFAULT_BOARD_PREFERENCES }
  try {
    const parsed = JSON.parse(raw) as Partial<BoardPreferences>
    return {
      groupBy: typeof parsed.groupBy === 'string' && VALID_GROUP_BY.has(parsed.groupBy)
        ? parsed.groupBy
        : DEFAULT_BOARD_PREFERENCES.groupBy,
      density: typeof parsed.density === 'string' && VALID_DENSITY.has(parsed.density)
        ? parsed.density
        : DEFAULT_BOARD_PREFERENCES.density,
      hideDone: parsed.hideDone === true,
      agent: parsed.agent === 'codex' || parsed.agent === 'gemini' ? parsed.agent : 'claude',
      explorerFilter: typeof parsed.explorerFilter === 'string' && VALID_EXPLORER_FILTER.has(parsed.explorerFilter)
        ? parsed.explorerFilter
        : DEFAULT_BOARD_PREFERENCES.explorerFilter,
      explorerSort: typeof parsed.explorerSort === 'string' && VALID_EXPLORER_SORT.has(parsed.explorerSort)
        ? parsed.explorerSort
        : DEFAULT_BOARD_PREFERENCES.explorerSort,
    }
  } catch {
    return { ...DEFAULT_BOARD_PREFERENCES }
  }
}

function load(): BoardPreferences {
  try {
    return parsePreferences(localStorage.getItem(BOARD_PREFERENCES_KEY))
  } catch {
    return { ...DEFAULT_BOARD_PREFERENCES }
  }
}

let state: BoardPreferences = load()
const listeners = new Set<() => void>()

function emit(): void {
  try {
    localStorage.setItem(BOARD_PREFERENCES_KEY, JSON.stringify(state))
  } catch {
    /* non-browser or private mode */
  }
  persistDurableUserConfigKey(BOARD_PREFERENCES_KEY)
  listeners.forEach(listener => listener())
}

export function getBoardPreferences(): BoardPreferences {
  return state
}

export function useBoardPreferences(): BoardPreferences {
  return useSyncExternalStore(
    listener => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    () => state,
    () => state,
  )
}

export function setBoardPreferences(patch: Partial<BoardPreferences>): void {
  const next: BoardPreferences = {
    groupBy: patch.groupBy && VALID_GROUP_BY.has(patch.groupBy) ? patch.groupBy : state.groupBy,
    density: patch.density && VALID_DENSITY.has(patch.density) ? patch.density : state.density,
    hideDone: typeof patch.hideDone === 'boolean' ? patch.hideDone : state.hideDone,
    agent: patch.agent ?? state.agent,
    explorerFilter: patch.explorerFilter && VALID_EXPLORER_FILTER.has(patch.explorerFilter)
      ? patch.explorerFilter
      : state.explorerFilter,
    explorerSort: patch.explorerSort && VALID_EXPLORER_SORT.has(patch.explorerSort)
      ? patch.explorerSort
      : state.explorerSort,
  }
  if (
    next.groupBy === state.groupBy &&
    next.density === state.density &&
    next.hideDone === state.hideDone &&
    next.agent === state.agent &&
    next.explorerFilter === state.explorerFilter &&
    next.explorerSort === state.explorerSort
  ) {
    return
  }
  state = next
  emit()
}

export function cycleBoardGroupBy(): BoardGroupBy {
  const order: BoardGroupBy[] = ['status', 'epic', 'priority', 'assignee']
  const idx = order.indexOf(state.groupBy)
  const next = order[(idx + 1) % order.length]
  setBoardPreferences({ groupBy: next })
  return next
}

export function resetBoardPreferences(): void {
  state = { ...DEFAULT_BOARD_PREFERENCES }
  emit()
}

export function __reloadBoardPreferencesForTest(): void {
  state = load()
  listeners.forEach(listener => listener())
}

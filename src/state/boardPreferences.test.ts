import { beforeEach, describe, expect, it } from 'vitest'
import {
  BOARD_PREFERENCES_KEY,
  cycleBoardGroupBy,
  DEFAULT_BOARD_PREFERENCES,
  getBoardPreferences,
  resetBoardPreferences,
  setBoardPreferences,
  __reloadBoardPreferencesForTest,
} from './boardPreferences'

describe('boardPreferences', () => {
  beforeEach(() => {
    localStorage.removeItem(BOARD_PREFERENCES_KEY)
    resetBoardPreferences()
  })

  it('persists and reloads valid board and explorer preferences', () => {
    setBoardPreferences({
      groupBy: 'epic',
      density: 'compact',
      hideDone: true,
      agent: 'codex',
      explorerFilter: 'blocked',
      explorerSort: 'unblocks',
    })
    __reloadBoardPreferencesForTest()
    expect(getBoardPreferences()).toEqual({
      groupBy: 'epic',
      density: 'compact',
      hideDone: true,
      agent: 'codex',
      explorerFilter: 'blocked',
      explorerSort: 'unblocks',
    })
  })

  it('cycles board grouping cleanly and ignores invalid stored values', () => {
    expect(cycleBoardGroupBy()).toBe('epic')
    expect(cycleBoardGroupBy()).toBe('priority')
    expect(cycleBoardGroupBy()).toBe('assignee')
    expect(cycleBoardGroupBy()).toBe('status')

    localStorage.setItem(BOARD_PREFERENCES_KEY, JSON.stringify({ groupBy: 'bogus', hideDone: 'yes' }))
    __reloadBoardPreferencesForTest()
    expect(getBoardPreferences()).toEqual(DEFAULT_BOARD_PREFERENCES)
  })
})

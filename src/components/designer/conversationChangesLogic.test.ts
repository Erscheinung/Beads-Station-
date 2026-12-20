import { describe, expect, it } from 'vitest'
import { changesLabel, conversationWindow, snapshotsIn, TAIL_MS } from './conversationChangesLogic'

describe('what a conversation changed (0.2.7)', () => {
  it('looks from the session start to a little after its last write', () => {
    expect(conversationWindow({ createdMs: 1000, modifiedMs: 5000 })).toEqual({ fromMs: 1000, toMs: 5000 + TAIL_MS })
    expect(conversationWindow({ modifiedMs: 10 * 60 * 60_000 }).fromMs).toBe(9 * 60 * 60_000)
  })

  it('counts snapshots in the window, in seconds or milliseconds, skipping folded ones', () => {
    const window = { fromMs: 1_700_000_000_000, toMs: 1_700_000_600_000 }
    const entries = [
      { id: 'a', label: 'p', at: 1_700_000_100 },
      { id: 'b', label: 'p', at: 1_700_000_200_000 },
      { id: 'c', label: 'p', at: 1_700_000_300_000, folded: true },
      { id: 'd', label: 'p', at: 1_600_000_000_000 },
    ]
    expect(snapshotsIn(entries, window).map(e => e.id)).toEqual(['a', 'b'])
  })

  it('says what it found', () => {
    expect(changesLabel(0, 0)).toMatch(/No commits/)
    expect(changesLabel(1, 2)).toBe('1 commit · 2 snapshots')
  })
})

import { describe, expect, it, vi } from 'vitest'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))

import { promptRows, type SnapshotEntry } from './snapshots'

const entry = (id: string, extra: Partial<SnapshotEntry> = {}): SnapshotEntry => ({ id, label: id, at: 0, folded: false, safety: false, ...extra })

describe('promptRows', () => {
  it('lists prompts newest first, each bounded by the snapshot after it or the files now', () => {
    expect(promptRows([entry('a'), entry('b'), entry('c')]).map(row => [row.entry.id, row.next])).toEqual([['c', 'current'], ['b', 'c'], ['a', 'b']])
  })
  it('hides folded and safety entries but still uses them as bounds', () => {
    const rows = promptRows([entry('a', { folded: true }), entry('b'), entry('s', { safety: true })])
    expect(rows.map(row => [row.entry.id, row.next])).toEqual([['b', 's']])
  })
})

import { describe, expect, it } from 'vitest'
import type { Issue } from '../../../types/issue'
import type { TranscriptSummary } from '../transcripts'
import { composePrompt, diffHunks, greetingSentence, ribbonSegments } from './deskLogic'

const at = (day: number, hour: number, minute = 0) => new Date(2026, 4, day, hour, minute).getTime()
const now = at(4, 19)
const session = (modifiedMs: number, createdMs?: number): TranscriptSummary => ({
  provider: 'codex', id: 'one', title: 'Pick a font', firstPrompt: 'Pick a font', bytes: 100, createdMs, modifiedMs,
})
const ticket = (closed_at: string | null, status = 'closed') => ({ status, closed_at } as Issue)

describe('greetingSentence', () => {
  it('combines real activity with singular and plural agreement', () => {
    expect(greetingSentence(3, 5, 1)).toBe('3 conversations today, 5 files changed, 1 thing needs you.')
    expect(greetingSentence(1, 1, 2)).toBe('1 conversation today, 1 file changed, 2 things need you.')
  })
  it('omits empty and unavailable counts', () => {
    expect(greetingSentence(0, 4, 0)).toBe('4 files changed.')
    expect(greetingSentence(0, 0, 0)).toBe('')
  })
})

describe('ribbonSegments', () => {
  it('clips at local midnight, uses the last write for missing starts and sorts chronologically', () => {
    const segments = ribbonSegments([session(at(4, 17, 15)), session(at(4, 1), at(3, 22))],
      [ticket(new Date(at(4, 12)).toISOString())], now)
    expect(segments.map(({ kind, start, end }) => [kind, start, end])).toEqual([
      ['conversation', 0, 60], ['ticket', 720, 720], ['conversation', 1035, 1035],
    ])
  })
  it('ignores other days, future events, children and tickets without a valid close', () => {
    expect(ribbonSegments([session(at(3, 23)), session(at(4, 21)), { ...session(now), parentId: 'parent' }], [
      ticket(null), ticket('invalid'), ticket(new Date(now).toISOString(), 'open'), ticket(new Date(at(3, 20)).toISOString()),
    ], now)).toEqual([])
  })
  it('keeps overlapping sessions and nearby ticks clickable and reuses free lanes', () => {
    const segments = ribbonSegments([session(at(4, 8), at(4, 5)), session(at(4, 7)), session(at(4, 12))],
      [ticket(new Date(at(4, 7, 2)).toISOString())], now)
    expect(segments.map(segment => segment.lane)).toEqual([0, 1, 2, 0])
  })
})

describe('change requests', () => {
  it('keeps plain user text, including line breaks, and allows a whole file', () => {
    expect(composePrompt('src/x.ts', '  fix this\nplease ')).toBe('In src/x.ts: fix this\nplease')
    expect(composePrompt('src/x.ts', '  ')).toBe('')
  })
  it('uses inclusive new lines and falls back to original lines for deletions', () => {
    const hunks = diffHunks('@@ -2,7 +10,15 @@ fn\n-old\n+new\n@@ -30 +26 @@\n@@ -33,3 +30,0 @@')
    expect(hunks[0].patch).toBe('@@ -2,7 +10,15 @@ fn\n-old\n+new')
    expect(hunks).toMatchObject([{ start: 10, end: 24 }, { start: 26, end: 26 }, { start: 33, end: 35 }])
    expect(composePrompt('src/x.ts', 'add a label', hunks[0])).toBe('In src/x.ts, around lines 10-24: add a label')
    expect(composePrompt('x', 'check', hunks[1])).toBe('In x, around line 26: check')
    expect(diffHunks(null)).toEqual([])
  })
})

import { describe, expect, it } from 'vitest'
import { noteTitle, oneLine, openNotes, promptText, type CodeNote } from './boardWork'

const note = (over: Partial<CodeNote> = {}): CodeNote => ({ path: 'src/pay.ts', line: 12, kind: 'TODO', text: 'handle expired cards', ...over })

describe('work from the Board', () => {
  it('makes one line that cannot be read as a flag', () => {
    expect(oneLine('  --force\nfix\tthe\u001b[31m header ')).toBe('force fix the [31m header')
  })

  it('leaves no quote for a shell to end the message at', () => {
    expect(promptText("don't; '; rm x\\")).toBe('don\u2019t; \u2019; rm x')
  })

  it('drops a note once it has a ticket, even when the line has moved, or when it is hidden', () => {
    const notes = [note(), note({ text: 'round totals once' })]
    expect(openNotes(notes, new Set(), [])).toHaveLength(2)
    const kept = noteTitle(note({ line: 9 }))
    expect(kept).toBe('handle expired cards (src/pay.ts:9)')
    expect(openNotes(notes, new Set(), [kept]).map(n => n.text)).toEqual(['round totals once'])
    expect(openNotes(notes, new Set(['src/pay.ts\nround totals once']), [kept])).toEqual([])
    // The same words in another file are another note.
    expect(openNotes([note({ path: 'src/other.ts' })], new Set(), [kept])).toHaveLength(1)
  })
})

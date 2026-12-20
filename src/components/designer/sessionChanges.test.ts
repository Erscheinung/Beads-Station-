import { describe, expect, it } from 'vitest'
import { changedSinceCapture, diffSections, fileChanges, filterChanges, formatBytes, ticketPrompt, type FileChange } from './sessionChanges'

const DIFF = [
  'diff --git a/src/app.ts b/src/app.ts',
  'index 1..2 100644',
  '--- a/src/app.ts',
  '+++ b/src/app.ts',
  '@@ -1,2 +1,3 @@',
  ' keep',
  '-old',
  '+new',
  '+more',
  'diff --git a/gone.txt b/gone.txt',
  'deleted file mode 100644',
  '--- a/gone.txt',
  '+++ /dev/null',
  '@@ -1 +0,0 @@',
  '-bye',
].join('\n')

const file = (path: string, status: string, content: string | null = null) =>
  ({ path, status, size: 1, contentHash: 'h', content, binary: false, truncated: false })

describe('session changes', () => {
  it('gives each file its own diff section', () => {
    const sections = diffSections(DIFF)
    expect([...sections.keys()]).toEqual(['src/app.ts', 'gone.txt'])
    expect(sections.get('src/app.ts')).toContain('+more')
    expect(sections.get('src/app.ts')).not.toContain('gone.txt')
  })
  it('counts added and removed lines and classifies new, edited and gone files', () => {
    const changes = fileChanges({ diff: DIFF, files: [file('src/app.ts', 'M'), file('gone.txt', 'D'), file('notes.md', '??', 'one\ntwo\n')] })
    expect(changes.map(change => [change.path, change.kind, change.added, change.removed])).toEqual([
      ['src/app.ts', 'edited', 2, 1],
      ['gone.txt', 'gone', 0, 1],
      ['notes.md', 'new', 2, 0],
    ])
    expect(changes[2].content).toBe('one\ntwo\n')
    expect(changes[0].content).toBeNull()
  })
  it('writes a single-line ticket prompt that keeps the ticket open', () => {
    const prompt = ticketPrompt({ id: 'Code-1', title: 'Fix\n the   header' })
    expect(prompt).not.toContain('\n')
    expect(prompt).toContain('Code-1: Fix the header.')
    expect(prompt).toContain('do not close the ticket')
  })
  it('lists a binary file with its size instead of a diff or an error', () => {
    const png = { path: 'docs/a.png', status: '??', size: 20480, contentHash: 'h', content: null, binary: true, truncated: false }
    const [change] = fileChanges({ diff: 'diff --git a/docs/a.png b/docs/a.png\nBinary files differ', files: [png] })
    expect(change).toMatchObject({ binary: true, size: 20480, added: 0, removed: 0, diff: null, content: null })
    expect(formatBytes(20480)).toBe('20 KB')
    expect(formatBytes(3 * 1024 * 1024)).toBe('3.0 MB')
  })
})

describe('filter and changed since the last capture (0.2.7)', () => {
  const change = (path: string, diff: string | null, content: string | null = null): FileChange => ({ path, kind: 'edited', added: 1, removed: 0, diff, content, binary: false, size: 1 })
  const section = (path: string, body: string) => `diff --git a/${path} b/${path}\n${body}`

  it('marks files that are new or whose diff moved on since the capture', () => {
    const capture = {
      files: [{ path: 'a.ts', status: 'M', size: 1, contentHash: 'h', binary: false, truncated: false }, { path: 'b.ts', status: 'M', size: 1, contentHash: 'h', binary: false, truncated: false }],
      diff: `${section('a.ts', '+one')}\n${section('b.ts', '+two')}`,
    }
    const now = [change('a.ts', section('a.ts', '+one')), change('b.ts', section('b.ts', '+two\n+three')), change('c.ts', section('c.ts', '+new'))]
    expect([...changedSinceCapture(now, capture)].sort()).toEqual(['b.ts', 'c.ts'])
    expect(changedSinceCapture(now, null).size).toBe(0)
  })

  it('filters by every word of the query, ignoring case', () => {
    const list = [change('src/App.tsx', null), change('docs/readme.md', null), change('src/lib/app-state.ts', null)]
    expect(filterChanges(list, 'SRC app').map(c => c.path)).toEqual(['src/App.tsx', 'src/lib/app-state.ts'])
    expect(filterChanges(list, '  ').length).toBe(3)
  })
})

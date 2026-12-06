import { describe, expect, it } from 'vitest'
import { cleanTitle, dayKey, dayStarts, exitCode, groupBlocks, placeholderHeight, splitUserText, toolFailed, toolKind, toolNote, windowTurns } from './chatModel'

const tool = (name: string, summary = 'x', result: string | null = null) => ({ kind: 'tool' as const, name, summary, result })

describe('splitUserText', () => {
  it('folds a continued-session summary entirely', () => {
    const split = splitUserText('This session is being continued from a previous conversation that ran out of context.\n\nSummary: ...')
    expect(split.body).toBe('')
    expect(split.label).toBe('Continued from an earlier conversation')
    expect(split.meta).toHaveLength(1)
  })
  it('keeps what was typed and moves injected tags aside', () => {
    const split = splitUserText('fix the header\n<system-reminder>Be brief.</system-reminder>')
    expect(split.body).toBe('fix the header')
    expect(split.meta).toEqual(['<system-reminder>Be brief.</system-reminder>'])
    expect(split.label).toBe('System reminder')
  })
  it('unwraps USER_REQUEST and folds command wrappers', () => {
    expect(splitUserText('<USER_REQUEST>Add a dark mode</USER_REQUEST>').body).toBe('Add a dark mode')
    const command = splitUserText('<command-name>/clear</command-name>\n<command-message>clear</command-message>')
    expect(command.body).toBe('')
    expect(command.label).toBe('Local command')
  })
  it('folds a bare interruption and leaves plain text alone', () => {
    expect(splitUserText('[Request interrupted by user]').body).toBe('')
    expect(splitUserText('use **bold** here')).toMatchObject({ body: 'use **bold** here', meta: [] })
  })
})

describe('cleanTitle', () => {
  it('strips the wrapper tag from session titles', () => {
    expect(cleanTitle('<USER_REQUEST> Fix the build')).toBe('Fix the build')
    expect(cleanTitle('<USER_REQUEST>Fix</USER_REQUEST>')).toBe('Fix')
    expect(cleanTitle('Plain title')).toBe('Plain title')
    expect(cleanTitle('<USER_REQUEST>')).toBe('Untitled conversation')
  })
})

describe('tools', () => {
  it('groups consecutive calls and keeps prose apart', () => {
    const groups = groupBlocks([{ kind: 'text', text: 'a' }, tool('Bash'), tool('Read'), tool('Edit'), { kind: 'text', text: 'b' }])
    expect(groups.map(group => group.kind)).toEqual(['text', 'tools', 'text'])
    expect(groups[1].kind === 'tools' && groups[1].tools.length).toBe(3)
  })
  it('classifies tools and reads exit status', () => {
    expect(toolKind('Edit')).toBe('edit')
    expect(toolKind('Bash')).toBe('shell')
    expect(toolKind('exec_command')).toBe('shell')
    expect(toolKind('Grep')).toBe('search')
    expect(toolKind('mcp__thing')).toBe('other')
    expect(exitCode('ok\nexit code 0')).toBe(0)
    expect(exitCode('Exited with 2')).toBe(2)
    expect(exitCode('nothing here')).toBeNull()
    expect(toolNote(tool('Bash', 'npm test', 'exit code 0'))).toBe('exit 0')
    expect(toolNote(tool('Edit', 'a.ts', 'exit code 0'))).toBe('')
    expect(toolFailed(tool('Bash', 'npm test', 'exit code 1'))).toBe(true)
    expect(toolFailed(tool('Read', 'a', 'Error: no such file'))).toBe(true)
    expect(toolFailed(tool('Read', 'a', 'fine'))).toBe(false)
  })
})

describe('days', () => {
  it('marks the first turn of each day and ignores unstamped turns', () => {
    const turns = [{ at: null }, { at: '2026-12-05T10:00:00' }, { at: '2026-12-05T11:00:00' }, { at: '2026-12-06T09:00:00' }]
    expect([...dayStarts(turns).keys()]).toEqual([1, 3])
    expect(dayKey('garbage')).toBeNull()
  })
})

describe('windowTurns', () => {
  const turns = Array.from({ length: 200 }, (_, i) => i)
  it('shows the tail with a folded count', () => {
    const view = windowTurns(turns, { limit: 120, showAll: false, searching: false })
    expect(view.shown).toHaveLength(120)
    expect(view.folded).toBe(80)
    expect(view.offset).toBe(80)
    expect(view.shown[0]).toBe(80)
  })
  it('shows everything when asked or while searching', () => {
    expect(windowTurns(turns, { limit: 120, showAll: true, searching: false }).shown).toHaveLength(200)
    expect(windowTurns(turns, { limit: 120, showAll: false, searching: true }).folded).toBe(0)
    expect(windowTurns([1, 2], { limit: 120, showAll: false, searching: false }).shown).toEqual([1, 2])
  })
  it('keeps a measured height for offscreen placeholders', () => {
    expect(placeholderHeight(213.4, 500)).toBe(213)
    expect(placeholderHeight(null, 0)).toBeGreaterThan(0)
  })
})

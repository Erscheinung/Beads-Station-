import { describe, expect, it, vi } from 'vitest'

const native = vi.hoisted(() => ({ invoke: vi.fn(async (_command: string, _args?: unknown): Promise<unknown> => null) }))
vi.mock('@tauri-apps/api/core', () => ({ invoke: native.invoke }))

import { giveToAgent, noteTitle, oneLine, openNotes, type CodeNote } from './boardWork'
import { removeProjectSurface, setActiveProject, takePaneStartup, workspaceLeaves } from '../state/termPanes'

const note = (over: Partial<CodeNote> = {}): CodeNote => ({ path: 'src/pay.ts', line: 12, kind: 'TODO', text: 'handle expired cards', ...over })

describe('work from the Board', () => {
  it('makes one line that cannot be read as a flag', () => {
    expect(oneLine('  --force\nfix\tthe\u001b[31m header ')).toBe('force fix the [31m header')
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

describe('switching workspace while an agent is being started', () => {
  it('keeps the work in its own workspace, and does not start it twice', async () => {
    let claimed: (() => void) | undefined
    native.invoke.mockImplementation((command: string) => command === 'bd_claim' ? new Promise(done => { claimed = () => done(null) }) : Promise.resolve(null))
    setActiveProject('alpha', '/repo/alpha')
    const ticket = { id: 'alpha-42', title: 'Fix the race', status: 'open' as const }
    const first = giveToAgent('/repo/alpha', 'claude', { ticket })
    await vi.waitFor(() => expect(claimed).toBeDefined())
    setActiveProject('beta', '/repo/beta')
    claimed!()
    expect(await first).toBe('later')
    expect(workspaceLeaves().some(({ leaf }) => leaf.ticket === 'alpha-42')).toBe(false)

    setActiveProject('alpha', '/repo/alpha')
    const mine = workspaceLeaves().filter(({ leaf }) => leaf.ticket === 'alpha-42')
    expect(mine).toHaveLength(1)
    expect(mine[0].leaf.cwd).toBe('/repo/alpha')
    expect(await giveToAgent('/repo/alpha', 'claude', { ticket: { ...ticket, status: 'in_progress' } })).toBeNull()
    expect(takePaneStartup(mine[0].leaf.paneId)?.command).toContain('alpha-42')
  })
  it('starts nothing when that workspace was closed meanwhile', async () => {
    setActiveProject('gamma', '/repo/gamma')
    setActiveProject('beta', '/repo/beta')
    removeProjectSurface('gamma')
    const before = workspaceLeaves().length
    await expect(giveToAgent('/repo/gamma', 'claude', { task: 'Tidy up' }, 'gamma')).rejects.toThrow('closed')
    expect(workspaceLeaves()).toHaveLength(before)
  })
})

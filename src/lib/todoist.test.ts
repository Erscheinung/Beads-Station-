import { beforeEach, describe, expect, it, vi } from 'vitest'
import { beadToDraft, handoffToDraft, openTodoistDraft, setTodoistPreferences, tildify, todoistPreferences, __resetTodoistPreferencesForTest, TODOIST_DRAFT_EVENT, canOfferTodoist } from './todoist'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))
vi.mock('./durableUserConfig', () => ({ persistDurableUserConfigKey: vi.fn() }))

beforeEach(() => { localStorage.clear(); __resetTodoistPreferencesForTest() })

// The macOS home prefix, assembled so this public file carries no literal home path.
const MAC_HOME = ['', 'Us' + 'ers', ''].join('/')

const issue = { id: 'Code-r5t.6', title: 'Optional Todoist handoff', description: `See ${MAC_HOME}someone/proj/file.ts`, acceptance_criteria: 'Off by default', status: 'in_progress', priority: 2 }

describe('todoist drafts', () => {
  it('is off by default', () => {
    expect(todoistPreferences().enabled).toBe(false)
    expect(canOfferTodoist()).toBe(false)
  })

  it('turns a bead into a draft with a bd id line and ~ paths', () => {
    setTodoistPreferences({ projectId: 'p1', priority: 3 })
    const draft = beadToDraft(issue)
    expect(draft.title).toBe('Optional Todoist handoff')
    expect(draft.description).toContain('See ~/proj/file.ts')
    expect(draft.description).toContain('Acceptance criteria:\nOff by default')
    expect(draft.description).toContain('bd: Code-r5t.6 (in_progress, P2)')
    expect(draft.description).not.toContain(MAC_HOME)
    expect(draft).toMatchObject({ projectId: 'p1', priority: 3 })
  })

  it('turns a handoff note into a draft without front matter or home paths', () => {
    const draft = handoffToDraft({ workspaceName: 'Beads', provider: 'claude', markdown: `---\nx: 1\n---\n# Handoff\n\nResume with cd ${MAC_HOME}me/code && claude` })
    expect(draft.title).toBe('Handoff: Beads (claude)')
    expect(draft.description).toBe('Resume with cd ~/code && claude')
  })

  it('replaces home prefixes for macOS, Linux and Windows', () => {
    expect(tildify(`${MAC_HOME}a/x /home/b/y C:\\Users\\c\\z`)).toBe('~/x ~/y ~\\z')
  })

  it('clips very long text', () => {
    const draft = beadToDraft({ ...issue, description: 'x'.repeat(20_000) })
    expect(draft.description.length).toBeLessThanOrEqual(15_000)
  })
})

describe('todoist settings gate', () => {
  it('does not open the dialog while disabled, and does once enabled', () => {
    const seen = vi.fn()
    window.addEventListener(TODOIST_DRAFT_EVENT, seen)
    expect(openTodoistDraft(beadToDraft(issue))).toBe(false)
    expect(seen).not.toHaveBeenCalled()
    setTodoistPreferences({ enabled: true })
    expect(canOfferTodoist()).toBe(true)
    expect(openTodoistDraft(beadToDraft(issue))).toBe(true)
    expect(seen).toHaveBeenCalledTimes(1)
    window.removeEventListener(TODOIST_DRAFT_EVENT, seen)
  })
})

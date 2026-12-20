import { beforeEach, describe, expect, it, vi } from 'vitest'

const invoke = vi.fn()
const toast = vi.fn()
vi.mock('@tauri-apps/api/core', () => ({ invoke: (...a: unknown[]) => invoke(...a) }))
vi.mock('./durableUserConfig', () => ({ persistDurableUserConfigKey: vi.fn() }))
vi.mock('./invokeErrorBoundary', () => ({ pushNoticeToast: (...a: unknown[]) => toast(...a) }))

import { draftForEnded, offerTodoistOnSessionEnd, __resetSessionEndHandoffForTest } from './sessionEndHandoff'
import { sessionToDraft, setTodoistPreferences, TODOIST_DRAFT_EVENT, __resetTodoistPreferencesForTest } from './todoist'

const end = { paneId: 'p1', cli: 'claude' as const, sessionId: 'abc', cwd: '/tmp/sample-project', reason: 'exited' as const }

beforeEach(() => {
  localStorage.clear(); __resetTodoistPreferencesForTest(); __resetSessionEndHandoffForTest(); invoke.mockReset(); toast.mockReset()
})

describe('Todoist offer when an agent session ends (0.2.7)', () => {
  it('offers nothing while Todoist is off, and at most once per pane in a short while', () => {
    expect(offerTodoistOnSessionEnd(end, 0)).toBe(false)
    setTodoistPreferences({ enabled: true })
    expect(offerTodoistOnSessionEnd(end, 0)).toBe(true)
    expect(offerTodoistOnSessionEnd(end, 30_000)).toBe(false)
    expect(offerTodoistOnSessionEnd(end, 10 * 60_000)).toBe(true)
    expect(toast).toHaveBeenCalledTimes(2)
    expect(String(toast.mock.calls[0][0])).toMatch(/Claude Code session ended in sample-project/)
  })

  it('builds the draft from the transcript only, and opens it rather than sending it', async () => {
    setTodoistPreferences({ enabled: true })
    invoke.mockResolvedValue({ id: 'abc', provider: 'claude', truncated: false, usage: null, turns: [
      { role: 'user', at: null, blocks: [{ kind: 'text', text: 'Fix the header spacing for Code-abc1' }], files: [] },
      { role: 'assistant', at: null, blocks: [{ kind: 'text', text: 'Done: tightened the gap.' }], files: ['src/header.css'] },
    ] })
    const opened = vi.fn()
    window.addEventListener(TODOIST_DRAFT_EVENT, opened)
    await draftForEnded(end)
    window.removeEventListener(TODOIST_DRAFT_EVENT, opened)
    expect(invoke).toHaveBeenCalledWith('transcript_read', { workspacePath: '/tmp/sample-project', provider: 'claude', sessionId: 'abc' })
    expect(invoke).not.toHaveBeenCalledWith('todoist_create_task', expect.anything())
    const draft = (opened.mock.calls[0][0] as CustomEvent).detail
    expect(draft.title).toBe('Follow up: Fix the header spacing for Code-abc1')
    expect(draft.description).toContain('Done: tightened the gap.')
    expect(draft.description).toContain('- src/header.css')
    expect(draft.description).toContain('bd: Code-abc1')
  })

  it('a session with no transcript still gives a draft', () => {
    const draft = sessionToDraft({ provider: 'codex', workspaceName: 'w', turns: [] })
    expect(draft.title).toBe('Follow up: session')
  })
})

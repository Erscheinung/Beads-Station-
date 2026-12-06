import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'

const invoke = vi.fn()
vi.mock('@tauri-apps/api/core', () => ({ invoke: (...a: unknown[]) => invoke(...a) }))
vi.mock('@tauri-apps/plugin-opener', () => ({ openUrl: vi.fn() }))
vi.mock('../lib/durableUserConfig', () => ({ persistDurableUserConfigKey: vi.fn() }))

import { TodoistDialog } from './TodoistDialog'
import { openTodoistDraft, setTodoistPreferences, __resetTodoistPreferencesForTest } from '../lib/todoist'

const draft = { title: 'T', description: 'd', projectId: '', sectionId: '', priority: 1 }

beforeEach(() => {
  localStorage.clear(); __resetTodoistPreferencesForTest(); invoke.mockReset()
  invoke.mockImplementation((cmd: string) => cmd === 'todoist_create_task' ? Promise.resolve({ id: '9', url: 'https://app.todoist.com/app/task/9' }) : Promise.resolve([]))
})
afterEach(cleanup)

describe('TodoistDialog', () => {
  it('stays closed when the feature is off', () => {
    render(<TodoistDialog />)
    act(() => { openTodoistDraft(draft) })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('never posts without Send; Enter in the description does not send; Cmd+Enter does', async () => {
    setTodoistPreferences({ enabled: true })
    render(<TodoistDialog />)
    act(() => { openTodoistDraft(draft) })
    const description = await screen.findByLabelText('Task description')
    fireEvent.keyDown(description, { key: 'Enter' })
    expect(invoke).not.toHaveBeenCalledWith('todoist_create_task', expect.anything())
    await act(async () => { fireEvent.keyDown(description, { key: 'Enter', metaKey: true }) })
    expect(invoke).toHaveBeenCalledWith('todoist_create_task', { draft: { content: 'T', description: 'd', projectId: null, sectionId: null, priority: 1 } })
    expect(await screen.findByText('https://app.todoist.com/app/task/9')).toBeTruthy()
  })
})

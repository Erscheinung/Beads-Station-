import { StrictMode } from 'react'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Desk } from './Desk'
import { SessionDraft } from './DeskNotes'
import { takeHistoryFocus } from '../transcripts'
import { isRightRailCollapsed } from '../DesignerSideCards'
import { __resetShelfForTest } from '../shelf'

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(), start: vi.fn(), navigate: vi.fn(), changed: () => {}, running: false,
}))
vi.mock('@tauri-apps/api/core', () => ({ invoke: mocks.invoke }))
vi.mock('../../../lib/BdLiveProvider', () => ({
  useBdLiveContext: (_path: string, callback: () => void) => { mocks.changed = callback },
}))
vi.mock('../../../lib/bdCache', () => ({
  useBdSnapshot: () => ({ all: [], ready: [], noDb: true, loaded: true, error: null }),
}))
vi.mock('../../../lib/durableUserConfig', () => ({ persistDurableUserConfigKey: vi.fn() }))
vi.mock('../../../state/attention', () => ({ useAttentionItems: () => [] }))
vi.mock('../../../state/paneNotifications', () => ({ paneWorkspaceName: vi.fn() }))
vi.mock('../../../state/termPanes', () => ({ spawnFileNavTab: vi.fn() }))
vi.mock('../../../state/designerNav', () => ({ openDesignerView: mocks.navigate }))
vi.mock('../SessionView', () => ({ requestSessionStart: mocks.start, sessionIsRunning: () => mocks.running }))

const project = { id: 'sample', name: 'Sample', path: '/sample', hasGit: true, hasBeads: false, claudeSessionId: '' }
const id = 'aaaa1111-0000-4000-8000-000000000001'
const desk = <StrictMode><Desk project={project} onSelectIssue={vi.fn()} /></StrictMode>

beforeEach(() => {
  mocks.running = false
  mocks.invoke.mockImplementation(async (cmd: string) => {
    if (cmd === 'bd_git_branch') return 'main'
    if (cmd === 'transcripts_list') return [
      { provider: 'codex', id, title: 'Older', firstPrompt: 'Older', modifiedMs: Date.now() - 5000 },
      { provider: 'claude', id, title: 'Recent', firstPrompt: 'Recent', modifiedMs: Date.now() },
    ]
    if (cmd === 'transcript_read') return { id, provider: 'claude', truncated: false, usage: null, turns: [
      { role: 'assistant', at: null, blocks: [{ kind: 'text', text: 'The **header** is tighter now.' }], files: ['a.css', 'a.css'], thinking: 0 }] }
    if (cmd === 'artifact_preview') return {
      files: [{ path: 'x.ts', status: 'M' }],
      diff: 'diff --git a/x.ts b/x.ts\n@@ -2 +10,2 @@\n-old\n+first\n+second',
    }
    throw new Error(cmd)
  })
})

afterEach(() => {
  vi.restoreAllMocks()
  Reflect.deleteProperty(navigator, 'clipboard')
  vi.clearAllMocks()
  __resetShelfForTest()
  localStorage.clear()
})

it('folds the rail on the Desk without changing the Requests default', () => {
  expect(isRightRailCollapsed('desk')).toBe(true)
  expect(isRightRailCollapsed('requests')).toBe(false)
})

it('reads once on open, skips rapid refocus and defers hidden changes until visible', async () => {
  const reads = () => mocks.invoke.mock.calls.filter(([cmd]) => cmd === 'artifact_preview' || cmd === 'transcripts_list').length
  const time = vi.spyOn(Date, 'now').mockReturnValue(100_000)
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
  render(desk)
  await screen.findByText('x.ts')
  expect(reads()).toBe(2)
  time.mockReturnValue(130_000)
  fireEvent.focus(window)
  expect(reads()).toBe(2)
  time.mockReturnValue(130_001)
  await act(async () => { fireEvent.focus(window) })
  expect(reads()).toBe(4)
  hidden.mockReturnValue(true)
  mocks.changed()
  mocks.changed()
  expect(reads()).toBe(4)
  hidden.mockReturnValue(false)
  await act(async () => { fireEvent(document, new Event('visibilitychange')) })
  expect(reads()).toBe(6)
  await act(async () => { mocks.changed() })
  expect(reads()).toBe(8)
})

it('moves between cards, targets History precisely and requires explicit resume', async () => {
  render(desk)
  const recent = await screen.findByRole('article', { name: 'Recent' })
  const older = screen.getByRole('article', { name: 'Older' })
  // The newest card says where the work stopped, as plain words.
  expect(await within(recent).findByText('The header is tighter now.')).toBeVisible()
  expect(within(recent).getByText('1 file changed')).toBeVisible()
  fireEvent.keyDown(within(recent).getByText('Read'), { key: 'ArrowRight' })
  expect(within(older).getByText('Read')).toHaveFocus()
  fireEvent.click(within(older).getByText('Read'))
  expect(takeHistoryFocus(project.id)).toBe('codex:' + id)
  expect(mocks.navigate).toHaveBeenCalledWith('history')
  expect(mocks.start).not.toHaveBeenCalled()
  fireEvent.keyDown(within(older).getByText('Read'), { key: 'r' })
  expect(mocks.start).toHaveBeenCalledWith('sample', expect.stringContaining('resume ' + id))
  expect(mocks.navigate).toHaveBeenLastCalledWith('session')
  mocks.running = true
  fireEvent.click(within(recent).getByText('Resume'))
  expect(mocks.start).toHaveBeenCalledTimes(1)
})

it('copies and pins a hunk draft, with no session start or terminal input', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined)
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
  const view = render(desk)
  fireEvent.click(await screen.findByText('x.ts'))
  expect(screen.getByTestId('diff-viewer')).toHaveTextContent('+second')
  fireEvent.change(screen.getByLabelText('Change request scope'), { target: { value: 'lines 10-11' } })
  fireEvent.click(screen.getByText('Ask for a change'))
  fireEvent.change(screen.getByLabelText('Requested change'), { target: { value: 'keep both' } })
  fireEvent.click(screen.getByText('Open draft in Session'))
  const text = 'In x.ts, around lines 10-11: keep both'
  expect(writeText).toHaveBeenCalledWith(text)
  expect(mocks.navigate).toHaveBeenCalledWith('session')
  view.rerender(<SessionDraft workspaceId={project.id} />)
  expect(await screen.findByText(/Copied and pinned/)).toHaveTextContent('Nothing sent.')
  expect(screen.getByText(text)).toBeVisible()
  expect(mocks.start).not.toHaveBeenCalled()
  expect([...new Set(mocks.invoke.mock.calls.map(([cmd]) => cmd))]).toEqual(['bd_git_branch', 'transcripts_list', 'artifact_preview', 'transcript_read'])
  fireEvent.click(screen.getByText('Dismiss'))
  expect(screen.queryByRole('region', { name: 'Session draft' })).toBeNull()
  expect(JSON.parse(localStorage.getItem('bs.shelf.sample') ?? '[]')[0]?.value).toBe(text)
})

it('shows a starting board when the non-git capture lists every file as added', async () => {
  mocks.invoke.mockImplementation(async cmd => cmd === 'transcripts_list' ? [] : {
    files: [{ path: 'untracked.txt', status: 'A', content: 'Hello' }], diff: null, sourceRevision: null,
  })
  render(<Desk project={{ ...project, hasGit: false }} onSelectIssue={vi.fn()} />)
  const board = await screen.findByRole('region', { name: 'Starting board' })
  expect(screen.queryByRole('region', { name: 'What changed' })).toBeNull()
  expect(within(board).getAllByRole('button', { name: /^Copy / })).toHaveLength(4)
  fireEvent.click(within(board).getByText('Write down a thought'))
  expect(screen.getByLabelText('Quick note')).toHaveFocus()
  fireEvent.click(within(board).getByText('Start a session'))
  expect(mocks.navigate).toHaveBeenCalledWith('session')
  expect(mocks.start).not.toHaveBeenCalled()
})

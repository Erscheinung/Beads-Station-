import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { HeadlessWatcherDock } from '../HeadlessAgentView'
import { __resetHeadlessWatchForTest, noteHeadlessAgents } from '../../state/headlessWatch'
import type { PolicyEvent } from '../../state/headlessPolicy'

const mock = vi.hoisted(() => ({
  events: [] as PolicyEvent[],
  alive: true,
  open: vi.fn(),
}))
vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(async (_cmd, args) => ({
    alive: mock.alive, events: mock.events.slice(args.offset), offset: mock.events.length, logPath: null,
  })),
}))
vi.mock('../../lib/terminalSessions', () => ({ terminalTailLines: () => [] }))
vi.mock('../../lib/openInEditor', () => ({ openInEditor: mock.open }))
vi.mock('../LazyMarkdown', () => ({ MarkdownText: ({ text }: { text: string }) => <div>{text}</div> }))

const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))

async function advance(ms: number) {
  await act(async () => { await vi.advanceTimersByTimeAsync(ms) })
}

async function start(events: PolicyEvent[], wait = 81) {
  mock.events = events
  noteHeadlessAgents('pane', [{
    provider: 'claude', pid: 52, cwd: '/work', logPath: null, sessionId: null,
    commandSummary: 'claude -p', commandLine: 'claude -p Fix the layout\nKeep the links',
  }])
  render(<HeadlessWatcherDock />)
  await advance(wait)
}

beforeEach(() => {
  vi.useFakeTimers()
  mock.alive = true
  sessionStorage.clear()
})
afterEach(() => {
  act(() => __resetHeadlessWatchForTest())
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  sessionStorage.clear()
})

describe('headless reader', () => {
  it('batches tail reports, pauses hidden paints and catches up on visibility', async () => {
    await start([{ kind: 'text', text: 'Initial reply' }], 0)
    await advance(70)
    expect(screen.queryByText('Initial reply')).toBeNull()
    await advance(11)
    expect(screen.getByText('Initial reply')).toBeVisible()
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    act(() => { document.dispatchEvent(new Event('visibilitychange')) })
    mock.events.push({ kind: 'text', text: 'Hidden reply' })
    // The store fetches a minimized or hidden run on every fourth tail tick.
    await advance(5000)
    expect(screen.queryByText('Hidden reply')).toBeNull()
    hidden.mockReturnValue(false)
    act(() => { document.dispatchEvent(new Event('visibilitychange')) })
    expect(screen.getByText('Hidden reply')).toBeVisible()
    await advance(21_000)
    expect(screen.getByTestId('headless-now')).toHaveTextContent(/no new event for 2\ds/)
  })

  it('keeps the reply in Summary, routes file clicks and copies only on intent', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    await start([
      { kind: 'text', text: 'The fix is in the header.' },
      { kind: 'tool', toolId: 'e', text: 'header.ts', label: 'Edit', diff: '-left\n+right' },
      { kind: 'tool_result', toolId: 'e', text: 'ok' },
      { kind: 'tool', toolId: 'w', text: 'nav.ts', label: 'Write', diff: '+new…' },
    ])
    expect(screen.queryByText('Keep the links')).toBeNull()
    click('Fix the layout')
    expect(screen.getByText(/Keep the links/)).toBeVisible()
    expect(screen.getByTestId('headless-summary')).toHaveTextContent('The fix is in the header.')
    expect(screen.queryByTestId('headless-timeline')).toBeNull()
    expect(screen.getByTestId('headless-summary')).toHaveTextContent('+1 −1')
    expect(writeText).not.toHaveBeenCalled()
    await act(async () => { click('Copy reply'); click('Copy task') })
    expect(writeText.mock.calls).toEqual([['The fix is in the header.'], ['Fix the layout\nKeep the links']])
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /header.ts/ }), { metaKey: true }) })
    expect(mock.open).toHaveBeenCalledWith({ path: 'header.ts' }, { cwd: '/work' })
    click(/nav.ts/)
    expect(screen.getAllByTestId('headless-diff')).toHaveLength(2)
    expect(screen.getByText('patch shortened')).toBeVisible()
    expect(screen.getByText('in progress')).toBeVisible()
    expect(document.activeElement).toHaveTextContent('nav.ts')
    mock.events.push({ kind: 'tool_result', toolId: 'w', text: 'No permission', isError: true })
    await advance(1250)
    expect(screen.getByText('failed')).toBeVisible()
    click('Summary')
    expect(screen.getByTestId('headless-summary')).toHaveTextContent('No permission')
  })

  it('remembers the view and resized edges through hide and reopen', async () => {
    await start([{ kind: 'thinking', text: 'First line\nSecond line' }])
    click('Activity')
    const width = screen.getByRole('button', { name: /Resize width/ })
    const height = screen.getByRole('button', { name: /Resize height/ })
    const frame = width.parentElement!
    vi.spyOn(frame, 'getBoundingClientRect').mockReturnValue({ width: 600, height: 550 } as DOMRect)
    fireEvent(width, new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 100 }))
    fireEvent(window, new MouseEvent('pointermove', { buttons: 1, clientX: 40 }))
    fireEvent(window, new MouseEvent('pointerup'))
    fireEvent.keyDown(height, { key: 'ArrowDown' })
    click('Hide')
    expect(screen.getByTestId('headless-pill')).toHaveTextContent(/live · \d+s/)
    fireEvent.click(screen.getByTestId('headless-pill'))
    expect(screen.getByRole('button', { name: /Resize width/ }).parentElement).toHaveStyle({ width: '660px', height: '534px' })
    const timeline = screen.getByTestId('headless-timeline')
    const thought = within(timeline).getByRole('button', { name: /Thinking/ })
    expect(thought).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(thought)
    expect(timeline.querySelector('.bs-hw-thinking-body')?.textContent).toBe('First line\nSecond line')
  })

  it('windows activity and holds the reading position until Jump to latest', async () => {
    await start(Array.from({ length: 75 }, (_, i) => ({ kind: 'text', text: `Reply ${i}` })))
    click('Activity')
    const timeline = screen.getByTestId('headless-timeline')
    expect(within(timeline).queryByText('Reply 14')).toBeNull()
    expect(within(timeline).getByText('Reply 15')).toBeVisible()
    Object.defineProperties(timeline, { scrollHeight: { value: 2000 }, clientHeight: { value: 350 } })
    fireEvent.scroll(timeline, { target: { scrollTop: 120 } })
    mock.events.push({ kind: 'text', text: 'New reply' })
    await advance(1250)
    expect(timeline.scrollTop).toBe(120)
    expect(within(timeline).getByText('Reply 15')).toBeVisible()
    click(/Show earlier/)
    expect(within(timeline).getByText('Reply 0')).toBeVisible()
    click('Jump to latest')
    expect(timeline.scrollTop).toBe(2000)
    expect(within(timeline).getByText('New reply')).toBeVisible()
  })

  it('shows the reported error and usage, with only the last lines of command output', async () => {
    mock.alive = false
    await start([
      { kind: 'tool', label: 'Bash', text: 'npm test', toolId: 'b' },
      { kind: 'tool_result', toolId: 'b', exitCode: 1, text: 'discard\n2\n3\n4\n5\n6\nlast' },
      { kind: 'result', text: 'Tests failed', isError: true, usage: { inputTokens: 12345, cumulative: true } },
    ])
    expect(screen.getByTestId('headless-now')).toHaveTextContent('Failed: Tests failed')
    expect(screen.getByTestId('headless-result')).toHaveTextContent('12,345 in')
    expect(screen.getByTestId('headless-summary')).not.toHaveTextContent('discard')
    expect(screen.getByTestId('headless-summary')).toHaveTextContent('last')
  })
})

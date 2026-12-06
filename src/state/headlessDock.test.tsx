import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import {
  __resetHeadlessWatchForTest,
  clearFinishedHeadlessRuns,
  getHeadlessRuns,
  noteHeadlessAgents,
  setHeadlessRunMode,
  type HeadlessAgentInfo,
} from './headlessWatch'
import { setSessionPreferences } from './sessionPreferences'
import { AUTO_CLEAR_MS, EVENT_CAP, SWIPE_DISMISS_X } from './headlessPolicy'
import { HeadlessWatcherDock } from '../components/HeadlessAgentView'

type Tail = { alive: boolean; offset: number; events: unknown[]; logPath: string | null }
const mocks = vi.hoisted(() => ({ tail: { alive: true, offset: 0, events: [], logPath: null } as Tail }))
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(async (cmd: string) => (cmd === 'headless_agent_tail' ? mocks.tail : undefined)) }))
let tailReply = mocks.tail
const setTail = (next: Tail) => { tailReply = next; mocks.tail = next }

const info = (pid: number, provider: HeadlessAgentInfo['provider'] = 'codex'): HeadlessAgentInfo => ({
  pid, provider, cwd: '/work', commandSummary: `${provider} run ${pid}`, logPath: null, sessionId: null, startedAtMs: 1_000_000, commandLine: `${provider} run ${pid}`,
})

beforeEach(() => {
  vi.useFakeTimers()
  setTail({ alive: true, offset: 0, events: [], logPath: null })
  setSessionPreferences({ keepFinishedHeadless: false })
})
afterEach(() => {
  __resetHeadlessWatchForTest()
  vi.useRealTimers()
})

describe('headless dock lifecycle', () => {
  it('flips live to done when the process exits and clears the pill after the delay', async () => {
    noteHeadlessAgents('pane1', [info(1)])
    setHeadlessRunMode('pid:1', 'minimized')
    render(<HeadlessWatcherDock />)
    expect(screen.getByTestId('headless-pill')).toHaveAttribute('data-state', 'live')

    // The backend reports the process gone (zombie, exited or reused pid).
    setTail({ ...tailReply, alive: false })
    await act(async () => { await vi.advanceTimersByTimeAsync(5000) })
    expect(getHeadlessRuns()[0].alive).toBe(false)
    expect(screen.getByTestId('headless-pill')).toHaveAttribute('data-state', 'done')

    await act(async () => { await vi.advanceTimersByTimeAsync(AUTO_CLEAR_MS - 1500) })
    expect(getHeadlessRuns()).toHaveLength(1)
    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    expect(getHeadlessRuns()).toHaveLength(0)
  })

  it('keeps finished runs when the setting is on, and Clear finished removes them', async () => {
    setSessionPreferences({ keepFinishedHeadless: true })
    noteHeadlessAgents('pane1', [info(1), info(2)])
    setHeadlessRunMode('pid:1', 'minimized')
    setHeadlessRunMode('pid:2', 'minimized')
    setTail({ ...tailReply, alive: false })
    await act(async () => { await vi.advanceTimersByTimeAsync(5000) })
    await act(async () => { await vi.advanceTimersByTimeAsync(AUTO_CLEAR_MS * 2) })
    expect(getHeadlessRuns()).toHaveLength(2)
    render(<HeadlessWatcherDock />)
    fireEvent.click(screen.getByRole('button', { name: 'Clear finished' }))
    expect(getHeadlessRuns()).toHaveLength(0)
  })

  it('a finished run the user opened is pinned and does not clear', async () => {
    noteHeadlessAgents('pane1', [info(1)])
    setTail({ ...tailReply, alive: false })
    await act(async () => { await vi.advanceTimersByTimeAsync(2500) })
    setHeadlessRunMode('pid:1', 'floating')
    await act(async () => { await vi.advanceTimersByTimeAsync(AUTO_CLEAR_MS * 2) })
    expect(getHeadlessRuns()).toHaveLength(1)
    clearFinishedHeadlessRuns()
    expect(getHeadlessRuns()).toHaveLength(0)
  })

  it('bounds the event buffer and reports earlier steps', async () => {
    noteHeadlessAgents('pane1', [info(1)])
    setTail({ alive: true, offset: 9, logPath: '/tmp/x.log', events: Array.from({ length: EVENT_CAP + 30 }, (_, i) => ({ kind: 'ansi', text: `l${i}` })) })
    await act(async () => { await vi.advanceTimersByTimeAsync(1300) })
    const run = getHeadlessRuns()[0]
    expect(run.events).toHaveLength(EVENT_CAP)
    expect(run.droppedEvents).toBe(30)
    expect(run.events[EVENT_CAP - 1].text).toBe(`l${EVENT_CAP + 29}`)
  })

  it('collapses past two pills into one stack chip that lists them on click', () => {
    noteHeadlessAgents('pane1', [info(1), info(2)])
    setHeadlessRunMode('pid:1', 'minimized')
    setHeadlessRunMode('pid:2', 'minimized')
    const { unmount } = render(<HeadlessWatcherDock />)
    expect(screen.getAllByTestId('headless-pill')).toHaveLength(2)
    expect(screen.queryByTestId('headless-stack')).toBeNull()
    unmount()

    noteHeadlessAgents('pane1', [info(1), info(2), info(3, 'gemini')])
    setHeadlessRunMode('pid:3', 'minimized')
    render(<HeadlessWatcherDock />)
    expect(screen.queryAllByTestId('headless-pill')).toHaveLength(0)
    const chip = screen.getByTestId('headless-stack')
    expect(chip).toHaveTextContent('3 agents')
    expect(chip).toHaveTextContent('3 live')
    fireEvent.click(chip)
    expect(screen.getAllByTestId('headless-pill')).toHaveLength(3)
  })

  it('a flick past the threshold dismisses, a small drag snaps back, and the x button dismisses', async () => {
    noteHeadlessAgents('pane1', [info(1), info(2)])
    setHeadlessRunMode('pid:1', 'minimized')
    setHeadlessRunMode('pid:2', 'minimized')
    render(<HeadlessWatcherDock />)
    const [first] = screen.getAllByTestId('headless-pill')
    const wrap = first.parentElement as HTMLElement

    const drag = (dx: number) => {
      // jsdom has no PointerEvent: a MouseEvent of type pointerdown carries the same fields.
      fireEvent(first, new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 100, clientY: 10 }))
      act(() => {
        window.dispatchEvent(Object.assign(new Event('pointermove'), { buttons: 1, clientX: 100 + dx, clientY: 10 }))
        window.dispatchEvent(new Event('pointerup'))
      })
    }
    drag(SWIPE_DISMISS_X - 30)
    expect(getHeadlessRuns()).toHaveLength(2)
    expect(wrap.style.transform).toBe('')

    drag(SWIPE_DISMISS_X + 10)
    await act(async () => { await vi.advanceTimersByTimeAsync(400) })
    expect(getHeadlessRuns().map(r => r.id)).toEqual(['pid:2'])

    fireEvent.click(screen.getByRole('button', { name: /Dismiss Codex watcher/ }))
    expect(getHeadlessRuns()).toHaveLength(0)
  })
})

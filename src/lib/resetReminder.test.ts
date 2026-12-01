import { afterEach, describe, expect, it, vi } from 'vitest'

const pasted: string[] = []
const ran: { cmd: string; submit: boolean }[] = []
vi.mock('./terminalSessions', () => ({
  hasTerminalSession: () => true,
  pasteIntoTerminalSession: (_id: string, text: string) => { pasted.push(text); return true },
  runInTerminalSession: (_id: string, cmd: string, submit = true) => { ran.push({ cmd, submit }); return true },
}))
const toasts: { message: string; action?: { label: string; run: () => void } }[] = []
vi.mock('./invokeErrorBoundary', () => ({ pushNoticeToast: (message: string, action?: { label: string; run: () => void }) => { toasts.push({ message, action }); return 1 } }))
const rings: string[] = []
vi.mock('../state/paneNotifications', () => ({ notifyPane: (id: string) => { rings.push(id) } }))

import { cancelResetReminder, hasResetReminder, remindAtReset, resetAutoContinueCount, waitUntil } from './resetReminder'

describe('reset reminder', () => {
  afterEach(() => { vi.useRealTimers(); pasted.length = 0; ran.length = 0; toasts.length = 0; rings.length = 0; resetAutoContinueCount('pane3') })

  it('waits until just after the reset and ignores past or far resets', () => {
    expect(waitUntil(1_000, 900_000)).toBe(105_000)
    expect(waitUntil(1_000, 2_000_000)).toBeNull()
    expect(waitUntil(10 ** 9, 0)).toBeNull()
  })

  it('rings the pane at reset and only types "continue" when the user clicks, never Enter', () => {
    vi.useFakeTimers()
    vi.setSystemTime(0)
    expect(remindAtReset('pane1', 'claude', 60)).toBe(true)
    expect(hasResetReminder('pane1')).toBe(true)
    vi.advanceTimersByTime(66_000)
    expect(rings).toEqual(['pane1'])
    expect(pasted).toEqual([])
    toasts[0].action!.run()
    expect(pasted).toEqual(['continue'])
    expect(pasted[0]).not.toContain('\r')
  })

  it('can be cancelled', () => {
    vi.useFakeTimers()
    vi.setSystemTime(0)
    remindAtReset('pane2', 'codex', 60)
    cancelResetReminder('pane2')
    vi.advanceTimersByTime(120_000)
    expect(rings).toEqual([])
  })

  it('auto-continues when explicitly opted in and enforces maxTurns cap', () => {
    vi.useFakeTimers()
    vi.setSystemTime(0)
    remindAtReset('pane3', 'claude', 60, { autoSubmit: true, prompt: 'continue work', maxTurns: 1 })
    vi.advanceTimersByTime(66_000)
    expect(ran).toEqual([{ cmd: 'continue work', submit: true }])
    // Second reset hits cap (1) and falls back to safe manual click.
    vi.setSystemTime(100_000)
    remindAtReset('pane3', 'claude', 160, { autoSubmit: true, prompt: 'continue work', maxTurns: 1 })
    vi.advanceTimersByTime(66_000)
    expect(ran).toHaveLength(1)
    expect(toasts[toasts.length - 1].message).toContain('cap (1) reached')
  })
})

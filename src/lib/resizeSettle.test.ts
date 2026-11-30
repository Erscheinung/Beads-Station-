import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ResizeSettler, type Size } from './resizeSettle'

describe('resize settle', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  function setup(initial: Size | null) {
    let current: Size | null = initial
    const send = vi.fn((_size: Size) => true)
    const settler = new ResizeSettler(90, () => current, send)
    return { settler, send, set: (size: Size | null) => { current = size } }
  }

  it('sends only the final size of a drag, measured when it settles', () => {
    const { settler, send, set } = setup({ cols: 100, rows: 30 })
    settler.markSent({ cols: 120, rows: 30 })
    for (const cols of [110, 90, 70]) { set({ cols, rows: 30 }); settler.request(); vi.advanceTimersByTime(30) }
    set({ cols: 64, rows: 30 }) // layout moved again with no further request
    vi.advanceTimersByTime(200)
    expect(send).toHaveBeenCalledTimes(1)
    expect(send).toHaveBeenCalledWith({ cols: 64, rows: 30 })
  })
  it('sends a final size after an intermediate one was already sent', () => {
    const { settler, send, set } = setup({ cols: 80, rows: 24 })
    settler.markSent({ cols: 120, rows: 30 })
    settler.request(); vi.advanceTimersByTime(100)
    set({ cols: 60, rows: 24 }); settler.request(); vi.advanceTimersByTime(100)
    expect(send.mock.calls.map(call => call[0].cols)).toEqual([80, 60])
  })
  it('never sends a collapsed size, and sends once visible again', () => {
    const { settler, send, set } = setup({ cols: 1, rows: 24 })
    settler.markSent({ cols: 120, rows: 30 })
    settler.request(); vi.advanceTimersByTime(100)
    set(null); settler.request(); vi.advanceTimersByTime(100)
    expect(send).not.toHaveBeenCalled()
    set({ cols: 100, rows: 30 }); settler.request(); vi.advanceTimersByTime(100)
    expect(send).toHaveBeenCalledWith({ cols: 100, rows: 30 })
  })
  it('does not resend an unchanged size, and retries when the PTY was not ready', () => {
    const { settler, send, set } = setup({ cols: 100, rows: 30 })
    settler.markSent({ cols: 100, rows: 30 })
    settler.flush()
    expect(send).not.toHaveBeenCalled()
    send.mockReturnValueOnce(false)
    set({ cols: 90, rows: 30 })
    settler.flush(); settler.flush()
    expect(send).toHaveBeenCalledTimes(2)
  })
})

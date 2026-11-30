import { describe, expect, it } from 'vitest'
import { BUSY_MIN_MS, QuietWorkTracker, RESIZE_REDRAW_MS } from './quietWork'

/** Output every second from `start` for `ms`, as a long agent turn would. */
function work(tracker: QuietWorkTracker, start: number, ms: number) {
  for (let t = start; t <= start + ms; t += 1000) tracker.noteOutput(t)
  return start + ms
}

describe('quiet after work', () => {
  it('announces once after typing, sustained output and silence', () => {
    const tracker = new QuietWorkTracker()
    tracker.noteUserInput(0)
    work(tracker, 1000, BUSY_MIN_MS + 1000)
    expect(tracker.finish(true)).toBe(true)
  })
  it('does not announce twice for one piece of typing', () => {
    const tracker = new QuietWorkTracker()
    tracker.noteUserInput(0)
    work(tracker, 1000, BUSY_MIN_MS + 1000)
    expect(tracker.finish(true)).toBe(true)
    work(tracker, 20_000, BUSY_MIN_MS + 1000)
    expect(tracker.finish(true)).toBe(false)
  })
  it('stays silent when output arrives without any typing (a redraw, a log)', () => {
    const tracker = new QuietWorkTracker()
    work(tracker, 1000, BUSY_MIN_MS + 1000)
    expect(tracker.finish(true)).toBe(false)
  })
  it('stays silent once the program reports exactly (hooks, OSC 777)', () => {
    const tracker = new QuietWorkTracker()
    tracker.selfReporting = true
    tracker.noteUserInput(0)
    work(tracker, 1000, BUSY_MIN_MS + 1000)
    expect(tracker.finish(true)).toBe(false)
  })
  it('does not count the reprint after a resize as work', () => {
    const tracker = new QuietWorkTracker()
    tracker.noteUserInput(0)
    tracker.noteResize(1000)
    expect(tracker.noteOutput(1000 + RESIZE_REDRAW_MS - 1)).toBe(false)
    expect(tracker.noteOutput(1000 + RESIZE_REDRAW_MS)).toBe(true)
  })
  it('does not count echo of a keystroke, nor a focus report as typing', () => {
    const tracker = new QuietWorkTracker()
    tracker.noteSent(0) // a focus report: sent, but not the user typing
    expect(tracker.noteOutput(500)).toBe(false) // no typing yet
    tracker.noteUserInput(1000)
    expect(tracker.noteOutput(1100)).toBe(false) // echo
  })
  it('is silent when the pane is not running', () => {
    const tracker = new QuietWorkTracker()
    tracker.noteUserInput(0)
    work(tracker, 1000, BUSY_MIN_MS + 1000)
    expect(tracker.finish(false)).toBe(false)
  })
  it('ignores a short burst', () => {
    const tracker = new QuietWorkTracker()
    tracker.noteUserInput(0)
    work(tracker, 1000, 1000)
    expect(tracker.finish(true)).toBe(false)
  })
})

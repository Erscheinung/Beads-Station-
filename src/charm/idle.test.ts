import { describe, expect, it } from 'vitest'
import { createIdle, dismissesIdle, idleActivity, idleTick, nextIdleCheck, pickRegion, setThreshold } from './idle'

const free = { busy: false, modalOpen: false, hidden: false }
const MIN = 60_000

describe('idle timer', () => {
  it('shows after the threshold and not before', () => {
    const s = createIdle(0, 10 * MIN)
    expect(idleTick(s, 10 * MIN - 1, free).showing).toBe(false)
    expect(idleTick(s, 10 * MIN, free).showing).toBe(true)
  })
  it('activity restarts the wait', () => {
    let s = createIdle(0, 10 * MIN)
    s = idleActivity(s, 9 * MIN).state
    expect(idleTick(s, 10 * MIN, free).showing).toBe(false)
    expect(idleTick(s, 19 * MIN, free).showing).toBe(true)
  })
  it('does not show while an agent works, a dialog is open or the page is hidden', () => {
    const s = createIdle(0, MIN)
    for (const block of [{ busy: true }, { modalOpen: true }, { hidden: true }]) expect(idleTick(s, 5 * MIN, { ...free, ...block }).showing).toBe(false)
  })
  it('gets out of the way when work starts while showing', () => {
    const shown = idleTick(createIdle(0, MIN), MIN, free)
    expect(shown.showing).toBe(true)
    const next = idleTick(shown, MIN + 5000, { ...free, busy: true })
    expect(next.showing).toBe(false)
    expect(next.lastActivityAt).toBe(MIN + 5000)
  })
  it('dismisses on activity and reports it', () => {
    const shown = idleTick(createIdle(0, MIN), MIN, free)
    const result = idleActivity(shown, MIN + 10)
    expect(result.dismissed).toBe(true)
    expect(result.state.showing).toBe(false)
    expect(idleActivity(result.state, MIN + 20).dismissed).toBe(false)
  })
  it('schedules one check at the due time, or later when blocked, or none while showing', () => {
    const s = createIdle(1000, MIN)
    expect(nextIdleCheck(s, 2000, free)).toBe(1000 + MIN)
    expect(nextIdleCheck(s, 2000, { ...free, busy: true })).toBe(1000 + MIN + 5000)
    expect(nextIdleCheck(idleTick(s, 1000 + MIN, free), 1000 + MIN, free)).toBe(null)
  })
  it('follows a changed threshold without forgetting activity', () => {
    const s = setThreshold(createIdle(0, 10 * MIN), 2 * MIN)
    expect(idleTick(s, 2 * MIN, free).showing).toBe(true)
  })
  it('key and pointer use dismiss; tiny mouse jitter does not', () => {
    expect(dismissesIdle('keydown')).toBe(true)
    expect(dismissesIdle('pointerdown')).toBe(true)
    expect(dismissesIdle('pointermove', 1)).toBe(false)
    expect(dismissesIdle('pointermove', 8)).toBe(true)
    expect(dismissesIdle('focus')).toBe(false)
  })
})

describe('idle scene area', () => {
  const win = { width: 1400, height: 900 }
  const focusedLeft = { left: 0, top: 40, width: 600, height: 820 }
  const rightPane = { left: 601, top: 40, width: 799, height: 820 }

  it('full window ignores panes entirely', () => {
    expect(pickRegion('full', win, focusedLeft, [rightPane])).toBeNull()
  })
  it('with no focused pane the whole window is free', () => {
    expect(pickRegion('empty', win, null, [])).toBeNull()
  })
  it('uses the biggest free band beside the focused pane, never overlapping it', () => {
    const focused = { left: 100, top: 60, width: 500, height: 700 }
    const region = pickRegion('empty', win, focused, [])
    expect(region).not.toBe('none')
    expect(region).not.toBeNull()
    const r = region as { left: number; top: number; width: number; height: number }
    const overlaps = r.left < focused.left + focused.width && r.left + r.width > focused.left && r.top < focused.top + focused.height && r.top + r.height > focused.top
    expect(overlaps).toBe(false)
    expect(r.width).toBe(800)
  })
  it('falls back to the biggest unfocused pane when nothing is free', () => {
    expect(pickRegion('empty', win, { left: 0, top: 0, width: 1400, height: 900 }, [{ left: 0, top: 0, width: 300, height: 400 }, { left: 0, top: 0, width: 700, height: 500 }])).toEqual({ left: 0, top: 0, width: 700, height: 500 })
  })
  it('draws nothing when the focused pane is alone and fills the window', () => {
    expect(pickRegion('empty', win, { left: 0, top: 0, width: 1400, height: 900 }, [])).toBe('none')
  })
  it('ignores bands too small to be worth it', () => {
    expect(pickRegion('empty', win, { left: 0, top: 30, width: 1400, height: 840 }, [])).toBe('none')
  })
})

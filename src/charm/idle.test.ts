import { describe, expect, it } from 'vitest'
import { createIdle, dismissesIdle, idleActivity, idleTick, nextIdleCheck, setThreshold } from './idle'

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

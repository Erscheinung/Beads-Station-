import { describe, expect, it } from 'vitest'
import { countdown, deriveMascot, faceAtStep, limitedWindow, type MascotInput } from './mascot'

const base: MascotInput = { hasAgent: true, lastOutputAt: 0, lastInputAt: 0, event: null, usage: null, now: 100_000, wallNow: 1_700_000_000_000 }
const mood = (patch: Partial<MascotInput>) => deriveMascot({ ...base, ...patch })

describe('mascot mood', () => {
  it('is idle with no activity', () => {
    expect(mood({}).face).toBe('(-.-)')
    expect(mood({ hasAgent: false }).tip).toMatch(/No agent/)
  })
  it('works while an agent prints, and stops when output stops', () => {
    expect(mood({ lastOutputAt: 99_000 }).mood).toBe('working')
    expect(mood({ lastOutputAt: 90_000 }).mood).toBe('idle')
  })
  it('does not call a plain shell working', () => {
    expect(mood({ hasAgent: false, lastOutputAt: 99_900 }).mood).toBe('idle')
  })
  it('animates working with two or three ASCII frames', () => {
    const view = mood({ lastOutputAt: 99_900 })
    const faces = new Set([0, 1, 2, 3].map(step => faceAtStep(view, step)))
    expect(faces.size).toBeGreaterThanOrEqual(2)
    for (const face of faces) expect(face).toMatch(/^[\x20-\x7e]+$/)
  })
  it('shows waiting, done and error from pane events', () => {
    const at = base.wallNow - 5000
    expect(mood({ event: { paneId: 'p', kind: 'waiting', at } }).face).toBe('(o.o)?')
    expect(mood({ event: { paneId: 'p', kind: 'done', at } }).face).toBe('(^.^)')
    expect(mood({ event: { paneId: 'p', kind: 'error', at } }).face).toBe('(x.x)')
  })
  it('lets the user answer: input after the event clears it', () => {
    const at = base.wallNow - 5000 // happened at perf 95_000
    expect(mood({ event: { paneId: 'p', kind: 'waiting', at }, lastInputAt: 99_000 }).mood).toBe('idle')
    expect(mood({ event: { paneId: 'p', kind: 'waiting', at }, lastInputAt: 90_000 }).mood).toBe('waiting')
  })
  it('lets done and error fade', () => {
    expect(mood({ event: { paneId: 'p', kind: 'done', at: base.wallNow - 60_000 } }).mood).toBe('idle')
    expect(mood({ event: { paneId: 'p', kind: 'error', at: base.wallNow - 120_000 } }).mood).toBe('idle')
  })
  it('sleeps with a countdown while rate limited, and wakes at the reset', () => {
    const resetsAt = base.wallNow / 1000 + 3 * 3600 + 25 * 60
    const usage = { fiveHour: { usedPercent: 100, windowMinutes: 300, resetsAt }, weekly: null }
    const view = mood({ usage })
    expect(view.mood).toBe('asleep')
    expect(view.face).toBe('(-.-)zZ 3h 25m')
    expect(mood({ usage: { fiveHour: { usedPercent: 100, windowMinutes: 300, resetsAt: base.wallNow / 1000 - 1 }, weekly: null } }).mood).toBe('idle')
    expect(mood({ usage: { fiveHour: { usedPercent: 80, windowMinutes: 300, resetsAt }, weekly: null } }).mood).toBe('idle')
  })
  it('limit beats everything else', () => {
    const usage = { fiveHour: { usedPercent: 100, windowMinutes: 300, resetsAt: base.wallNow / 1000 + 600 }, weekly: null }
    expect(mood({ usage, lastOutputAt: 99_900 }).mood).toBe('asleep')
  })
  it('formats countdowns', () => {
    expect(countdown(45)).toBe('45s')
    expect(countdown(600)).toBe('10m')
    expect(countdown(7500)).toBe('2h 05m')
    expect(limitedWindow(null, 0)).toBe(null)
  })
})

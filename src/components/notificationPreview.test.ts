import { describe, expect, it } from 'vitest'
import { screenPreview } from './notificationPreview'
import { notificationTone } from '../state/paneNotifications'
import { meterView } from './usageCardLogic'

describe('inbox preview', () => {
  it('shows the question, not the prompt box around it', () => {
    expect(screenPreview('Do you want to edit src/a.ts?\n  1. Yes\n  2. No\n╭──────╮\n│ >    │\n╰──────╯\n  ? for shortcuts        esc to cancel\n')).toEqual(['Do you want to edit src/a.ts?', '1. Yes', '2. No'])
  })
  it('tells a question from a result and from a failure', () => {
    expect(notificationTone({ source: 'osc', message: 'Claude Code: Waiting for your input' })).toBe('asks')
    expect(notificationTone({ source: 'command', message: 'Finished in 40s' })).toBe('done')
    expect(notificationTone({ source: 'command', message: 'Exited 2 after 1m' })).toBe('failed')
    expect(notificationTone({ source: 'agent', message: 'Agent reported an error' })).toBe('failed')
  })
})

describe('usage card numbers', () => {
  const now = 1_000_000
  const fiveHours = (usedPercent: number, minutesLeft: number) => ({ usedPercent, windowMinutes: 300, resetsAt: now + minutesLeft * 60 })
  it('says what is left, and when it runs out only if that is before the reset', () => {
    // 100 of 300 minutes gone with 50% used: the other half lasts 100 minutes, the window 200.
    expect(meterView('Session', fiveHours(50, 200), now)).toMatchObject({ left: 50, even: 67, note: 'At this pace it runs out in 2 h', tone: 'ok' })
    expect(meterView('Session', fiveHours(20, 200), now).note).toBeNull()
    expect(meterView('Session', fiveHours(97, 10), now).tone).toBe('out')
  })
  it('never shows an old percentage for a window that has reset', () => {
    expect(meterView('Session', fiveHours(97, -1), now).left).toBeNull()
  })
})

import { describe, expect, it } from 'vitest'
import { charmEnabled, DEFAULT_CHARM, normalizeCharm } from './charmPreferences'

describe('charm preferences', () => {
  it('defaults: cat, mascot and idle scenes on, master off', () => {
    expect(normalizeCharm(undefined)).toEqual(DEFAULT_CHARM)
    expect(DEFAULT_CHARM).toMatchObject({ cat: true, mascot: true, idle: true, reduceAll: false, idleMinutes: 10 })
  })
  it('clamps and sanitizes stored values', () => {
    expect(normalizeCharm({ idleMinutes: 9999, scene: 'nope', cat: false }).idleMinutes).toBe(120)
    expect(normalizeCharm({ idleMinutes: -4 }).idleMinutes).toBe(1)
    expect(normalizeCharm({ scene: 'rain' }).scene).toBe('rain')
    expect(normalizeCharm({ scene: 'nope' }).scene).toBe('rotate')
    expect(normalizeCharm({ cat: false }).cat).toBe(false)
  })
  it('the master switch turns every feature off', () => {
    const off = { ...DEFAULT_CHARM, reduceAll: true }
    expect(charmEnabled('cat', off)).toBe(false)
    expect(charmEnabled('mascot', off)).toBe(false)
    expect(charmEnabled('idle', off)).toBe(false)
    expect(charmEnabled('idle', { ...DEFAULT_CHARM, idle: false })).toBe(false)
  })
  it('reduced motion drops the moving pieces but keeps the static face', () => {
    const original = window.matchMedia
    window.matchMedia = ((query: string) => ({ matches: query.includes('reduce'), media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
    try {
      expect(charmEnabled('cat', DEFAULT_CHARM)).toBe(false)
      expect(charmEnabled('idle', DEFAULT_CHARM)).toBe(false)
      expect(charmEnabled('mascot', DEFAULT_CHARM)).toBe(true)
    } finally { window.matchMedia = original }
  })
})

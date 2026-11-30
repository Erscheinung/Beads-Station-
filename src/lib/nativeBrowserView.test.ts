import { describe, expect, it, vi } from 'vitest'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn() }))

import { sameRect, visibleRect } from './nativeBrowserView'

const viewport = { width: 1400, height: 900 }

describe('visibleRect', () => {
  it('rounds an on-screen hole to whole points', () => {
    expect(visibleRect({ x: 10.4, y: 20.6, width: 300.2, height: 199.5 }, viewport)).toEqual({ x: 10, y: 21, width: 300, height: 200 })
  })
  it('treats collapsed or off-screen holes as not visible', () => {
    expect(visibleRect(null, viewport)).toBeNull()
    expect(visibleRect({ x: 0, y: 0, width: 0, height: 400 }, viewport)).toBeNull()
    expect(visibleRect({ x: 1500, y: 0, width: 300, height: 300 }, viewport)).toBeNull()
    expect(visibleRect({ x: -400, y: 0, width: 300, height: 300 }, viewport)).toBeNull()
  })
})

describe('sameRect', () => {
  it('compares by value and never matches null', () => {
    expect(sameRect({ x: 1, y: 2, width: 3, height: 4 }, { x: 1, y: 2, width: 3, height: 4 })).toBe(true)
    expect(sameRect({ x: 1, y: 2, width: 3, height: 4 }, { x: 1, y: 2, width: 3, height: 5 })).toBe(false)
    expect(sameRect(null, null)).toBe(false)
  })
})

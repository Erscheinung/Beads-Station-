import { describe, expect, it, vi } from 'vitest'

vi.mock('@tauri-apps/api/webview', () => ({ getCurrentWebview: () => ({}) }))
vi.mock('./terminalSessions', () => ({ terminalSessionForNode: () => null }))

import { dropPoint, routeDrop } from './fileDrop'

describe('drop position', () => {
  it('is already in points on macOS, so the right-hand pane stays on the right', () => {
    expect(dropPoint({ x: 1200, y: 300 }, 2, true)).toEqual({ x: 1200, y: 300 })
  })
  it('is scaled elsewhere', () => {
    expect(dropPoint({ x: 1200, y: 300 }, 2, false)).toEqual({ x: 600, y: 150 })
  })
})

describe('drop routing', () => {
  it('pastes on a pane, and brings a folder in only with Option held', () => {
    expect(routeDrop('pane', false, true)).toBe('paste')
    expect(routeDrop('pane', true, true)).toBe('folder')
    expect(routeDrop('pane', true, false)).toBe('paste')
  })
  it('opens a split for a folder on the chrome and ignores plain files there', () => {
    expect(routeDrop('other', false, true)).toBe('folder')
    expect(routeDrop('other', false, false)).toBe('ignore')
  })
  it('leaves areas with their own drop target alone', () => {
    expect(routeDrop('own-target', false, true)).toBe('ignore')
  })
})

describe('drop zones on a pane (Code-d2o.2)', () => {
  it('splits the pane into a paste half and an open half', async () => {
    const { dropZoneAt } = await import('./fileDrop')
    const rect = { left: 100, width: 400 }
    expect(dropZoneAt(rect, 120)).toBe('paste')
    expect(dropZoneAt(rect, 299)).toBe('paste')
    expect(dropZoneAt(rect, 300)).toBe('open')
    expect(dropZoneAt(rect, 480)).toBe('open')
  })
  it('opens a terminal for a folder dropped in the open zone, without Option', () => {
    expect(routeDrop('pane', false, true, 'open')).toBe('folder')
    expect(routeDrop('pane', false, true, 'paste')).toBe('paste')
  })
  it('Option still forces open, and plain files always paste', () => {
    expect(routeDrop('pane', true, true, 'paste')).toBe('folder')
    expect(routeDrop('pane', false, false, 'open')).toBe('paste')
    expect(routeDrop('pane', true, false, 'open')).toBe('paste')
  })
})

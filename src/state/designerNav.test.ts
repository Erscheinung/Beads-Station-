import { afterEach, describe, expect, it, vi } from 'vitest'

afterEach(() => { localStorage.clear(); vi.resetModules() })

describe('designerNav and the Local Qwen tab', () => {
  it('never restores the Local Qwen tab on launch (it would load a page without a click)', async () => {
    localStorage.setItem('beads-station.designer-view.v2', 'qwen')
    vi.resetModules()
    const nav = await import('./designerNav')
    expect(nav.getDesignerView()).toBe('desk')
  })

  it('does not remember the Local Qwen tab, so the previous view comes back', async () => {
    vi.resetModules()
    const nav = await import('./designerNav')
    nav.setDesignerView('history')
    nav.setDesignerView('qwen')
    expect(nav.getDesignerView()).toBe('qwen')
    expect(localStorage.getItem('beads-station.designer-view.v2')).toBe('history')
  })

  it('lists the Local Qwen tab only when asked to', async () => {
    const nav = await import('./designerNav')
    expect(nav.visibleDesignerViews(false).map(view => view.id)).not.toContain('qwen')
    expect(nav.visibleDesignerViews(true).map(view => view.id)).toContain('qwen')
  })
})

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { targetFor } from './CatLayer'

vi.mock('../state/termPanes', async importOriginal => ({ ...await importOriginal<typeof import('../state/termPanes')>(), locatePane: () => ({ tabId: 'tab', active: false }) }))

function box(tag: string, left: number, top: number, width: number, height: number) {
  const node = document.createElement(tag)
  node.getBoundingClientRect = () => new DOMRect(left, top, width, height)
  document.body.append(node)
  return node
}

describe('cat perches', () => {
  beforeEach(() => vi.stubGlobal('CSS', { escape: (s: string) => s }))
  afterEach(() => {
    document.body.replaceChildren()
    vi.unstubAllGlobals()
  })

  it('fits between controls above a split, sits just inside the pane when the gap closes, and on the floor when that is taken too', () => {
    box('div', 0, 100, 200, 300).dataset.paneId = 'waiting'
    box('div', 200, 100, 200, 300).dataset.paneId = 'other'
    box('button', 0, 68, 90, 32)
    box('button', 138, 68, 62, 32)
    expect(targetFor('waiting', 400)).toEqual({ x: 90 / 352, y: window.innerHeight - 126, paneId: 'waiting' })
    box('button', 110, 68, 12, 32)
    // Paws one cat height below the pane's top edge, at its right end.
    expect(targetFor('waiting', 400)).toEqual({ x: 152 / 352, y: window.innerHeight - 126 - 36, paneId: 'waiting' })
    box('button', 0, 104, 200, 32)
    expect(targetFor('waiting', 400).y).toBe(0)
  })

  it('leaves the tab close button free and rejects narrow tabs', () => {
    const tab = box('button', 100, 20, 80, 32)
    tab.dataset.terminalTab = 'tab'
    const close = box('span', 158, 24, 20, 24)
    close.setAttribute('role', 'button')
    tab.append(close)
    expect(targetFor('waiting', 400).x).toBe(110 / 352)
    tab.getBoundingClientRect = () => new DOMRect(100, 20, 46, 32)
    expect(targetFor('waiting', 400).y).toBe(0)
  })
})

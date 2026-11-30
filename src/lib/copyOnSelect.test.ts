import { describe, expect, it, vi } from 'vitest'

vi.mock('./terminalSessions', () => ({ copyText: vi.fn() }))

import { shouldCopySelection } from './copyOnSelect'

function inside(html: string, selector: string): Element {
  const host = document.createElement('div')
  host.innerHTML = html
  return host.querySelector(selector)!
}

describe('shouldCopySelection', () => {
  it('copies page text when the setting is on', () => {
    expect(shouldCopySelection('hello', inside('<article><p>hello</p></article>', 'p'), true)).toBe(true)
  })
  it('does nothing when off or empty', () => {
    expect(shouldCopySelection('hello', null, false)).toBe(false)
    expect(shouldCopySelection('   ', null, true)).toBe(false)
  })
  it('leaves terminals (they copy themselves) and text fields alone', () => {
    expect(shouldCopySelection('x', inside('<div class="xterm"><span>x</span></div>', 'span'), true)).toBe(false)
    expect(shouldCopySelection('x', inside('<label><textarea>x</textarea></label>', 'textarea'), true)).toBe(false)
    expect(shouldCopySelection('x', inside('<div contenteditable="true"><b>x</b></div>', 'b'), true)).toBe(false)
  })
})

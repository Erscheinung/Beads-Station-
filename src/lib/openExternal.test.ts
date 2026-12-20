import { afterEach, describe, expect, it, vi } from 'vitest'
import { installExternalLinkInterceptor, openExternal } from './openExternal'

afterEach(() => { vi.unstubAllGlobals() })

describe('openExternal', () => {
  it('opens http and https outside the app and ignores other schemes', () => {
    const open = vi.fn(() => null)
    vi.stubGlobal('open', open)
    expect(openExternal('https://example.com/a')).toBe(true)
    expect(open).toHaveBeenCalledWith('https://example.com/a', '_blank', 'noopener,noreferrer')
    for (const bad of ['javascript:alert(1)', 'file:///etc/passwd', 'data:text/html,x', 'not a url']) expect(openExternal(bad)).toBe(false)
    expect(open).toHaveBeenCalledTimes(1)
  })

  it('sends a clicked markdown link to the browser instead of navigating the app', () => {
    const open = vi.fn(() => null)
    vi.stubGlobal('open', open)
    const off = installExternalLinkInterceptor(document)
    document.body.innerHTML = '<p><a id="web" href="https://example.com/docs">docs</a><a id="hash" href="#top">top</a></p>'
    const web = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })
    document.getElementById('web')!.dispatchEvent(web)
    expect(web.defaultPrevented).toBe(true)
    expect(open).toHaveBeenCalledWith('https://example.com/docs', '_blank', 'noopener,noreferrer')
    const hash = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })
    document.getElementById('hash')!.dispatchEvent(hash)
    expect(hash.defaultPrevented).toBe(false)
    off()
  })
})

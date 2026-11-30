import { useEffect, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { openUrl } from '@tauri-apps/plugin-opener'
import { normalizeBrowserUrl, setBrowserUrl } from '../state/termPanes'
import { nativeHistory, useNativeBrowserView } from '../lib/nativeBrowserView'
import { useSessionPreferences } from '../state/sessionPreferences'

function hostOf(url: string): string {
  try { return new URL(url).hostname } catch { return 'This site' }
}

function hostAndPort(url: string): string {
  try { return new URL(url).host } catch { return 'that address' }
}

/**
 * The packaged app's own page is served from a secure custom scheme, and
 * WebKit may treat a plain-http frame inside it as mixed content. In the dev
 * server and the test harness the app itself is http, so nothing is blocked.
 */
export function plainHttpInsideSecureApp(url: string, appProtocol = window.location.protocol): boolean {
  return url.startsWith('http://') && appProtocol !== 'http:'
}

/**
 * A web page beside the terminal: a dev server preview, docs, a dashboard.
 * By default the page is a native web view laid over the pane
 * (nativeBrowserView.ts): sites that forbid framing load, plain http dev
 * servers load, and sign-ins persist. When no native view can be made, or the
 * user chose "Frame" in Settings, it is a sandboxed iframe, which cannot touch
 * the app or navigate it away; sites that refuse framing then open in a window.
 */
export function BrowserPane({ paneId, url, active, onClose }: { paneId: string; url: string; active: boolean; onClose?: () => void }) {
  const [address, setAddress] = useState(url)
  const [error, setError] = useState<string | null>(null)
  // Changing the key reloads the frame even when the address is the same.
  const [generation, setGeneration] = useState(0)
  const input = useRef<HTMLInputElement>(null)

  // Why a frame would be empty: the site forbids framing (most public sites),
  // or nothing is answering at that address (a dev server that is not running).
  const [refused, setRefused] = useState(false)
  const [unreachable, setUnreachable] = useState(false)

  useEffect(() => { setAddress(url) }, [url])
  const preferences = useSessionPreferences()
  const native = useNativeBrowserView(paneId, url, generation, preferences.browserEngine !== 'frame', next => setBrowserUrl(paneId, next))
  const isNative = native.state === 'native' || (native.state === 'starting' && !!url)
  useEffect(() => {
    if (isNative) return
    setRefused(false)
    setUnreachable(false)
    if (!url) return
    let cancelled = false
    invoke<{ reachable?: boolean; refusesFraming?: boolean } | null>('browser_probe', { url })
      .then(probe => {
        if (cancelled || !probe) return
        setRefused(probe.refusesFraming === true)
        setUnreachable(probe.reachable === false)
      })
      .catch(() => {})
    return () => { cancelled = true }
  }, [url, generation, isNative])
  useEffect(() => { if (active && !url) input.current?.focus() }, [active, url])

  const go = () => {
    const next = normalizeBrowserUrl(address)
    if (!next) { setError('Enter a web address, for example localhost:3000 or example.com.'); return }
    setError(null)
    setAddress(next)
    setBrowserUrl(paneId, next)
    setGeneration(value => value + 1)
  }
  const openWindow = () => {
    const target = normalizeBrowserUrl(address)
    if (target) void invoke('browser_open_window', { url: target }).catch(failure => setError(String(failure)))
  }
  const openDefault = () => {
    const target = normalizeBrowserUrl(address)
    if (target) void openUrl(target).catch(failure => setError(String(failure)))
  }

  return <div data-browser-pane={paneId} className="bs-browser">
    <form className="bs-browser__bar" onSubmit={event => { event.preventDefault(); go() }}>
      {isNative && <>
        <button type="button" onClick={() => nativeHistory(paneId, false)} title="Back" aria-label="Back"><span className="codicon codicon-arrow-left" aria-hidden /></button>
        <button type="button" onClick={() => nativeHistory(paneId, true)} title="Forward" aria-label="Forward"><span className="codicon codicon-arrow-right" aria-hidden /></button>
      </>}
      <button type="button" disabled={!url} onClick={() => setGeneration(value => value + 1)} title="Reload">Reload</button>
      <input ref={input} aria-label="Address" value={address} onChange={event => setAddress(event.target.value)} placeholder="localhost:3000 or example.com" spellCheck={false} autoCapitalize="off" autoCorrect="off" />
      <button type="submit">Go</button>
      <button type="button" disabled={!address.trim()} onClick={openWindow} title="Open in a separate window. Use this for sign-in pages and sites that show blank here; the window keeps you signed in between launches.">Window</button>
      <button type="button" disabled={!address.trim()} onClick={openDefault} title="Open in your default browser">Default browser</button>
      {onClose && <button type="button" aria-label="Close browser" title="Close this browser pane" onClick={onClose}><span className="codicon codicon-close" aria-hidden /></button>}
    </form>
    {error && <p role="alert" className="bs-browser__note">{error}</p>}
    {isNative
      ? url
        ? <div ref={native.hole} className="bs-browser__frame bs-browser__native" data-testid="browser-native-hole" />
        : <p className="bs-browser__note">Type an address and press Return. Sign-ins are kept between launches.</p>
      : refused
      ? <div className="bs-browser__refused" role="status">
          <strong>{hostOf(url)} does not allow itself to be shown inside another app.</strong>
          <p>Open it in a window that keeps your sign-ins between launches, or in your default browser.</p>
          <div><button type="button" onClick={openWindow}>Open in a window</button> <button type="button" onClick={openDefault}>Default browser</button></div>
        </div>
      : unreachable
      ? <div className="bs-browser__refused" role="status">
          <strong>Nothing is answering at {hostAndPort(url)}.</strong>
          <p>If this is a dev server, start it in a terminal pane, then press Reload. The pane was not able to reach the address at all, so this is not a blocked page.</p>
          <div><button type="button" onClick={() => setGeneration(value => value + 1)}>Reload</button> <button type="button" onClick={openDefault}>Default browser</button></div>
        </div>
      : url
      ? <>
        {plainHttpInsideSecureApp(url) && <p className="bs-browser__note" data-testid="browser-http-note">Still blank? WebKit can refuse a plain http page inside the app. <button type="button" className="bs-browser__inline" onClick={openWindow}>Open it in a window</button></p>}
        <iframe key={generation} title="Web page" src={url} className="bs-browser__frame"
          sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-downloads" referrerPolicy="no-referrer" />
      </>
      : <p className="bs-browser__note">Type an address and press Return. Pages that refuse to be shown inside another app appear blank; open those with Window.</p>}
  </div>
}

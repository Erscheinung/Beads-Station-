// One way to open a web address in the user's default browser.
//
// 0.2.6 bug: terminal links called `window.open()`, which a Tauri webview
// does not hand to the system browser, so clicking a link did nothing. In the
// app we now ask the opener plugin (allowed for http/https by `opener:default`);
// the browser test harness has no Tauri, so it falls back to `window.open`.
//
// TODO(you): if you ever want "open in a specific browser", the opener plugin's
// `openUrl(url, 'Firefox')` takes an app name as its second argument.

import { isOpenableWebUrl } from './terminalLinks'

function inTauri(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

function openInWindow(url: string): void {
  const opened = window.open(url, '_blank', 'noopener,noreferrer')
  if (opened) { try { opened.opener = null } catch { /* cross-origin window */ } }
}

/** Open an http(s) address outside the app. Anything else (javascript:, file:, data:) is ignored. Returns true if it tried. */
export function openExternal(url: string): boolean {
  if (!isOpenableWebUrl(url)) return false
  const target = url.trim()
  if (!inTauri()) { openInWindow(target); return true }
  void import('@tauri-apps/plugin-opener')
    .then(opener => opener.openUrl(target))
    .catch(() => openInWindow(target))
  return true
}

/**
 * Markdown and other rendered text contain ordinary `<a href>` links. Clicked
 * inside the webview they would navigate the app itself away; send http(s)
 * ones to the browser instead. Installed once from main.tsx.
 */
export function installExternalLinkInterceptor(root: Document = document): () => void {
  const onClick = (event: MouseEvent) => {
    if (event.defaultPrevented || event.button !== 0) return
    const anchor = (event.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null
    if (!anchor || anchor.hasAttribute('download') || anchor.dataset.bsInternal !== undefined) return
    const href = anchor.getAttribute('href') ?? ''
    if (!isOpenableWebUrl(href)) return
    event.preventDefault()
    openExternal(href)
  }
  root.addEventListener('click', onClick)
  return () => root.removeEventListener('click', onClick)
}

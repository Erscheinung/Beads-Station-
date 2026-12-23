// The Local Qwen (KC AI) page in an iframe. The iframe exists only while this
// component is mounted; mounting it is always the result of a click (the dock
// or the Designer tab). Messages are accepted only from that iframe's window at
// the configured loopback origin, and every message we send names that exact
// origin as its target (never '*').

import { useEffect, useMemo, useRef, useState } from 'react'
import './LocalQwenDock.css'
import { buildLocalQwenEmbedUrl, useLocalQwenPreferences, validateLoopbackUrl, type LocalQwenLook, type LocalQwenMode, type LocalQwenView } from '../state/localQwen'
import { ProviderMark } from './ProviderMark'

export interface LocalQwenRepoInfo { name?: string; branch?: string; dirty?: boolean }
export interface LocalQwenStatus { ready: boolean; view?: string; repo?: LocalQwenRepoInfo }

export type KcAiMessage =
  | { type: 'ready' }
  | { type: 'view'; view: string }
  | { type: 'repo'; repo: LocalQwenRepoInfo }

const MAX_TEXT = 200
const text = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() ? value.trim().slice(0, MAX_TEXT) : undefined

function repoInfo(value: unknown): LocalQwenRepoInfo {
  const raw = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>
  const info: LocalQwenRepoInfo = {}
  const name = text(raw.name)
  const branch = text(raw.branch)
  if (name) info.name = name
  if (branch) info.branch = branch
  if (typeof raw.dirty === 'boolean') info.dirty = raw.dirty
  return info
}

/**
 * Pure check of one message from the KC AI frame (the window/source check is
 * done by the caller, which owns the iframe). Returns null for anything that is
 * not a version-1 `kc-ai` message from the expected origin.
 */
export function parseKcAiMessage(eventOrigin: string, expectedOrigin: string, data: unknown): KcAiMessage | null {
  if (!expectedOrigin || eventOrigin !== expectedOrigin) return null
  if (!data || typeof data !== 'object') return null
  const message = data as Record<string, unknown>
  if (message.source !== 'kc-ai' || message.v !== 1) return null
  switch (message.type) {
    case 'ready': return { type: 'ready' }
    case 'view': {
      const view = text(message.view)
      return view ? { type: 'view', view } : null
    }
    case 'repo':
      // Either { repo: { name, branch, dirty } } or the same fields at the top level.
      return { type: 'repo', repo: repoInfo(message.repo && typeof message.repo === 'object' ? message.repo : message) }
    default: return null
  }
}

export interface LocalQwenEmbedProps {
  mode: LocalQwenMode
  initialView: LocalQwenView
  repoPath: string
  look: LocalQwenLook
  onStatusChange?: (status: LocalQwenStatus) => void
}

export function LocalQwenEmbed({ mode, initialView, repoPath, look, onStatusChange }: LocalQwenEmbedProps) {
  const prefs = useLocalQwenPreferences()
  const iframeRef = useRef<HTMLIFrameElement | null>(null)
  // The URL carries the starting view and look only; later changes are sent as
  // messages so the page is not reloaded (and its state lost).
  const [startView] = useState(initialView)
  const [startLook] = useState(look)
  const checked = validateLoopbackUrl(prefs.url)
  const expectedOrigin = checked.valid ? checked.origin : ''
  const sameAsApp = expectedOrigin !== '' && typeof window !== 'undefined' && window.location.origin === expectedOrigin
  const embedUrl = useMemo(
    () => (sameAsApp ? null : buildLocalQwenEmbedUrl(prefs.url, { mode, view: startView, look: startLook })),
    [prefs.url, mode, startView, startLook, sameAsApp],
  )

  const latest = useRef({ repoPath, look, onStatusChange })
  latest.current = { repoPath, look, onStatusChange }
  const status = useRef<LocalQwenStatus>({ ready: false })
  const [ready, setReady] = useState(false)

  const post = (message: Record<string, unknown>) => {
    const target = iframeRef.current?.contentWindow
    if (!target || !expectedOrigin) return
    target.postMessage(message, expectedOrigin)
  }

  // A new URL is a new page: wait for its own "ready".
  useEffect(() => {
    const wasKnown = status.current.ready || status.current.view !== undefined || status.current.repo !== undefined
    status.current = { ready: false }
    setReady(false)
    // Drop the previous page's repo/view from the parent (the dock's repo pill).
    if (wasKnown) latest.current.onStatusChange?.(status.current)
  }, [embedUrl])

  useEffect(() => {
    if (!embedUrl || !expectedOrigin) return
    const onMessage = (event: MessageEvent) => {
      const frame = iframeRef.current?.contentWindow
      if (!frame || event.source !== frame) return
      const message = parseKcAiMessage(event.origin, expectedOrigin, event.data)
      if (!message) return
      const { repoPath: path, look: currentLook, onStatusChange: notify } = latest.current
      if (message.type === 'ready') {
        frame.postMessage({ type: 'kc:set-look', look: currentLook }, expectedOrigin)
        if (path) frame.postMessage({ type: 'kc:set-repo', path }, expectedOrigin)
        status.current = { ...status.current, ready: true }
        setReady(true)
      } else if (message.type === 'view') {
        status.current = { ...status.current, view: message.view }
      } else {
        status.current = { ...status.current, repo: message.repo }
      }
      notify?.(status.current)
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [embedUrl, expectedOrigin])

  // Later changes while the page is up. Before "ready" the handshake sends the current values.
  useEffect(() => {
    if (ready && repoPath) post({ type: 'kc:set-repo', path: repoPath })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [repoPath])
  useEffect(() => {
    if (ready) post({ type: 'kc:set-look', look })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [look])

  if (!embedUrl) {
    return <div className="bs-qwen-embed bs-qwen-embed--error" role="alert" data-testid="local-qwen-error">
      <ProviderMark id="qwen" size={22} className="bs-qwen-embed--error__mark" />
      <div className="bs-qwen-embed--error__copy">
        <strong>Local Qwen cannot be shown.</strong>
        <span>{sameAsApp
          ? 'The configured URL is the app’s own address. Point it at your KC AI server instead.'
          : 'The server URL in Settings → Local Qwen (KC AI) must be http://127.0.0.1:<port> or http://localhost:<port>.'}</span>
      </div>
    </div>
  }
  return <iframe
    ref={iframeRef}
    className={`bs-qwen-embed bs-qwen-embed--${mode}`}
    title="Local Qwen (KC AI)"
    src={embedUrl}
    sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-downloads"
    referrerPolicy="no-referrer"
    data-testid="local-qwen-iframe"
  />
}

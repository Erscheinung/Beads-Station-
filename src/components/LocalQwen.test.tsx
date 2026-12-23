import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(() => new Promise<never>(() => {})) }))
vi.mock('../lib/listenerRegistry', () => ({ safeListen: vi.fn(async () => () => {}) }))

import { TopBar } from './TopBar'
import { LocalQwenDock } from './LocalQwenDock'
import { LocalQwenEmbed, parseKcAiMessage } from './LocalQwenEmbed'
import { LocalQwenSettings } from './LocalQwenSettings'
import { __resetLocalQwenForTest, getLocalQwenDockOpen, getLocalQwenPreferences, setLocalQwenDockOpen, setLocalQwenPreferences } from '../state/localQwen'
import { setSkin } from '../state/skin'

const ORIGIN = 'http://127.0.0.1:3090'
const QWEN_BUTTON = 'Toggle Local Qwen (KC AI)'
const frame = () => screen.queryByTitle('Local Qwen (KC AI)') as HTMLIFrameElement | null

function fromFrame(data: unknown, options: { origin?: string; source?: Window | null } = {}) {
  const source = options.source === undefined ? frame()!.contentWindow : options.source
  act(() => { window.dispatchEvent(new MessageEvent('message', { data, origin: options.origin ?? ORIGIN, source })) })
}

beforeEach(() => { setSkin('terminal') })
// Unmount first: resetting the stores while mounted would update React outside act().
afterEach(() => { cleanup(); __resetLocalQwenForTest(); localStorage.clear() })

describe('TopBar Local Qwen entry points', () => {
  it('shows neither the Qwen button nor the Designer tab by default', () => {
    render(<TopBar skin="terminal" />)
    expect(screen.queryByRole('button', { name: QWEN_BUTTON })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Local Qwen' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Session' })).toBeInTheDocument()
  })

  it('shows both when enabled with placement "both"', () => {
    act(() => setLocalQwenPreferences({ enabled: true }))
    render(<TopBar skin="terminal" />)
    const button = screen.getByRole('button', { name: QWEN_BUTTON })
    expect(button).toHaveClass('bs-topbar__launcher', 'bs-topbar__launcher--qwen')
    expect(button.closest('.bs-topbar__launchers')).not.toBeNull()
    expect(screen.getByRole('button', { name: 'Local Qwen' })).toBeInTheDocument()
  })

  it('shows only the button for terminal-shortcut and only the tab for designer-tab', () => {
    act(() => setLocalQwenPreferences({ enabled: true, placement: 'terminal-shortcut' }))
    const { unmount } = render(<TopBar skin="terminal" />)
    expect(screen.getByRole('button', { name: QWEN_BUTTON })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Local Qwen' })).toBeNull()
    unmount()
    act(() => setLocalQwenPreferences({ placement: 'designer-tab' }))
    render(<TopBar skin="terminal" />)
    expect(screen.queryByRole('button', { name: QWEN_BUTTON })).toBeNull()
    expect(screen.getByRole('button', { name: 'Local Qwen' })).toBeInTheDocument()
  })

  it('toggles the dock in the terminal skin and reflects it in aria-pressed', () => {
    act(() => setLocalQwenPreferences({ enabled: true }))
    render(<TopBar skin="terminal" />)
    const button = screen.getByRole('button', { name: QWEN_BUTTON })
    expect(button).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(button)
    expect(getLocalQwenDockOpen()).toBe(true)
    expect(button).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(button)
    expect(getLocalQwenDockOpen()).toBe(false)
  })
})

describe('LocalQwenDock', () => {
  it('renders nothing while disabled, even if asked to open', () => {
    act(() => setLocalQwenDockOpen(true))
    const { container } = render(<LocalQwenDock repoPath="/work/sample-project" />)
    expect(container).toBeEmptyDOMElement()
    expect(document.querySelectorAll('iframe')).toHaveLength(0)
  })

  it('renders nothing while enabled but closed', () => {
    act(() => setLocalQwenPreferences({ enabled: true }))
    const { container } = render(<LocalQwenDock repoPath="/work/sample-project" />)
    expect(container).toBeEmptyDOMElement()
    expect(document.querySelectorAll('iframe')).toHaveLength(0)
  })

  it('mounts the iframe only when opened and removes it when closed', () => {
    act(() => setLocalQwenPreferences({ enabled: true, dockDefaultView: 'jobs' }))
    render(<LocalQwenDock repoPath="/work/sample-project" />)
    act(() => setLocalQwenDockOpen(true))
    expect(document.querySelectorAll('iframe')).toHaveLength(1)
    expect(frame()!.getAttribute('src')).toBe(`${ORIGIN}/desktop?embed=beads-station&mode=dock&view=jobs&look=standard`)
    fireEvent.click(screen.getByRole('button', { name: 'Close Local Qwen' }))
    expect(document.querySelectorAll('iframe')).toHaveLength(0)
  })

  it('unmounts when the integration is turned off while open', () => {
    act(() => setLocalQwenPreferences({ enabled: true }))
    render(<LocalQwenDock repoPath="/work/sample-project" />)
    act(() => setLocalQwenDockOpen(true))
    expect(frame()).not.toBeNull()
    act(() => setLocalQwenPreferences({ enabled: false }))
    expect(frame()).toBeNull()
  })
})

describe('LocalQwenEmbed', () => {
  it('keeps the loopback default when a bad URL is written', () => {
    act(() => setLocalQwenPreferences({ enabled: true, url: 'https://evil.example' }))
    render(<LocalQwenEmbed mode="tab" initialView="overview" repoPath="" look="standard" />)
    expect(frame()!.getAttribute('src')).toBe(`${ORIGIN}/desktop?embed=beads-station&mode=tab&view=overview&look=standard`)
  })

  it("shows an accessible error and no iframe when the URL is the app's own origin", () => {
    // jsdom runs at http://localhost:3000, a valid loopback origin.
    act(() => setLocalQwenPreferences({ enabled: true, url: window.location.origin }))
    render(<LocalQwenEmbed mode="tab" initialView="overview" repoPath="" look="standard" />)
    expect(screen.getByRole('alert')).toHaveTextContent('Local Qwen cannot be shown')
    expect(document.querySelectorAll('iframe')).toHaveLength(0)
  })

  it('ignores the wrong origin, a foreign window and malformed messages', () => {
    act(() => setLocalQwenPreferences({ enabled: true }))
    const onStatusChange = vi.fn()
    render(<LocalQwenEmbed mode="dock" initialView="chat" repoPath="/work/sample-project" look="paper" onStatusChange={onStatusChange} />)
    const post = vi.spyOn(frame()!.contentWindow!, 'postMessage')
    fromFrame({ source: 'kc-ai', v: 1, type: 'ready' }, { origin: 'http://127.0.0.1:9999' })
    fromFrame({ source: 'kc-ai', v: 1, type: 'ready' }, { origin: 'http://evil.example' })
    fromFrame({ source: 'kc-ai', v: 1, type: 'ready' }, { source: window })
    fromFrame({ source: 'other', v: 1, type: 'ready' })
    fromFrame({ source: 'kc-ai', v: 2, type: 'ready' })
    fromFrame('ready')
    expect(post).not.toHaveBeenCalled()
    expect(onStatusChange).not.toHaveBeenCalled()
  })

  it('answers ready with look and repo at the exact origin, then syncs later changes', () => {
    act(() => setLocalQwenPreferences({ enabled: true }))
    const onStatusChange = vi.fn()
    const { rerender } = render(<LocalQwenEmbed mode="dock" initialView="chat" repoPath="/work/a" look="paper" onStatusChange={onStatusChange} />)
    const iframe = frame()!
    const post = vi.spyOn(iframe.contentWindow!, 'postMessage')

    fromFrame({ source: 'kc-ai', v: 1, type: 'ready' })
    expect(post).toHaveBeenNthCalledWith(1, { type: 'kc:set-look', look: 'paper' }, ORIGIN)
    expect(post).toHaveBeenNthCalledWith(2, { type: 'kc:set-repo', path: '/work/a' }, ORIGIN)
    expect(post.mock.calls.every(call => (call as unknown[])[1] === ORIGIN)).toBe(true)
    expect(onStatusChange).toHaveBeenLastCalledWith({ ready: true })

    post.mockClear()
    rerender(<LocalQwenEmbed mode="dock" initialView="chat" repoPath="/work/b" look="paper" onStatusChange={onStatusChange} />)
    expect(post).toHaveBeenCalledWith({ type: 'kc:set-repo', path: '/work/b' }, ORIGIN)
    rerender(<LocalQwenEmbed mode="dock" initialView="chat" repoPath="/work/b" look="standard" onStatusChange={onStatusChange} />)
    expect(post).toHaveBeenCalledWith({ type: 'kc:set-look', look: 'standard' }, ORIGIN)
    expect(post).toHaveBeenCalledTimes(2)
    // A look change is a message, not a reload.
    expect(frame()).toBe(iframe)
    expect(iframe.getAttribute('src')).toContain('look=paper')

    fromFrame({ source: 'kc-ai', v: 1, type: 'view', view: 'jobs' })
    expect(onStatusChange).toHaveBeenLastCalledWith({ ready: true, view: 'jobs' })
    fromFrame({ source: 'kc-ai', v: 1, type: 'repo', repo: { name: 'sample-project', branch: 'main', dirty: true } })
    expect(onStatusChange).toHaveBeenLastCalledWith({ ready: true, view: 'jobs', repo: { name: 'sample-project', branch: 'main', dirty: true } })
  })

  it('does not post repo or look changes before the page is ready', () => {
    act(() => setLocalQwenPreferences({ enabled: true }))
    const { rerender } = render(<LocalQwenEmbed mode="tab" initialView="overview" repoPath="/work/a" look="standard" />)
    const post = vi.spyOn(frame()!.contentWindow!, 'postMessage')
    rerender(<LocalQwenEmbed mode="tab" initialView="overview" repoPath="/work/b" look="paper" />)
    expect(post).not.toHaveBeenCalled()
    fromFrame({ source: 'kc-ai', v: 1, type: 'ready' })
    expect(post).toHaveBeenCalledWith({ type: 'kc:set-look', look: 'paper' }, ORIGIN)
    expect(post).toHaveBeenCalledWith({ type: 'kc:set-repo', path: '/work/b' }, ORIGIN)
  })
})

describe('LocalQwenSettings URL field', () => {
  it('does not save while typing, and keeps the old URL when left invalid', () => {
    render(<LocalQwenSettings />)
    const input = screen.getByRole('textbox', { name: 'Local server URL' })
    fireEvent.change(input, { target: { value: 'http://127.0.0.1:309' } })
    expect(getLocalQwenPreferences().url).toBe(ORIGIN)
    fireEvent.change(input, { target: { value: 'http://127.0.0.1:' } })
    expect(screen.getByRole('alert')).toHaveTextContent(`Still using ${ORIGIN}`)
    fireEvent.blur(input)
    expect(getLocalQwenPreferences().url).toBe(ORIGIN)
    expect(input).toHaveValue('http://127.0.0.1:')
    expect(screen.getByRole('alert')).toBeInTheDocument()
  })

  it('saves a valid loopback URL on blur or Enter', () => {
    render(<LocalQwenSettings />)
    const input = screen.getByRole('textbox', { name: 'Local server URL' })
    fireEvent.change(input, { target: { value: 'http://localhost:4100/' } })
    fireEvent.blur(input)
    expect(getLocalQwenPreferences().url).toBe('http://localhost:4100')
    expect(input).toHaveValue('http://localhost:4100')
    fireEvent.change(input, { target: { value: 'http://127.0.0.1:5000' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(getLocalQwenPreferences().url).toBe('http://127.0.0.1:5000')
    expect(screen.queryByRole('alert')).toBeNull()
  })
})

describe('parseKcAiMessage', () => {
  it('accepts only version-1 kc-ai messages from the expected origin', () => {
    expect(parseKcAiMessage(ORIGIN, ORIGIN, { source: 'kc-ai', v: 1, type: 'ready' })).toEqual({ type: 'ready' })
    expect(parseKcAiMessage(ORIGIN, ORIGIN, { source: 'kc-ai', v: 1, type: 'view', view: 'chat' })).toEqual({ type: 'view', view: 'chat' })
    expect(parseKcAiMessage(ORIGIN, ORIGIN, { source: 'kc-ai', v: 1, type: 'repo', name: 'x', branch: 'dev' })).toEqual({ type: 'repo', repo: { name: 'x', branch: 'dev' } })
    expect(parseKcAiMessage('http://localhost:3090', ORIGIN, { source: 'kc-ai', v: 1, type: 'ready' })).toBeNull()
    expect(parseKcAiMessage(ORIGIN, '', { source: 'kc-ai', v: 1, type: 'ready' })).toBeNull()
    expect(parseKcAiMessage(ORIGIN, ORIGIN, { source: 'kc-ai', v: '1', type: 'ready' })).toBeNull()
    expect(parseKcAiMessage(ORIGIN, ORIGIN, { source: 'kc-ai', v: 1, type: 'exec' })).toBeNull()
    expect(parseKcAiMessage(ORIGIN, ORIGIN, null)).toBeNull()
  })
})

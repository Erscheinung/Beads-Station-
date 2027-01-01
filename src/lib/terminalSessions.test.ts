import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
const mock = vi.hoisted(() => ({
  invoke: vi.fn(), listen: vi.fn(), released: vi.fn(), write: vi.fn(), refresh: vi.fn(),
  clearTextureAtlas: vi.fn(), disposed: vi.fn(), focus: vi.fn(), fit: vi.fn(),
  scrollToBottom: vi.fn(), scrollToLine: vi.fn(), markerDispose: vi.fn(), paste: vi.fn(),
  onScroll: null as null | (() => void), onWriteParsed: null as null | (() => void), onData: null as null | ((data: string) => void),
  onBell: null as null | (() => void), keyHandler: null as null | ((event: KeyboardEvent) => boolean),
  osc: new Map<number, (data: string) => boolean>(), scrollToTop: vi.fn(), notifyPane: vi.fn(), setPaneAgentCli: vi.fn(), forgetKey: vi.fn(), setPaneAgentSession: vi.fn(), showInBrowserPane: vi.fn(() => true), openUrlInBrowserTab: vi.fn(() => true), spawnFileNavTab: vi.fn(),
  themeListeners: new Set<() => void>(), selection: '', hostKey: null as string | null, pendingWrite: null as null | (() => void),
  scrollLines: vi.fn(), csi: new Map<string, (params: (number | number[])[]) => boolean>(),
  markers: [] as Array<{ line: number; isDisposed: boolean; dispose: () => void; fireDispose: () => void }>,
}))
vi.mock('@tauri-apps/api/core', () => ({ invoke: mock.invoke }))
vi.mock('./listenerRegistry', () => ({ safeListen: mock.listen }))
vi.mock('../state/theme', () => ({ getActivePalette: () => null, resolvePanePalette: (id: string | null) => id === 'pane-own' ? { name: 'pane-own', background: '#fafafa', foreground: '#111111' } : null, subscribeTheme: (listener: () => void) => { mock.themeListeners.add(listener); return () => mock.themeListeners.delete(listener) } }))
vi.mock('../state/paneNotifications', () => ({ notifyPane: mock.notifyPane }))
vi.mock('../state/termPanes', () => ({ forgetPaneHostKey: (...args: unknown[]) => mock.forgetKey(...args), screenBefore: () => null, BEFORE_MARK: '', setPaneAgentCli: mock.setPaneAgentCli, setPaneAgentSession: mock.setPaneAgentSession, isLocalUrl: (url: string) => url.includes('localhost'), showInBrowserPane: mock.showInBrowserPane, openUrlInBrowserTab: mock.openUrlInBrowserTab, spawnFileNavTab: mock.spawnFileNavTab, paneHostKey: () => mock.hostKey, activeTerminalPaneId: () => 'pane' }))
vi.mock('xterm', () => ({ Terminal: class {
  options = {}; cols = 80; rows = 24
  buffer = {
    active: { type: 'normal', viewportY: 0, baseY: 0, cursorY: 0, cursorX: 0, length: 24, getLine: () => ({ translateToString: () => '' }) },
    normal: { type: 'normal', viewportY: 0, baseY: 0, cursorY: 0, cursorX: 0, length: 24 },
    alternate: { type: 'alternate', viewportY: 0, baseY: 0, cursorY: 0, cursorX: 0, length: 24 },
    onBufferChange() { return { dispose() {} } },
  }
  loadAddon() {} registerLinkProvider() { return { dispose() {} } } open() {} focus = mock.focus
  hasSelection() { return mock.selection !== '' }
  getSelection() { return mock.selection }
  attachCustomKeyEventHandler(handler: (event: KeyboardEvent) => boolean) { mock.keyHandler = handler }
  onBell(handler: () => void) { mock.onBell = handler; return { dispose() {} } }
  parser = {
    registerOscHandler(ident: number, handler: (data: string) => boolean) { mock.osc.set(ident, handler); return { dispose() {} } },
    registerCsiHandler(id: { final: string }, handler: (params: (number | number[])[]) => boolean) { mock.csi.set(id.final, handler); return { dispose() {} } },
  }
  modes = { mouseTrackingMode: 'none' }
  scrollLines = mock.scrollLines
  scrollToTop = mock.scrollToTop
  write = mock.write; refresh = mock.refresh; clearTextureAtlas = mock.clearTextureAtlas; dispose = mock.disposed
  onData(handler: (data: string) => void) { mock.onData = handler; return { dispose() {} } }
  onScroll(handler: () => void) { mock.onScroll = handler; return { dispose() {} } }
  onWriteParsed(handler: () => void) { mock.onWriteParsed = handler; return { dispose() {} } }
  scrollToBottom = mock.scrollToBottom
  paste = mock.paste
  scrollToLine = mock.scrollToLine
  registerMarker(offset = 0) {
    const buffer = this.buffer.active
    const handlers: Array<() => void> = []
    const marker = {
      id: 1, line: buffer.baseY + buffer.cursorY + offset, isDisposed: false,
      dispose: () => { mock.markerDispose(); marker.fireDispose() },
      // What xterm does when the marker's line leaves the buffer.
      fireDispose: () => { if (marker.isDisposed) return; marker.isDisposed = true; marker.line = -1; handlers.forEach(handler => handler()) },
      onDispose(handler: () => void) { handlers.push(handler); return { dispose() {} } },
    }
    mock.markers.push(marker)
    return marker
  }
} }))
vi.mock('@xterm/addon-fit', () => ({ FitAddon: class { fit = mock.fit; proposeDimensions = () => ({ cols: 80, rows: 24 }) } }))
vi.mock('@xterm/addon-web-links', () => ({ WebLinksAddon: class {} }))
import { setTerminalAppearance, resetTerminalAppearance } from '../state/terminalAppearance'
import { getPaneUsage } from '../state/paneUsage'
import { anchorAfterMarkerLoss, isTerminalReport, openTerminalLink, pasteHasOwnTarget, disposeTerminalSession, getTerminalSession, oscNotificationText, runInTerminalSession, SgrColorNormalizer, shellQuote, terminalFontStack, terminalSessionForNode, PASTE_FALLBACK_MS, textFromClipboardData, __resetPasteFallbackForTest } from './terminalSessions'

beforeEach(() => {
  vi.clearAllMocks()
  mock.markers = []
  mock.selection = ''
  mock.hostKey = null
  mock.listen.mockResolvedValue(mock.released)
  mock.invoke.mockResolvedValue(7)
})
afterEach(() => { vi.useRealTimers(); disposeTerminalSession('pane'); resetTerminalAppearance(); mock.themeListeners.clear(); document.body.innerHTML = ''; vi.unstubAllGlobals() })

const settle = () => new Promise(resolve => setTimeout(resolve, 5))

function userScroll(session: { element: HTMLElement }) {
  // Whatever moved the buffer before this gesture (output, a resize) has
  // already been reported; xterm fires onScroll for it.
  mock.onScroll?.()
  session.element.dispatchEvent(new WheelEvent('wheel', { deltaY: -120 }))
  mock.onScroll?.()
}

function visibleHost(width = 900, height = 400): HTMLDivElement {
  const host = document.body.appendChild(document.createElement('div'))
  vi.spyOn(host, 'getBoundingClientRect').mockReturnValue({ x: 0, y: 0, top: 0, left: 0, right: width, bottom: height, width, height, toJSON() {} })
  return host
}

describe('terminal session ownership', () => {
  it('reuses one shell and screen after detaching and reattaching the view', async () => {
    const spawned = vi.fn()
    const firstHost = document.body.appendChild(document.createElement('div'))
    const session = getTerminalSession('pane', '/repo', spawned)
    session.attach(firstHost)
    await session.ready
    session.detach(firstHost)
    expect(session.element.isConnected).toBe(true)
    expect(session.element.parentElement?.dataset.bsTerminalParking).toBe('true')
    const secondHost = document.body.appendChild(document.createElement('div'))
    const reattached = getTerminalSession('pane', '/repo', spawned)
    reattached.attach(secondHost)
    expect(reattached).toBe(session)
    expect(secondHost.firstChild).toBe(session.element)
    expect(mock.invoke.mock.calls.filter(([cmd]) => cmd === 'pty_spawn')).toHaveLength(1)
    expect(mock.listen.mock.invocationCallOrder[1]).toBeLessThan(mock.invoke.mock.invocationCallOrder[0])
    expect(mock.disposed).not.toHaveBeenCalled()
    expect(spawned).toHaveBeenCalledExactlyOnceWith('pane', 7)
    const [channel, onData] = mock.listen.mock.calls[0]
    expect(mock.invoke).toHaveBeenCalledWith('pty_spawn', expect.objectContaining({ eventKey: channel.replace('pty_data:', ''), cols: 80, rows: 24 }))
    onData({ payload: { id: 7, data: 'kept output' } })
    expect(mock.write).toHaveBeenCalledWith('kept output')
    expect(mock.refresh).toHaveBeenCalledWith(0, 23)
  })
  it('repaints the retained screen after the new host has a layout frame', async () => {
    const frames: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      frames.push(callback)
      return frames.length
    })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    const firstHost = document.body.appendChild(document.createElement('div'))
    const session = getTerminalSession('pane', '/repo', vi.fn())
    session.attach(firstHost)
    session.detach(firstHost)
    const secondHost = document.body.appendChild(document.createElement('div'))
    session.attach(secondHost)
    await session.ready
    const repaintBeforeFrames = mock.refresh.mock.calls.length
    while (frames.length) frames.shift()!(0)
    expect(mock.refresh).toHaveBeenCalledTimes(repaintBeforeFrames + 1)
    expect(mock.refresh).toHaveBeenLastCalledWith(0, 23)
  })
  it('reapplies and repaints a detached session when the palette changes', async () => {
    const host = document.body.appendChild(document.createElement('div'))
    const session = getTerminalSession('pane', '/repo', vi.fn())
    session.attach(host)
    await session.ready
    const refreshBefore = mock.refresh.mock.calls.length
    const resizeBefore = mock.invoke.mock.calls.filter(([cmd]) => cmd === 'pty_resize').length

    mock.themeListeners.forEach(listener => listener())

    expect(mock.refresh.mock.calls.length).toBeGreaterThan(refreshBefore)
    expect(mock.invoke.mock.calls.filter(([cmd]) => cmd === 'pty_resize')).toHaveLength(resizeBefore + 1)
    expect(session.terminal.options.theme).toEqual(expect.objectContaining({ background: '#1f2335' }))
  })
  it('draws a pane with its own theme, and returns to the app theme when it follows again', async () => {
    const host = document.body.appendChild(document.createElement('div'))
    const session = getTerminalSession('pane', '/repo', vi.fn())
    session.setPaneTheme('pane-own')
    session.attach(host)
    await session.ready
    expect(session.terminal.options.theme).toEqual(expect.objectContaining({ background: '#fafafa' }))
    // An app theme change re-applies, and the pane keeps its own colours.
    mock.themeListeners.forEach(listener => listener())
    expect(session.terminal.options.theme).toEqual(expect.objectContaining({ background: '#fafafa' }))
    session.setPaneTheme(null)
    expect(session.terminal.options.theme).toEqual(expect.objectContaining({ background: '#1f2335' }))
  })
  it('resizes the native shell when layout changes while spawn is pending', async () => {
    let complete!: (id: number) => void
    mock.invoke.mockImplementation(cmd => cmd === 'pty_spawn' ? new Promise<number>(resolve => { complete = resolve }) : Promise.resolve())
    const session = getTerminalSession('pane', '/repo', vi.fn())
    const host = visibleHost()
    session.attach(host)
    await vi.waitFor(() => expect(complete).toBeTypeOf('function'))
    Object.assign(session.terminal, { cols: 100, rows: 30 })
    session.resize()
    expect(mock.invoke).not.toHaveBeenCalledWith('pty_resize', expect.anything())
    complete(7)
    await session.ready
    expect(mock.invoke).toHaveBeenCalledWith('pty_resize', { id: 7, cols: 100, rows: 30 })
  })
  it('never fits or resizes a detached session against the 1px parking host', async () => {
    const host = visibleHost()
    const session = getTerminalSession('pane', '/repo', vi.fn())
    session.attach(host)
    await session.ready
    session.detach(host)
    mock.fit.mockClear()
    mock.invoke.mockClear()

    setTerminalAppearance({ fontSize: 14 })

    expect(mock.fit).not.toHaveBeenCalled()
    expect(mock.invoke).not.toHaveBeenCalledWith('pty_resize', expect.anything())
    expect(session.element.parentElement?.dataset.bsTerminalParking).toBe('true')
  })
  it('keeps a history reader anchored by buffer identity across a fit', async () => {
    const host = visibleHost()
    const session = getTerminalSession('pane', '/repo', vi.fn())
    session.attach(host)
    await session.ready
    const buffer = session.terminal.buffer.active as unknown as { type: 'normal'; viewportY: number; baseY: number; cursorY: number }
    Object.assign(buffer, { viewportY: 40, baseY: 100, cursorY: 10 })
    userScroll(session)
    mock.fit.mockImplementationOnce(() => {
      Object.assign(buffer, { viewportY: 80, baseY: 120 })
    })

    session.resize(host)

    expect(mock.scrollToLine).toHaveBeenLastCalledWith(40)
    expect(mock.scrollToBottom).not.toHaveBeenCalled()
  })
  it('follows live output conditionally and leaves alternate-screen viewport ownership alone', async () => {
    const host = visibleHost()
    const session = getTerminalSession('pane', '/repo', vi.fn())
    session.attach(host)
    await session.ready
    const terminal = session.terminal as unknown as { buffer: { active: { type: 'normal' | 'alternate'; viewportY: number; baseY: number; cursorY: number } } }
    Object.assign(terminal.buffer.active, { type: 'normal', viewportY: 100, baseY: 100, cursorY: 5 })
    userScroll(session)
    mock.fit.mockImplementationOnce(() => Object.assign(terminal.buffer.active, { viewportY: 100, baseY: 120 }))
    session.resize(host)
    expect(mock.scrollToBottom).toHaveBeenCalledTimes(1)

    terminal.buffer.active = { type: 'alternate', viewportY: 0, baseY: 0, cursorY: 3 }
    mock.scrollToBottom.mockClear()
    mock.scrollToLine.mockClear()
    session.resize(host)
    expect(mock.scrollToBottom).not.toHaveBeenCalled()
    expect(mock.scrollToLine).not.toHaveBeenCalled()
  })
  it('keeps a history reader in place when output (not the user) scrolls to the bottom', async () => {
    const host = visibleHost()
    const session = getTerminalSession('pane', '/repo', vi.fn())
    session.attach(host)
    await session.ready
    const buffer = session.terminal.buffer.active as unknown as { viewportY: number; baseY: number; cursorY: number }
    Object.assign(buffer, { viewportY: 40, baseY: 100, cursorY: 10 })
    userScroll(session)
    vi.spyOn(performance, 'now').mockReturnValue(performance.now() + 5000)

    // A TUI clears scrollback and reprints: xterm reports a scroll that lands
    // on the live bottom without any user gesture.
    Object.assign(buffer, { viewportY: 130, baseY: 130 })
    mock.onScroll?.()
    mock.onWriteParsed?.()

    expect(mock.scrollToBottom).not.toHaveBeenCalled()
    expect(mock.scrollToLine).toHaveBeenLastCalledWith(40)
    expect((await session.snapshot()).viewport.followOutput).toBe(false)
  })
  it('returns to following live output when the user types or scrolls back down', async () => {
    const host = visibleHost()
    const session = getTerminalSession('pane', '/repo', vi.fn())
    session.attach(host)
    await session.ready
    const buffer = session.terminal.buffer.active as unknown as { viewportY: number; baseY: number; cursorY: number }
    Object.assign(buffer, { viewportY: 40, baseY: 100, cursorY: 10 })
    userScroll(session)
    expect((await session.snapshot()).viewport.followOutput).toBe(false)

    // xterm's scrollOnUserInput scrolls to the bottom before onData fires.
    Object.assign(buffer, { viewportY: 100 })
    mock.onData?.('x')
    expect((await session.snapshot()).viewport.followOutput).toBe(true)

    Object.assign(buffer, { viewportY: 40, baseY: 100 })
    userScroll(session)
    Object.assign(buffer, { viewportY: 100, baseY: 100 })
    userScroll(session)
    expect((await session.snapshot()).viewport.followOutput).toBe(true)
  })
  it('does not steal focus from a dialog or another editable', async () => {
    const session = getTerminalSession('pane', '/repo', vi.fn())
    session.attach(visibleHost())
    await session.ready
    const dialog = document.body.appendChild(document.createElement('dialog'))
    dialog.setAttribute('open', '')
    const input = dialog.appendChild(document.createElement('input'))
    input.focus()
    expect(session.focus()).toBe(false)
    dialog.remove()
    const other = document.body.appendChild(document.createElement('input'))
    other.focus()
    expect(session.focus()).toBe(false)
    other.remove()
    document.body.focus()
    expect(session.focus()).toBe(true)
    expect(mock.focus).toHaveBeenCalledTimes(1)
  })
  it('does not spawn if output subscription fails', async () => {
    mock.listen.mockRejectedValueOnce(new Error('listener unavailable'))
    const session = getTerminalSession('pane', '/repo', vi.fn())
    await session.ready
    expect(session.phase).toBe('error')
    expect(mock.invoke).not.toHaveBeenCalled()
  })
  it('kills a pending spawn when its pane is explicitly closed', async () => {
    let complete!: (id: number) => void
    mock.invoke.mockImplementation(cmd => cmd === 'pty_spawn' ? new Promise<number>(resolve => { complete = resolve }) : Promise.resolve())
    const spawned = vi.fn()
    const session = getTerminalSession('pane', '/repo', spawned)
    await vi.waitFor(() => expect(complete).toBeTypeOf('function'))
    disposeTerminalSession('pane')
    complete(9)
    await session.ready
    expect(mock.invoke).toHaveBeenCalledWith('pty_kill', { id: 9 })
    expect(spawned).not.toHaveBeenCalled()
    expect(mock.released).toHaveBeenCalledTimes(2)
  })
  it('does not label a fast-exiting shell as running when spawn resolves later', async () => {
    mock.invoke.mockImplementation(async cmd => {
      if (cmd === 'pty_spawn') mock.listen.mock.calls[1][1]({ payload: { id: 7 } })
      return 7
    })
    const session = getTerminalSession('pane', '/repo', vi.fn())
    await session.ready
    expect(session.phase).toBe('exited')
  })
})

// Code-7xc.5: scroll fights in Gemini (Ink) and plain shells.
describe('history reader against redraws, replies and view moves', () => {
  type Buf = { type: 'normal' | 'alternate'; viewportY: number; baseY: number; cursorY: number }
  async function reading() {
    const host = visibleHost()
    const session = getTerminalSession('pane', '/repo', vi.fn())
    session.attach(host)
    await session.ready
    const buffer = session.terminal.buffer.active as unknown as Buf
    Object.assign(buffer, { viewportY: 40, baseY: 100, cursorY: 10 })
    userScroll(session)
    mock.scrollToBottom.mockClear()
    mock.scrollToLine.mockClear()
    return { session, buffer, host }
  }
  const follows = async (session: { snapshot(): Promise<{ viewport: { followOutput: boolean } }> }) => (await session.snapshot()).viewport.followOutput

  it('tells the terminal answering the program apart from typing', () => {
    for (const reply of ['\x1b[I', '\x1b[O', '\x1b[?1;2c', '\x1b[>0;276;0c', '\x1b[0n', '\x1b[?2004;1$y', '\x1b[8;24;80t', '\x1b]11;rgb:1f1f/2323/3535\x07', '\x1b]10;rgb:c0c0/caca/f5f5\x1b\\', '\x1bP1$r0m\x1b\\', '\x1b[O\x1b[I']) {
      expect(isTerminalReport(reply), JSON.stringify(reply)).toBe(true)
    }
    for (const typed of ['x', '\r', '\x1b', '\x1b[A', '\x1bOA', '\x1b[1;5R', '\x1b[<64;10;5M', '\x1b[200~text\x1b[201~', 'ls\x1b[I']) {
      expect(isTerminalReport(typed), JSON.stringify(typed)).toBe(false)
    }
  })

  it('a focus report or device reply does not pull a reader back to live output', async () => {
    const { session } = await reading()
    mock.onData?.('\x1b[I')
    mock.onData?.('\x1b[?1;2c')
    mock.onWriteParsed?.()
    expect(await follows(session)).toBe(false)
    expect(mock.scrollToBottom).not.toHaveBeenCalled()
    expect(mock.scrollToLine).toHaveBeenLastCalledWith(40)
    // Replies are still delivered to the program.
    await vi.waitFor(() => expect(mock.invoke).toHaveBeenCalledWith('pty_write', { id: 7, data: '\x1b[I' }))
  })

  it('a reply xterm did not scroll to the bottom for (a CPR) leaves the reader in place', async () => {
    const { session } = await reading()
    mock.onData?.('\x1b[1;5R')
    expect(await follows(session)).toBe(false)
  })

  it('a scrollback clear that lands inside the wheel window is output, not the user', async () => {
    const { session, buffer } = await reading()
    // Still inside the 400 ms gesture window: Ink clears scrollback (ESC[3J)
    // and xterm reports a scroll to the new, tiny bottom.
    mock.csi.get('J')?.([3])
    mock.markers[mock.markers.length - 1]?.fireDispose()
    Object.assign(buffer, { viewportY: 0, baseY: 0 })
    mock.onScroll?.()
    expect(await follows(session)).toBe(false)
  })

  it('after a clear and reprint, the reader returns to the same absolute line and re-anchors', async () => {
    const { session, buffer } = await reading()
    vi.spyOn(performance, 'now').mockReturnValue(performance.now() + 5000)
    mock.csi.get('J')?.([3])
    mock.markers[mock.markers.length - 1]?.fireDispose()
    Object.assign(buffer, { viewportY: 0, baseY: 0 })
    mock.onScroll?.()
    // The reprint arrives in a later read: line 40 does not exist yet.
    Object.assign(buffer, { viewportY: 20, baseY: 20 })
    mock.onScroll?.()
    mock.onWriteParsed?.()
    expect(mock.scrollToLine).toHaveBeenLastCalledWith(20)
    expect(mock.scrollToBottom).not.toHaveBeenCalled()
    const markersBefore = mock.markers.length
    Object.assign(buffer, { viewportY: 100, baseY: 100 })
    mock.onScroll?.()
    mock.onWriteParsed?.()
    expect(mock.scrollToLine).toHaveBeenLastCalledWith(40)
    expect(mock.markers.length).toBe(markersBefore + 1)
    expect(await follows(session)).toBe(false)
  })

  it('when scrollback eviction drops the anchored line, the reader stays at the oldest surviving line', async () => {
    await reading()
    vi.spyOn(performance, 'now').mockReturnValue(performance.now() + 5000)
    // No ESC[3J: the marker died because the scrollback limit trimmed it.
    mock.markers[mock.markers.length - 1]?.fireDispose()
    mock.onWriteParsed?.()
    expect(mock.scrollToLine).toHaveBeenLastCalledWith(0)
  })

  it('anchorAfterMarkerLoss waits at the newest line until the old one is back', () => {
    expect(anchorAfterMarkerLoss(40, 10)).toEqual({ line: 10, reanchor: false })
    expect(anchorAfterMarkerLoss(40, 40)).toEqual({ line: 40, reanchor: true })
    expect(anchorAfterMarkerLoss(0, 3000)).toEqual({ line: 0, reanchor: true })
  })

  it('a downward scroll that ends one row short of the bottom follows live output', async () => {
    const { session, buffer } = await reading()
    session.element.dispatchEvent(new WheelEvent('wheel', { deltaY: 120 }))
    Object.assign(buffer, { viewportY: 99 })
    mock.onScroll?.()
    expect(await follows(session)).toBe(true)
    expect(mock.scrollToBottom).toHaveBeenCalled()
  })

  it('an upward scroll to one row above the bottom is still reading', async () => {
    const host = visibleHost()
    const session = getTerminalSession('pane', '/repo', vi.fn())
    session.attach(host)
    await session.ready
    const buffer = session.terminal.buffer.active as unknown as Buf
    Object.assign(buffer, { viewportY: 100, baseY: 100, cursorY: 10 })
    mock.onScroll?.()
    session.element.dispatchEvent(new WheelEvent('wheel', { deltaY: -20 }))
    Object.assign(buffer, { viewportY: 99 })
    mock.onScroll?.()
    expect(await follows(session)).toBe(false)
  })

  it('a wheel down at the end (which xterm reports as no scroll) follows live output', async () => {
    const { session, buffer } = await reading()
    // A stale reader one row above baseY (set outside any gesture); the DOM
    // viewport is already at its end.
    vi.spyOn(performance, 'now').mockReturnValue(performance.now() + 5000)
    Object.assign(buffer, { viewportY: 99 })
    mock.onScroll?.()
    expect(await follows(session)).toBe(false)
    session.element.dispatchEvent(new WheelEvent('wheel', { deltaY: 40 }))
    expect(await follows(session)).toBe(true)
    expect(mock.scrollToBottom).toHaveBeenCalled()
  })

  it('with mouse tracking on, plain wheel stays with the program and Shift+wheel scrolls the normal buffer history', async () => {
    const { session } = await reading()
    const terminal = session.terminal as unknown as { modes: { mouseTrackingMode: string } }
    terminal.modes.mouseTrackingMode = 'vt200'
    // Plain wheel: xterm turns it into mouse reports (fzf --height scrolls its list).
    const plain = new WheelEvent('wheel', { deltaY: -3, deltaMode: 1, cancelable: true })
    session.element.dispatchEvent(plain)
    expect(plain.defaultPrevented).toBe(false)
    expect(mock.scrollLines).not.toHaveBeenCalled()

    const up = new WheelEvent('wheel', { deltaY: -3, deltaMode: 1, shiftKey: true, cancelable: true })
    session.element.dispatchEvent(up)
    expect(up.defaultPrevented).toBe(true)
    expect(mock.scrollLines).toHaveBeenLastCalledWith(-3)
    // macOS reports Shift+wheel as a horizontal delta.
    session.element.dispatchEvent(new WheelEvent('wheel', { deltaX: -2, deltaMode: 1, shiftKey: true, cancelable: true }))
    expect(mock.scrollLines).toHaveBeenLastCalledWith(-2)
    expect((await session.snapshot()).viewport.mouseTracking).toBe('vt200')

    // Shift+wheel down to the end returns to live output.
    session.element.dispatchEvent(new WheelEvent('wheel', { deltaY: 70, deltaMode: 1, shiftKey: true, cancelable: true }))
    expect(await follows(session)).toBe(true)
    expect(mock.scrollToBottom).toHaveBeenCalled()

    // The alternate screen is left alone.
    mock.scrollLines.mockClear()
    ;(session.terminal.buffer as unknown as { active: Buf }).active = { type: 'alternate', viewportY: 0, baseY: 0, cursorY: 0 }
    const alt = new WheelEvent('wheel', { deltaY: -3, deltaMode: 1, shiftKey: true, cancelable: true })
    session.element.dispatchEvent(alt)
    expect(alt.defaultPrevented).toBe(false)
    expect(mock.scrollLines).not.toHaveBeenCalled()
  })

  it('re-syncs the scrollbar after a reattach so a quiet shell is not left at a stale scrollTop', async () => {
    const frames: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { frames.push(callback); return frames.length })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    const { session, host } = await reading()
    while (frames.length) frames.shift()!(0)
    session.detach(host)
    const next = visibleHost()
    mock.scrollLines.mockClear()
    mock.scrollToLine.mockClear()
    session.attach(next)
    while (frames.length) frames.shift()!(0)
    // One line away and back makes xterm rewrite the DOM scrollTop itself.
    expect(mock.scrollLines).toHaveBeenCalledWith(-1)
    expect(mock.scrollToLine).toHaveBeenLastCalledWith(40)
    expect(await follows(session)).toBe(false)
  })
})

describe('Neovim truecolor output', () => {
  it('normalizes colon-form RGB and indexed SGR for xterm 5.3', () => {
    const normalizer = new SgrColorNormalizer()
    expect(normalizer.push('\u001b[38:2:200:211:245mforeground\u001b[48:2:34:36:54mbackground\u001b[0m'))
      .toBe('\u001b[38;2;200;211;245mforeground\u001b[48;2;34;36;54mbackground\u001b[0m')
    expect(normalizer.push('\u001b[38:5:196mred')).toBe('\u001b[38;5;196mred')
  })

  it('keeps an RGB sequence intact when PTY reads split it between bytes', () => {
    const normalizer = new SgrColorNormalizer()
    const chunks = ['\u001b[38:2:200', ':211:245mblue', '\u001b[48:2:34:36', ':54mcanvas']
    expect(chunks.map(chunk => normalizer.push(chunk)).join('') + normalizer.finish())
      .toBe('\u001b[38;2;200;211;245mblue\u001b[48;2;34;36;54mcanvas')
  })

  it('flushes a non-colour incomplete escape sequence verbatim on exit', () => {
    const normalizer = new SgrColorNormalizer()
    expect(normalizer.push('output\u001b[38:2:1')).toBe('output')
    expect(normalizer.finish()).toBe('\u001b[38:2:1')
  })
})

it('updates cursor and bounded scrollback in a detached terminal without respawning the shell', async () => {
  const session = getTerminalSession('pane', '/repo', vi.fn())
  await session.ready
  setTerminalAppearance({ cursorStyle: 'bar', cursorBlink: false, scrollback: 5000 })
  expect(session.terminal.options).toMatchObject({ cursorStyle: 'bar', cursorBlink: false, scrollback: 5000 })
  setTerminalAppearance({ scrollback: Infinity, fontSize: -10 })
  expect(session.terminal.options).toMatchObject({ scrollback: 5000, fontSize: 13 })
  expect(mock.invoke.mock.calls.filter(([cmd]) => cmd === 'pty_spawn')).toHaveLength(1)
  resetTerminalAppearance()
})

describe('dropped file paths', () => {
  it('quotes only paths the shell would split or expand', () => {
    expect(shellQuote('/home/me/src/app.ts')).toBe('/home/me/src/app.ts')
    expect(shellQuote('/home/me/My Files/a b.png')).toBe("'/home/me/My Files/a b.png'")
    expect(shellQuote("/tmp/it's $HOME")).toBe("'/tmp/it'\\''s $HOME'")
  })
  it('pastes quoted paths into the session under the drop point without executing them', async () => {
    const host = visibleHost()
    const session = getTerminalSession('pane', '/repo', vi.fn())
    session.attach(host)
    await session.ready
    const child = session.element.appendChild(document.createElement('canvas'))
    expect(terminalSessionForNode(child)).toBe(session)
    expect(session.pastePaths(['/a/b.txt', '/c d/e.png'])).toBe(true)
    expect(mock.paste).toHaveBeenCalledWith("/a/b.txt '/c d/e.png' ")
    expect(terminalSessionForNode(document.body)).toBeNull()
  })
})

describe('native resize coalescing', () => {
  it('sends one native resize for a burst of layout changes, with the settled size', async () => {
    const host = visibleHost()
    const session = getTerminalSession('pane', '/repo', vi.fn())
    session.attach(host)
    await session.ready
    vi.useFakeTimers()
    mock.invoke.mockClear()
    for (const cols of [90, 95, 101, 110]) {
      Object.assign(session.terminal, { cols, rows: 30 })
      session.resize(host)
    }
    expect(mock.invoke).not.toHaveBeenCalledWith('pty_resize', expect.anything())
    vi.advanceTimersByTime(200)
    expect(mock.invoke.mock.calls.filter(([cmd]) => cmd === 'pty_resize')).toEqual([['pty_resize', { id: 7, cols: 110, rows: 30 }]])
    // Settling back on the size the shell already has sends nothing.
    session.resize(host)
    vi.advanceTimersByTime(200)
    expect(mock.invoke.mock.calls.filter(([cmd]) => cmd === 'pty_resize')).toHaveLength(1)
  })
})

describe('pane notification sources', () => {
  it('reads OSC 9, 99 and 777 notification text and ignores progress reports', () => {
    expect(oscNotificationText(9, 'Build finished')).toBe('Build finished')
    expect(oscNotificationText(9, '4;1;50')).toBeNull()
    expect(oscNotificationText(777, 'notify;Claude Code;Waiting for your input')).toBe('Claude Code: Waiting for your input')
    expect(oscNotificationText(777, 'precmd;x')).toBeNull()
    expect(oscNotificationText(99, 'i=1:d=0;Tests passed')).toBe('Tests passed')
    expect(oscNotificationText(99, 'i=1:p=body;All green')).toBe('All green')
    expect(oscNotificationText(99, 'i=1:p=close;')).toBeNull()
  })
  it('notifies its pane on a bell or an OSC notification', async () => {
    const session = getTerminalSession('pane', '/repo', vi.fn())
    await session.ready
    mock.onBell?.()
    expect(mock.notifyPane).toHaveBeenLastCalledWith('pane', 'bell')
    expect(mock.osc.get(9)?.('Deploy done')).toBe(true)
    expect(mock.notifyPane).toHaveBeenLastCalledWith('pane', 'osc', 'Deploy done')
    expect(mock.osc.get(9)?.('4;0')).toBe(false)
    expect(mock.notifyPane).toHaveBeenCalledTimes(2)
  })
  it('reports sustained output that goes quiet, but not a short burst or typing echo', async () => {
    let now = 10_000
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    vi.useFakeTimers()
    const session = getTerminalSession('pane', '/repo', vi.fn())
    await session.ready
    const output = mock.listen.mock.calls[0][1] as (event: { payload: { id: number; data: string } }) => void
    const emit = (advance: number) => { now += advance; vi.advanceTimersByTime(advance); output({ payload: { id: 7, data: 'x' } }) }

    // A two-second burst is not "work".
    emit(0); emit(1000); emit(1000)
    now += 4000; vi.advanceTimersByTime(4000)
    expect(mock.notifyPane).not.toHaveBeenCalled()

    // Echo of the user's own typing is ignored however long it lasts.
    for (let index = 0; index < 8; index += 1) { mock.onData?.('a'); emit(100); now += 900; vi.advanceTimersByTime(900) }
    now += 4000; vi.advanceTimersByTime(4000)
    expect(mock.notifyPane).not.toHaveBeenCalled()

    // Five seconds of continuous output followed by silence is.
    emit(0); for (let index = 0; index < 5; index += 1) emit(1000)
    now += 2000; vi.advanceTimersByTime(2000)
    expect(mock.notifyPane).not.toHaveBeenCalled()
    now += 1500; vi.advanceTimersByTime(1500)
    expect(mock.notifyPane).toHaveBeenCalledExactlyOnceWith('pane', 'quiet')
  })
})

describe('terminal keys and fonts', () => {
  const press = (init: KeyboardEventInit) => new KeyboardEvent('keydown', { cancelable: true, ...init })
  it('sends macOS editing chords once, on keydown, and lets the setting turn them off', async () => {
    const session = getTerminalSession('pane', '/repo', vi.fn())
    await session.ready
    mock.invoke.mockClear()
    const event = press({ key: 'ArrowLeft', metaKey: true })
    expect(mock.keyHandler?.(event)).toBe(false)
    expect(event.defaultPrevented).toBe(true)
    expect(mock.keyHandler?.(new KeyboardEvent('keyup', { key: 'ArrowLeft', metaKey: true }))).toBe(false)
    await vi.waitFor(() => expect(mock.invoke.mock.calls.filter(([cmd]) => cmd === 'pty_write')).toEqual([['pty_write', { id: 7, data: '\u0001' }]]))

    expect(mock.keyHandler?.(press({ key: 'ArrowUp', metaKey: true }))).toBe(false)
    expect(mock.scrollToTop).toHaveBeenCalledTimes(1)
    expect(mock.keyHandler?.(press({ key: 'a' }))).toBe(true)

    setTerminalAppearance({ macEditingKeys: false })
    expect(mock.keyHandler?.(press({ key: 'ArrowLeft', metaKey: true }))).toBe(true)
  })
  it('keeps app shortcuts ahead of terminal chords', async () => {
    const session = getTerminalSession('pane', '/repo', vi.fn())
    await session.ready
    mock.invoke.mockClear()
    // Mod+Shift+ArrowLeft is "Focus terminal pane left".
    expect(mock.keyHandler?.(press({ key: 'ArrowLeft', metaKey: true, shiftKey: true }))).toBe(false)
    expect(mock.invoke).not.toHaveBeenCalledWith('pty_write', expect.anything())
  })
  it('puts the bundled Nerd Font behind every terminal font choice', async () => {
    expect(terminalFontStack('Menlo')).toBe("Menlo, 'JetBrainsMono Nerd Font', monospace")
    const session = getTerminalSession('pane', '/repo', vi.fn())
    await session.ready
    expect(session.terminal.options.fontFamily).toBe("'JetBrains Mono', 'JetBrainsMono Nerd Font', monospace")
    setTerminalAppearance({ fontFamily: 'monospace' })
    expect(session.terminal.options.fontFamily).toBe("monospace, 'JetBrainsMono Nerd Font', monospace")
  })
})

describe('terminal copy', () => {
  function clipboard() {
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText }, platform: navigator.platform })
    return writeText
  }
  function drag(session: { element: HTMLElement }) {
    session.element.dispatchEvent(new Event('pointerdown'))
    window.dispatchEvent(new Event('pointerup'))
  }

  it('copies a finished mouse selection, and only when the setting is on', () => {
    const writeText = clipboard()
    const session = getTerminalSession('pane', '/tmp', vi.fn())
    drag(session)
    expect(writeText).not.toHaveBeenCalled()

    mock.selection = 'git status'
    drag(session)
    expect(writeText).toHaveBeenCalledWith('git status')

    setTerminalAppearance({ copyOnSelect: false })
    drag(session)
    expect(writeText).toHaveBeenCalledTimes(1)
  })

  it('copies the selection on Cmd+C and leaves Cmd+C alone without one', () => {
    const writeText = clipboard()
    getTerminalSession('pane', '/tmp', vi.fn())
    const copy = () => mock.keyHandler!(new KeyboardEvent('keydown', { key: 'c', metaKey: true }))
    expect(copy()).toBe(true)
    expect(writeText).not.toHaveBeenCalled()
    mock.selection = 'pwd'
    expect(copy()).toBe(false)
    expect(writeText).toHaveBeenCalledWith('pwd')
  })
})

describe('kept terminals', () => {
  it('asks for an ordinary shell unless the pane has a key', async () => {
    const session = getTerminalSession('pane', '/repo', vi.fn())
    await session.ready
    expect(mock.invoke).toHaveBeenCalledWith('pty_spawn', expect.objectContaining({ persistKey: null }))
    disposeTerminalSession('pane')
    mock.hostKey = '2c975569-13c1-43b2-8e7a-f88d6138d7d8'
    await getTerminalSession('pane', '/repo', vi.fn()).ready
    expect(mock.invoke).toHaveBeenLastCalledWith('pty_spawn', expect.objectContaining({ persistKey: mock.hostKey }))
  })
  it('types nothing into a running program when its history arrives before the spawn answer', async () => {
    // The order the native side uses: attach replays first, then pty_spawn returns, then the pane hands over its command.
    mock.write.mockImplementation((_data: string, done?: () => void) => done?.())
    mock.invoke.mockImplementation(async (command: string) => {
      if (command !== 'pty_spawn') return null
      mock.listen.mock.calls[0][1]({ payload: { id: 7, data: 'Claude is running', replay: true } })
      return 7
    })
    vi.useFakeTimers()
    const session = getTerminalSession('pane', '/repo', paneId => runInTerminalSession(paneId, 'claude --resume abc'))
    await session.ready
    await vi.advanceTimersByTimeAsync(1000)
    expect(mock.invoke).not.toHaveBeenCalledWith('pty_write', expect.anything())
    // A later request is about the pane as the user sees it, and goes through.
    runInTerminalSession('pane', 'continue')
    await vi.advanceTimersByTimeAsync(1000)
    expect(mock.invoke).toHaveBeenCalledWith('pty_write', { id: 7, data: 'continue\r' })
  })
  it('gives up its shell when another window takes it', async () => {
    await getTerminalSession('pane', '/repo', vi.fn()).ready
    mock.listen.mock.calls[1][1]({ payload: { id: 7, taken: true } })
    expect(mock.forgetKey).toHaveBeenCalledWith('pane')
  })
  it('replayed history raises no notification and cancels a queued command', async () => {
    const session = getTerminalSession('pane', '/repo', vi.fn())
    await session.ready
    mock.write.mockImplementation((_data: string, done?: () => void) => { mock.pendingWrite = done ?? null })
    runInTerminalSession('pane', 'claude --continue')
    vi.useFakeTimers()
    mock.invoke.mockClear()
    mock.listen.mock.calls[0][1]({ payload: { id: 7, data: 'old output\u0007', replay: true } })
    // While the replay is being parsed, its bell and notifications are history.
    mock.onBell!()
    expect(mock.osc.get(777)!('notify;Claude Code;Finished')).toBe(true)
    expect(mock.notifyPane).not.toHaveBeenCalled()
    mock.pendingWrite!()
    await vi.advanceTimersByTimeAsync(2000)
    expect(mock.invoke).not.toHaveBeenCalledWith('pty_write', expect.anything())
    // The history came after the spawn answer here, so a later command is still sent.
    runInTerminalSession('pane', 'continue')
    await vi.advanceTimersByTimeAsync(1000)
    expect(mock.invoke).toHaveBeenCalledWith('pty_write', { id: 7, data: 'continue\r' })
    // Live output afterwards notifies as usual.
    mock.onBell!()
    expect(mock.notifyPane).toHaveBeenCalledWith('pane', 'bell')
  })
})

describe('links in terminal output', () => {
  it('opens an address on this machine in a browser pane and anything else outside', () => {
    const open = vi.fn(() => null)
    vi.stubGlobal('open', open)
    openTerminalLink('http://localhost:5173/')
    expect(mock.showInBrowserPane).toHaveBeenCalledWith('http://localhost:5173/')
    expect(open).not.toHaveBeenCalled()
    mock.showInBrowserPane.mockClear()
    openTerminalLink('https://example.com/docs')
    expect(mock.showInBrowserPane).not.toHaveBeenCalled()
    expect(open).toHaveBeenCalledTimes(1)
  })
  it('Command+click opens a new browser tab, and non-web schemes open nothing', () => {
    const open = vi.fn(() => null)
    vi.stubGlobal('open', open)
    mock.showInBrowserPane.mockClear()
    openTerminalLink('https://example.com/docs', { metaKey: true })
    expect(mock.openUrlInBrowserTab).toHaveBeenCalledWith('https://example.com/docs')
    expect(mock.showInBrowserPane).not.toHaveBeenCalled()
    expect(open).not.toHaveBeenCalled()
    mock.openUrlInBrowserTab.mockClear()
    for (const bad of ['javascript:alert(1)', 'file:///etc/passwd', 'data:text/html,x']) openTerminalLink(bad, { metaKey: true })
    expect(mock.openUrlInBrowserTab).not.toHaveBeenCalled()
    expect(open).not.toHaveBeenCalled()
  })
})

describe('agent CLI resume support', () => {
  it('records the foreground agent CLI at each screen checkpoint', async () => {
    mock.invoke.mockImplementation(async cmd => cmd === 'pty_foreground' ? { cli: 'claude', sessionId: null } : 7)
    const session = getTerminalSession('pane', '/repo', vi.fn(), vi.fn())
    await session.ready
    session.checkpointScreen()
    await vi.waitFor(() => expect(mock.setPaneAgentCli).toHaveBeenLastCalledWith('pane', 'claude'))
    await settle()
    mock.invoke.mockImplementation(async cmd => cmd === 'pty_foreground' ? { cli: null, sessionId: null } : 7)
    // One listing that misses the agent is not enough to drop it; two in a row are.
    session.checkpointScreen()
    await settle()
    expect(mock.setPaneAgentCli).toHaveBeenLastCalledWith('pane', 'claude')
    session.checkpointScreen()
    await vi.waitFor(() => expect(mock.setPaneAgentCli).toHaveBeenLastCalledWith('pane', null))
  })
  it('asks for the Codex session until it is known, and records it', async () => {
    const id = '01a12f2b-69d8-7ea0-a23b-0fd1d81cac0e'
    let answer: unknown = { cli: 'codex', sessionId: null }
    mock.invoke.mockImplementation(async cmd => cmd === 'pty_foreground' ? answer : 7)
    const session = getTerminalSession('pane', '/repo', vi.fn(), vi.fn())
    await session.ready
    const asked = () => mock.invoke.mock.calls.filter(([cmd]) => cmd === 'pty_foreground').map(([, args]) => (args as { wantSession: boolean }).wantSession)
    session.checkpointScreen()
    await vi.waitFor(() => expect(mock.setPaneAgentCli).toHaveBeenLastCalledWith('pane', 'codex'))
    // Found: its session is asked for at once, not on the next poll.
    await settle()
    expect(asked()).toEqual([false, true])
    answer = { cli: 'codex', sessionId: id }
    session.checkpointScreen()
    await vi.waitFor(() => expect(mock.setPaneAgentSession).toHaveBeenCalledWith('pane', 'codex', id))
    // Known: asked again only every third poll, so a /new inside Codex is still noticed.
    for (let poll = 0; poll < 3; poll++) { await settle(); session.checkpointScreen() }
    await settle()
    expect(asked()).toEqual([false, true, true, false, false, true])
  })
  it('records the session a Claude Code hook reports, and ignores a malformed one', async () => {
    getTerminalSession('pane', '/repo', vi.fn())
    const report = mock.osc.get(7770)!
    expect(report('session;claude;not-an-id')).toBe(true)
    expect(report('session;codex;2c975569-13c1-43b2-8e7a-f88d6138d7d8')).toBe(true)
    expect(mock.setPaneAgentSession).not.toHaveBeenCalled()
    report('session;claude;2c975569-13c1-43b2-8e7a-f88d6138d7d8')
    expect(mock.setPaneAgentSession).toHaveBeenCalledWith('pane', 'claude', '2c975569-13c1-43b2-8e7a-f88d6138d7d8')
  })
  it('takes live usage from the status line report and drops it with the agent', async () => {
    const id = '2c975569-13c1-43b2-8e7a-f88d6138d7d8'
    const session = getTerminalSession('pane', '/repo', vi.fn(), vi.fn())
    await session.ready
    const report = mock.osc.get(7770)!
    expect(report('usage;claude;not json')).toBe(true)
    expect(getPaneUsage('pane')).toBeNull()
    report(`usage;claude;{"session_id":"${id}","context_window_size":200000,"five_hour":{"used_percentage":81,"resets_at":1763650800},"used_percentage":42}`)
    expect(getPaneUsage('pane')).toMatchObject({ provider: 'claude', sessionId: id, contextPercent: 42, contextWindow: 200000, fiveHour: { usedPercent: 81, windowMinutes: 300 } })
    // Any alias works: the report itself names the CLI and the session.
    expect(mock.setPaneAgentSession).toHaveBeenCalledWith('pane', 'claude', id)
    expect(mock.invoke).toHaveBeenCalledWith('session_usage', { provider: 'claude', sessionId: id, cwd: null })
    // A listing that misses Claude right after a report does not drop the numbers.
    mock.invoke.mockImplementation(async cmd => cmd === 'pty_foreground' ? { cli: null, sessionId: null } : 7)
    session.checkpointScreen(); await settle(); session.checkpointScreen(); await settle()
    expect(getPaneUsage('pane')?.contextPercent).toBe(42)
    disposeTerminalSession('pane')
    expect(getPaneUsage('pane')).toBeNull()
  })
  it('follows a Gemini/Antigravity CLI for both usage and resume', async () => {
    mock.invoke.mockImplementation(async cmd => cmd === 'pty_foreground' ? { cli: 'gemini', sessionId: null, cwd: '/repo/sub' } : 7)
    const session = getTerminalSession('pane', '/repo', vi.fn(), vi.fn())
    await session.ready
    session.checkpointScreen()
    await vi.waitFor(() => expect(getPaneUsage('pane')?.provider).toBe('gemini'))
    expect(mock.setPaneAgentCli).toHaveBeenLastCalledWith('pane', 'gemini')
    await vi.waitFor(() => expect(mock.invoke).toHaveBeenCalledWith('session_usage', { provider: 'gemini', sessionId: null, cwd: '/repo/sub' }))
  })
  it('types a requested startup command only after the shell has printed', async () => {
    const session = getTerminalSession('pane', '/repo', vi.fn())
    await session.ready
    vi.useFakeTimers()
    mock.invoke.mockClear()
    runInTerminalSession('pane', 'claude --continue')
    vi.advanceTimersByTime(2000)
    expect(mock.invoke).not.toHaveBeenCalledWith('pty_write', expect.anything())
    mock.listen.mock.calls[0][1]({ payload: { id: 7, data: 'prompt % ' } })
    vi.advanceTimersByTime(500)
    await vi.runAllTimersAsync()
    expect(mock.invoke.mock.calls.filter(([cmd]) => cmd === 'pty_write')).toEqual([['pty_write', { id: 7, data: 'claude --continue\r' }]])
  })
})

describe('paste with no focused field', () => {
  const paste = (target: Element) => {
    const event = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent
    Object.defineProperty(event, 'clipboardData', { value: { getData: () => 'from another app' } })
    target.dispatchEvent(event)
    return event
  }
  afterEach(() => { delete (window as unknown as { __bsVim?: unknown }).__bsVim })

  it('goes to the active terminal pane when the terminal is the focused surface, and nowhere otherwise', async () => {
    const session = getTerminalSession('pane', '/repo', vi.fn())
    await session.ready
    mock.paste.mockClear()

    // Another surface has focus: the paste is not ours.
    ;(window as unknown as { __bsVim?: unknown }).__bsVim = { focused: 'board' }
    expect(paste(document.body).defaultPrevented).toBe(false)
    expect(mock.paste).not.toHaveBeenCalled()

    ;(window as unknown as { __bsVim?: unknown }).__bsVim = { focused: 'terminal' }
    // A real field keeps its own paste.
    const field = document.body.appendChild(document.createElement('input'))
    expect(paste(field).defaultPrevented).toBe(false)
    expect(mock.paste).not.toHaveBeenCalled()
    field.remove()

    expect(paste(document.body).defaultPrevented).toBe(true)
    expect(mock.paste).toHaveBeenCalledWith('from another app')
    expect(pasteHasOwnTarget(null)).toBe(false)
  })
})

describe('Command+V fallback', () => {
  const press = () => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'v', metaKey: true, bubbles: true, cancelable: true }))
  const nativePaste = (data: Record<string, string>) => {
    const event = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent
    Object.defineProperty(event, 'clipboardData', { value: { getData: (type: string) => data[type] ?? '' } })
    document.body.dispatchEvent(event)
    return event
  }
  const readClipboard = (text: string | null) => mock.invoke.mockImplementation(async (cmd: string) => cmd === 'clipboard_read_text' ? text : 7)

  beforeEach(() => { vi.useFakeTimers(); __resetPasteFallbackForTest(); ;(window as unknown as { __bsVim?: unknown }).__bsVim = { focused: 'terminal' } })
  afterEach(() => { delete (window as unknown as { __bsVim?: unknown }).__bsVim })

  async function runningSession() {
    const session = getTerminalSession('pane', '/repo', vi.fn())
    await session.ready
    mock.paste.mockClear()
    return session
  }

  it('reads the clipboard natively when no paste event arrives', async () => {
    await runningSession(); readClipboard('from outside')
    press()
    await vi.advanceTimersByTimeAsync(PASTE_FALLBACK_MS + 10)
    expect(mock.paste).toHaveBeenCalledTimes(1)
    expect(mock.paste).toHaveBeenCalledWith('from outside')
  })

  it('does nothing when the native paste event arrives in time (never twice)', async () => {
    await runningSession(); readClipboard('from outside')
    press()
    await vi.advanceTimersByTimeAsync(10)
    nativePaste({ 'text/plain': 'native' })
    await vi.advanceTimersByTimeAsync(PASTE_FALLBACK_MS + 10)
    expect(mock.invoke.mock.calls.some(([cmd]) => cmd === 'clipboard_read_text')).toBe(false)
    expect(mock.paste).toHaveBeenCalledTimes(1) // the stray-paste route, once
  })

  it('swallows a native paste that shows up just after the fallback pasted', async () => {
    await runningSession(); readClipboard('late')
    press()
    await vi.advanceTimersByTimeAsync(PASTE_FALLBACK_MS + 10)
    const event = nativePaste({ 'text/plain': 'late' })
    expect(event.defaultPrevented).toBe(true)
    expect(mock.paste).toHaveBeenCalledTimes(1)
  })

  it('falls back to the native clipboard when the event has no text/plain and no usable alternative', async () => {
    await runningSession(); readClipboard('read natively')
    nativePaste({})
    await vi.advanceTimersByTimeAsync(0)
    expect(mock.paste).toHaveBeenCalledWith('read natively')
  })

  it('turns copied file URLs into quoted paths and rich text into its text', async () => {
    await runningSession()
    nativePaste({ 'text/uri-list': 'file:///tmp/My%20Dir/a.txt\r\nfile:///tmp/b.txt' })
    expect(mock.paste).toHaveBeenCalledWith("'/tmp/My Dir/a.txt' /tmp/b.txt ")
    mock.paste.mockClear()
    expect(textFromClipboardData({ getData: type => type === 'text/html' ? '<p>Hello <b>world</b></p>' : '' })).toBe('Hello world')
  })

  it('ignores Command+V when another surface has focus', async () => {
    await runningSession(); readClipboard('nope')
    ;(window as unknown as { __bsVim?: unknown }).__bsVim = { focused: 'board' }
    press()
    await vi.advanceTimersByTimeAsync(PASTE_FALLBACK_MS + 10)
    expect(mock.paste).not.toHaveBeenCalled()
  })
})

describe('screenFingerprint', () => {
  it('is stable for the same screen and changes with any edit', async () => {
    const { screenFingerprint } = await import('./terminalSessions')
    const screen = ['$ ls', 'a  b  c', '\u001b[31mred\u001b[0m']
    expect(screenFingerprint(screen)).toBe(screenFingerprint([...screen]))
    expect(screenFingerprint(screen)).not.toBe(screenFingerprint(['$ ls', 'a  b  d', '\u001b[31mred\u001b[0m']))
    expect(screenFingerprint(['ab', 'c'])).not.toBe(screenFingerprint(['a', 'bc']))
    expect(screenFingerprint([])).not.toBe(screenFingerprint(['']))
  })
})

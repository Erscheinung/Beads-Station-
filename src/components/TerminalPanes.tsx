// Beads Station — RV1: multiplexed terminal surface.
//
// Renders the termPanes store: a tab strip + the active tab's split tree.
// Each leaf is a <Terminal>, keyed by paneId so reflow preserves the shell.
//
// Zoom keeps every pane MOUNTED (never respawn a shell) — the zoomed pane's
// wrapper is promoted to position:absolute/inset:0 over the region while
// siblings are visually hidden. Nothing unmounts.

import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import './TerminalPanes.css'
import { invoke } from '@tauri-apps/api/core'
import { Terminal } from './Terminal'
import { FindBar } from './FindBar'
import { FileTree } from './FileTree'
import { BrowserPane } from './BrowserPane'
import { HeadlessAgentPane } from './HeadlessAgentView'
import { useClaudeStatus } from '../state/claudeStatus'
import {
  useTermPanes,
  closeActivePane, closePaneById, describeActivePane, openHeadlessSplitBeside, unsplitToTabs, joinTabs, restoreSplit, canRestoreSplit, splitActive, toggleZoom, leavesOf,
  useZoom,
  registerPty,
  updatePaneScreen,
  takePaneStartup,
  focusPane,
  setInsert,
  setRatio,
  switchTab, reorderTab,
  typeIntoActiveShell,
  spawnBrowser,
  paneThemeId,
  type Node,
  type Leaf,
} from '../state/termPanes'
import { setFocused } from '../state/vim'
import { observedProviderSession } from '../state/sessionPreferences'
import { requestDestructiveAction, useClosingPaneId } from '../state/destructiveActions'
import { clearPaneNotification, usePaneNotifications, type PaneNotification } from '../state/paneNotifications'
import { paneCapturesMouse, runInTerminalSession, setSplitDragging } from '../lib/terminalSessions'
import { configureHeadlessSplitHandlers, noteHeadlessSplitClosed } from '../state/headlessWatch'
import { startPointerDrag, startPointerReorder } from '../lib/pointerDrag'
import { PaneBoundary } from './PaneBoundary'
import { SessionUsageChip } from './SessionUsageChip'
import { RestoredPane } from './RestoredPane'
import { PaneTranscript } from './PaneTranscript'
import { transcriptTarget, useTranscriptPane, toggleTranscript, setTranscriptRatio, setTranscriptOpen, MIN_TRANSCRIPT_RATIO, MAX_TRANSCRIPT_RATIO } from '../state/paneTranscript'
import { RestoredChatPane } from './RestoredChatPane'
import { PaneThemeContext, panePaletteStyle, useOwnPalette } from '../lib/paneTheme'
import { openPaneMenu } from '../state/paneMenu'
import { PaneThemeMenu } from './PaneThemeMenu'
import { PaneMenu } from './PaneMenu'
// Chat panes are rare; their markdown pipeline loads with the first one.
const ClaudeChat = lazy(() => import('./ClaudeChat').then(module => ({ default: module.ClaudeChat })))

function onSpawn(paneId: string, ptyId: number) {
  registerPty(paneId, ptyId)
  const startup = takePaneStartup(paneId)
  if (startup) runInTerminalSession(paneId, startup.command, startup.submit)
}


/** The pane's waiting mark: what happened, and a way to dismiss it without focusing. */
function PaneNotificationChip({ notification }: { notification: PaneNotification }) {
  // The ring is its own layer: xterm's screen covers any border or shadow
  // drawn on the pane wrapper itself.
  return <>
    <div className="bs-pane-notification-ring" aria-hidden />
    <button
      className="bs-pane-notification"
      data-pane-notification={notification.paneId}
      title={`${notification.message}. Dismiss notification`}
      onMouseDown={event => event.stopPropagation()}
      onClick={() => clearPaneNotification(notification.paneId)}
    >
      <span className="bs-pane-notification__dot" aria-hidden />
      <span className="bs-pane-notification__text">{notification.message}</span>
    </button>
  </>
}

function onScreen(paneId: string, screen: Parameters<typeof updatePaneScreen>[1]) {
  updatePaneScreen(paneId, screen)
}

interface RenderCtx {
  paneCount: number
  activePaneId: string
  closingPaneId: string | null
  termFocused: boolean
  notifications: ReadonlyMap<string, PaneNotification>
  insert: boolean
  /** when set, this paneId fills the region; all others are hidden. */
  zoomed: string | null
  viewEpoch: string
}

/**
 * Which pane has the keyboard. Its own layer, above the content: a shadow on
 * the pane's wrapper is covered by whatever the pane shows. With one pane there
 * is nothing to tell apart, so there is no line.
 */
function PaneRing({ active, ctx }: { active: boolean; ctx: RenderCtx }) {
  if (!active || !ctx.termFocused || ctx.paneCount < 2 || ctx.zoomed) return null
  return <div className="bs-pane-ring" data-testid="pane-ring" aria-hidden />
}

function ClosingPaneOverlay() {
  return (
    <div className="bs-pane-closing-overlay" data-testid="closing-pane-highlight" aria-hidden>
      <span className="bs-pane-closing-badge">Closing this pane</span>
    </div>
  )
}

function PaneLeaf({
  leaf,
  ctx,
}: {
  leaf: Leaf
  ctx: RenderCtx
}) {
  // RV2 — an agent leaf hosts a ClaudeChat instead of an xterm shell.
  if (leaf.agent) return <AgentPaneLeaf leaf={leaf} ctx={ctx} />
  // RV3-B — a file-nav leaf hosts a read-only FileTree.
  if (leaf.fileNav) return <FileNavPaneLeaf leaf={leaf} ctx={ctx} />
  if (leaf.browser) return <BrowserPaneLeaf leaf={leaf} ctx={ctx} />
  if (leaf.headlessWatch) return <HeadlessPaneLeaf leaf={leaf} ctx={ctx} />
  return <ShellPaneLeaf leaf={leaf} ctx={ctx} />
}

function HeadlessPaneLeaf({ leaf, ctx }: { leaf: Leaf; ctx: RenderCtx }) {
  const isActive = leaf.paneId === ctx.activePaneId
  const isClosing = leaf.paneId === ctx.closingPaneId
  const isZoomed = ctx.zoomed === leaf.paneId
  const hiddenByZoom = ctx.zoomed !== null && !isZoomed
  // The watcher sits beside the pane it watches and wears that pane's theme.
  const themeId = paneThemeId(leaf.headlessWatch!.parentPaneId) ?? leaf.theme ?? null
  const ownPalette = useOwnPalette(themeId)
  return (
    <PaneThemeContext.Provider value={themeId}>
    <div
      data-pane-id={leaf.paneId}
      data-closing-pane={isClosing ? 'true' : undefined}
      onMouseDown={() => { focusPane(leaf.paneId); setFocused('terminal') }}
      style={{
        ...panePaletteStyle(ownPalette),
        width: '100%',
        height: '100%',
        minWidth: 0,
        minHeight: 0,
        position: isZoomed ? 'absolute' : 'relative',
        inset: isZoomed ? 0 : undefined,
        zIndex: isZoomed ? 5 : undefined,
        visibility: hiddenByZoom ? 'hidden' : 'visible',
      }}
    >
      {isClosing && <ClosingPaneOverlay />}
      <PaneRing active={isActive} ctx={ctx} />
      <HeadlessAgentPane runId={leaf.headlessWatch!.runId} />
    </div>
    </PaneThemeContext.Provider>
  )
}

// Separate so its hooks run for every shell pane and never depend on the early returns above.
function ShellPaneLeaf({ leaf, ctx }: { leaf: Leaf; ctx: RenderCtx }) {
  const paneId = leaf.paneId
  const isActive = paneId === ctx.activePaneId
  const isClosing = paneId === ctx.closingPaneId
  const isZoomed = ctx.zoomed === paneId
  const hiddenByZoom = ctx.zoomed !== null && !isZoomed
  const notification = ctx.notifications.get(paneId)
  const target = transcriptTarget(leaf)
  const transcript = useTranscriptPane(paneId)
  const rowRef = useRef<HTMLDivElement>(null)
  const ownPalette = useOwnPalette(leaf.theme)
  return (
    <PaneThemeContext.Provider value={ownPalette ? leaf.theme ?? null : null}>
    <div
      ref={rowRef}
      data-pane-id={paneId}
      data-closing-pane={isClosing ? 'true' : undefined}
      data-pane-theme={ownPalette ? ownPalette.name : undefined}
      onContextMenu={event => {
        // A mouse-aware program (nvim, htop) owns right-click; Option+right-click opens the menu there.
        // Agent CLIs capture the mouse only to scroll, so the menu opens over them directly.
        if (paneCapturesMouse(paneId) && !leaf.agentCli && !event.altKey) return
        event.preventDefault(); focusPane(paneId); openPaneMenu(paneId, event.clientX, event.clientY)
      }}
      onMouseDownCapture={event => {
        // The right button that opens the menu must not also reach the program as a click.
        if (event.button === 2 && paneCapturesMouse(paneId) && (leaf.agentCli || event.altKey)) event.stopPropagation()
      }}
      onMouseDown={() => {
        focusPane(paneId)
        setFocused('terminal')
        setInsert(true)
        clearPaneNotification(paneId)
      }}
      style={{
        width: '100%',
        height: '100%',
        minWidth: 0,
        minHeight: 0,
        position: isZoomed ? 'absolute' : 'relative',
        inset: isZoomed ? 0 : undefined,
        zIndex: isZoomed ? 5 : undefined,
        display: 'flex',
        background: 'var(--bs-bg)',
        ...panePaletteStyle(ownPalette),
        // A zoomed pane covers the whole region; siblings stay mounted but
        // hidden so their shells (and running processes) keep going.
        visibility: hiddenByZoom ? 'hidden' : 'visible',
      }}
    >
      <div style={{ flex: '1 1 0', minWidth: 0, minHeight: 0, position: 'relative' }}>
          {isClosing && <ClosingPaneOverlay />}
          <PaneRing active={isActive} ctx={ctx} />
          {notification && <PaneNotificationChip notification={notification} />}
          {!leaf.restored && <SessionUsageChip paneId={paneId} />}
          {leaf.ticket && <span className="bs-pane-ticket" data-testid="pane-ticket" title={`Opened for ticket ${leaf.ticket} in ${leaf.cwd}`}>{leaf.ticket}</span>}
          {target && <button className="bs-pane-transcript-toggle" aria-pressed={transcript.open} title="Read this session's transcript beside the pane. Read-only."
            onMouseDown={event => event.stopPropagation()} onClick={() => toggleTranscript(paneId)}>Transcript</button>}
          {leaf.restored ? <RestoredPane leaf={leaf} focused={isActive && ctx.termFocused} /> : <Terminal
            paneId={paneId}
            cwd={leaf.cwd}
            theme={ownPalette ? leaf.theme : undefined}
            onSpawn={onSpawn}
            onScreen={onScreen}
            focused={isActive && ctx.termFocused}
            insert={isActive && ctx.termFocused && ctx.insert}
            viewEpoch={ctx.viewEpoch}
          />}
      </div>
      {target && transcript.open && <>
          <div className="bs-pane-transcript-seam" role="separator" aria-orientation="vertical" aria-label="Resize transcript" tabIndex={0}
            onMouseDown={event => event.stopPropagation()}
            onPointerDown={event => {
              event.preventDefault()
              const total = rowRef.current?.getBoundingClientRect() ?? null
              if (!total || total.width <= 0) return
              startPointerDrag({ cursor: 'col-resize', onMove: move => setTranscriptRatio(paneId, (total.right - move.clientX) / total.width) })
            }}
            onKeyDown={event => {
              if (event.key === 'ArrowLeft') { event.preventDefault(); setTranscriptRatio(paneId, transcript.ratio + 0.05) }
              if (event.key === 'ArrowRight') { event.preventDefault(); setTranscriptRatio(paneId, transcript.ratio - 0.05) }
              if (event.key === 'Escape') setTranscriptOpen(paneId, false)
            }} />
          <div style={{ flex: `0 0 ${Math.round(Math.min(MAX_TRANSCRIPT_RATIO, Math.max(MIN_TRANSCRIPT_RATIO, transcript.ratio)) * 100)}%`, minWidth: 0, minHeight: 0 }}>
            <PaneTranscript paneId={paneId} cwd={leaf.cwd} cli={target.cli} sessionId={target.sessionId} />
          </div>
      </>}
    </div>
    </PaneThemeContext.Provider>
  )
}

// RV2 — agent leaf: same focus-ring/zoom wrapper as PaneLeaf, but hosts a
// ClaudeChat bound to the leaf's (bridgeId, projectId, sessionId). The status
// dot is read reactively via useClaudeStatus(bridgeId) — status lives in the
// claudeStatus atom, NEVER on the termPanes leaf (it changes every frame and
// would churn the store). Keyed by paneId upstream so reflow re-parents (the
// ClaudeChat subtree + its stream subscription survive split/tab reflow).
const STATUS_DOT: Record<string, string> = {
  running: 'var(--bs-green)',
  'awaiting-input': 'var(--bs-yellow)',
  error: 'var(--bs-red)',
  idle: 'var(--bs-fg-muted)',
}
function AgentPaneLeaf({ leaf, ctx }: { leaf: Leaf; ctx: RenderCtx }) {
  const a = leaf.agent!
  const provider = a.provider ?? 'claude'
  const observedId = observedProviderSession(provider, a.bridgeId)
  const isActive = leaf.paneId === ctx.activePaneId
  const isZoomed = ctx.zoomed === leaf.paneId
  const hiddenByZoom = ctx.zoomed !== null && !isZoomed
  const status = useClaudeStatus(a.bridgeId)
  const notification = ctx.notifications.get(leaf.paneId)
  return (
    <div
      onMouseDown={() => {
        clearPaneNotification(leaf.paneId)
        // RV2 — focus the pane, but DON'T force insert here. If the click lands
        // on the input, its onFocus sets insert=true (real focus == insert). If
        // it lands on the header/body, we stay in pane-op mode so leader/C-w
        // work — forcing insert with no focused input is the desync that traps
        // the user.
        focusPane(leaf.paneId)
        setFocused('terminal')
      }}
      style={{
        width: '100%',
        height: '100%',
        minWidth: 0,
        minHeight: 0,
        position: isZoomed ? 'absolute' : 'relative',
        inset: isZoomed ? 0 : undefined,
        zIndex: isZoomed ? 5 : undefined,
        background: 'var(--bs-bg)',
        display: 'flex',
        flexDirection: 'column',
        visibility: hiddenByZoom ? 'hidden' : 'visible',
      }}
    >
      <PaneRing active={isActive} ctx={ctx} />
      {notification && <PaneNotificationChip notification={notification} />}
      {/* Pane header — status at a glance (req 5), keyed by bridgeId so two
          same-project panes show independent dots. */}
      <div style={{
        height: 20, flexShrink: 0, display: 'flex', alignItems: 'center', gap: 6,
        padding: '0 8px', fontSize: 10, color: 'var(--bs-fg-muted)',
        background: 'var(--bs-bg-elev)', borderBottom: '1px solid var(--bs-border)',
      }}>
        <span style={{
          display: 'inline-block', width: 7, height: 7, borderRadius: '50%',
          background: STATUS_DOT[status] ?? STATUS_DOT.idle, flexShrink: 0,
        }} />
        <span>agent · {a.projectId} · {leaf.restored ? 'saved context' : status}</span>
        <button className="bs-pane-close" aria-label="Close agent pane" title="Stop this agent and close the pane" onClick={closeFocusedPane}><span className="codicon codicon-close" aria-hidden /></button>
      </div>
      <div style={{ flex: 1, minHeight: 0 }}>
        {leaf.restored ? <RestoredChatPane leaf={leaf} provider={provider} observedId={observedId} focused={isActive && ctx.termFocused} /> : <Suspense fallback={null}><ClaudeChat
          projectId={a.projectId}
          bridgeId={a.bridgeId}
          cwd={leaf.cwd}
          sessionId={a.sessionId}
          permissionMode={a.permissionMode}
          provider={provider}
          active={isActive && ctx.termFocused}
        /></Suspense>}
      </div>
    </div>
  )
}

// RV3-B — file-nav leaf: same focus-ring/zoom wrapper, hosts a read-only
// FileTree rooted at fileNav.rootPath. On becoming the active+focused pane we
// focus the tree's root element so its scoped vim keydown (j/k/h/l/Enter)
// fires. Header click focuses the pane (pane-op stays available via leader).
function FileNavPaneLeaf({ leaf, ctx }: { leaf: Leaf; ctx: RenderCtx }) {
  const rootPath = leaf.fileNav!.rootPath
  const isActive = leaf.paneId === ctx.activePaneId
  const isZoomed = ctx.zoomed === leaf.paneId
  const hiddenByZoom = ctx.zoomed !== null && !isZoomed
  const focused = isActive && ctx.termFocused
  return (
    <div
      onMouseDown={() => {
        focusPane(leaf.paneId)
        setFocused('terminal')
      }}
      style={{
        width: '100%',
        height: '100%',
        minWidth: 0,
        minHeight: 0,
        position: isZoomed ? 'absolute' : 'relative',
        inset: isZoomed ? 0 : undefined,
        zIndex: isZoomed ? 5 : undefined,
        background: 'var(--bs-bg)',
        display: 'flex',
        flexDirection: 'column',
        visibility: hiddenByZoom ? 'hidden' : 'visible',
      }}
    >
      <PaneRing active={isActive} ctx={ctx} />
      <div style={{
        height: 20, flexShrink: 0, display: 'flex', alignItems: 'center', gap: 6,
        padding: '0 8px', fontSize: 10, color: 'var(--bs-fg-muted)',
        background: 'var(--bs-bg-elev)', borderBottom: '1px solid var(--bs-border)',
      }}>
        <span className="codicon codicon-folder-opened" style={{ fontSize: 12 }} aria-hidden />
        <span>files · {rootPath.split('/').pop()}</span>
      </div>
      <div style={{ flex: 1, minHeight: 0 }}>
        <FileTree rootPath={rootPath} active={focused} />
      </div>
    </div>
  )
}

/** Browser leaf: the same focus ring and zoom wrapper around a web page. */
function BrowserPaneLeaf({ leaf, ctx }: { leaf: Leaf; ctx: RenderCtx }) {
  const isActive = leaf.paneId === ctx.activePaneId
  const isZoomed = ctx.zoomed === leaf.paneId
  const hiddenByZoom = ctx.zoomed !== null && !isZoomed
  return (
    <div
      onMouseDown={() => { focusPane(leaf.paneId); setFocused('terminal') }}
      style={{
        width: '100%',
        height: '100%',
        minWidth: 0,
        minHeight: 0,
        position: isZoomed ? 'absolute' : 'relative',
        inset: isZoomed ? 0 : undefined,
        zIndex: isZoomed ? 5 : undefined,
        visibility: hiddenByZoom ? 'hidden' : 'visible',
      }}
    >
      <PaneRing active={isActive} ctx={ctx} />
      <BrowserPane paneId={leaf.paneId} url={leaf.browser!.url} active={isActive && ctx.termFocused} onClose={closeFocusedPaneNow} />
    </div>
  )
}

function nodeKey(node: Node): string {
  return node.kind === 'leaf' ? node.paneId : node.splitId
}

// Silky split seam drag (Code-39c): drives the two split children's flexBasis
// directly on the DOM via requestAnimationFrame while deferring xterm.fit()
// canvas reflows until drag end. Zero React re-renders or canvas flashes mid-drag,
// and one settled commit + fit on pointer up.
function startSeamDrag(splitId: string, isRow: boolean, e: React.MouseEvent): void {
  e.preventDefault()
  e.stopPropagation()
  const seam = e.currentTarget as HTMLElement
  const container = seam.parentElement
  if (!container) return
  const childA = seam.previousElementSibling as HTMLElement | null
  const childB = seam.nextElementSibling as HTMLElement | null
  let latestRatio: number | null = null
  let raf: number | null = null

  seam.classList.add('bs-split-seam--dragging')
  container.classList.add('bs-split-dragging')
  setSplitDragging(true)

  const paint = () => {
    raf = null
    if (latestRatio === null || !childA || !childB) return
    childA.style.flexBasis = `${latestRatio * 100}%`
    childB.style.flexBasis = `${(1 - latestRatio) * 100}%`
  }

  startPointerDrag({
    cursor: isRow ? 'col-resize' : 'row-resize',
    onMove: ev => {
      const rect = container.getBoundingClientRect()
      const raw = isRow
        ? (ev.clientX - rect.left) / rect.width
        : (ev.clientY - rect.top) / rect.height
      if (!Number.isFinite(raw)) return
      latestRatio = Math.min(0.95, Math.max(0.05, raw))
      if (raf === null) raf = requestAnimationFrame(paint)
    },
    onEnd: () => {
      if (raf !== null) { cancelAnimationFrame(raf); raf = null }
      seam.classList.remove('bs-split-seam--dragging')
      container.classList.remove('bs-split-dragging')
      if (latestRatio !== null) setRatio(splitId, latestRatio)
      setSplitDragging(false)
    },
  })
}

function renderNode(node: Node, ctx: RenderCtx): React.ReactNode {
  if (node.kind === 'leaf') {
    return <PaneBoundary key={node.paneId} paneId={node.paneId}><PaneLeaf leaf={node} ctx={ctx} /></PaneBoundary>
  }
  // dir 'v' = vertical seam = children side-by-side (row).
  // dir 'h' = horizontal seam = children stacked (column).
  const isRow = node.dir === 'v'
  const aPct = `${node.ratio * 100}%`
  const bPct = `${(1 - node.ratio) * 100}%`
  // Code-bqz: key the container + both halves by stable ids so React matches
  // wrappers by key, not tree position. Without this, splitting/reflowing a
  // sibling re-parented a keyed pane and remounted its whole ClaudeChat/Terminal
  // subtree (respawning claude children + the [ClaudeChat] starting burst).
  return (
    <div
      key={node.splitId}
      style={{
        display: 'flex',
        flexDirection: isRow ? 'row' : 'column',
        width: '100%',
        height: '100%',
        minWidth: 0,
        minHeight: 0,
        background: 'var(--bs-border)',
      }}
    >
      <div key={nodeKey(node.a)} style={{ flexBasis: aPct, minWidth: 0, minHeight: 0, background: 'var(--bs-bg)', position: 'relative' }}>
        {renderNode(node.a, ctx)}
      </div>
      {/* Code-mkv — draggable seam. 4px hit area, 1px visible hairline via the
          container background showing through. Keyed off splitId so it stays
          stable across reflows. */}
      <div
        key={`${node.splitId}-seam`}
        className="bs-split-seam"
        data-bs-split-seam={node.splitId}
        onMouseDown={e => startSeamDrag(node.splitId, isRow, e)}
        style={{
          flex: '0 0 1px',
          alignSelf: 'stretch',
          cursor: isRow ? 'col-resize' : 'row-resize',
          background: 'var(--bs-border)',
          // Only the hairline is painted; the padding below is the grab area.
          backgroundClip: 'content-box',
          position: 'relative',
          zIndex: 6,
          // Widen the hit area beyond the 1px hairline without shifting layout.
          ...(isRow
            ? { boxSizing: 'content-box' as const, padding: '0 2px', margin: '0 -2px' }
            : { boxSizing: 'content-box' as const, padding: '2px 0', margin: '-2px 0' }),
        }}
      />
      <div key={nodeKey(node.b)} style={{ flexBasis: bPct, minWidth: 0, minHeight: 0, background: 'var(--bs-bg)', position: 'relative' }}>
        {renderNode(node.b, ctx)}
      </div>
    </div>
  )
}

export function TerminalPanes({ termFocused, fullscreen = false }: { termFocused: boolean; fullscreen?: boolean }) {
  const { tabs, activeTabId, insert } = useTermPanes()
  const [announcement, setAnnouncement] = useState('')
  const zoomed = useZoom()
  const closingPaneId = useClosingPaneId()
  const notifications = usePaneNotifications()

  useEffect(() => {
    configureHeadlessSplitHandlers({
      openSplit: run => openHeadlessSplitBeside(run.parentPaneId, run.id, run.provider),
      closeSplit: paneId => closePaneById(paneId),
    })
  }, [])

  const tab = tabs.find(t => t.id === activeTabId) ?? tabs[0]
  const visibleZoom = leavesOf(tab.root).some(l => l.paneId === zoomed) ? zoomed : null
  const isSplit = tab.root.kind !== 'leaf'
  const hasRestore = canRestoreSplit()
  const hasMultipleTabs = tabs.length >= 2
  const activeLeaf = leavesOf(tab.root).find(l => l.paneId === tab.activePaneId)
  const activeIsShell = Boolean(activeLeaf && !activeLeaf.agent && !activeLeaf.fileNav && !activeLeaf.browser && !activeLeaf.headlessWatch)
  const ctx: RenderCtx = {
    activePaneId: tab.activePaneId,
    closingPaneId,
    paneCount: leavesOf(tab.root).length,
    termFocused,
    notifications,
    insert,
    zoomed: visibleZoom,
    viewEpoch: `${tab.id}:${visibleZoom ?? ''}:${fullscreen}`,
  }

  return (
    <div className={`bs-terminal-panes${fullscreen ? ' bs-terminal-panes--fullscreen' : ''}`} style={{ display: 'flex', flexDirection: 'column', width: '100%', height: '100%', minHeight: 0 }}>
      <div className="bs-pane-actions" role="toolbar" aria-label="Terminal pane controls" aria-hidden={fullscreen}>
        <div className="bs-pane-actions__group">
          <button className="bs-pane-btn" aria-label="Split right" onClick={() => { splitActive('v'); setFocused('terminal'); setInsert(true) }} title="Split side by side">
            <span className="codicon codicon-split-horizontal" aria-hidden />
            <span>Split right</span>
          </button>
          <button className="bs-pane-btn" aria-label="Split down" onClick={() => { splitActive('h'); setFocused('terminal'); setInsert(true) }} title="Split top and bottom">
            <span className="codicon codicon-split-vertical" aria-hidden />
            <span>Split down</span>
          </button>
        </div>
        {(isSplit || hasRestore || hasMultipleTabs) && <span className="bs-pane-actions__sep" aria-hidden />}
        <div className="bs-pane-actions__group bs-pane-actions__layout">
          {isSplit && <button className="bs-pane-btn" aria-label="Unsplit to tabs" onClick={unsplitToTabs} title="Remove splits and keep every session in its own tab">
            <span className="codicon codicon-layout-panel-off" aria-hidden />
            <span>Unsplit to tabs</span>
          </button>}
          {hasRestore && <button className="bs-pane-btn" aria-label="Restore split layout" onClick={() => { if (restoreSplit()) { setFocused('terminal'); typeIntoActiveShell() } }} title="Undo Unsplit to tabs: bring the previous split layout back, keeping every session">
            <span className="codicon codicon-history" aria-hidden />
            <span>Restore split</span>
          </button>}
          {hasMultipleTabs && <button className="bs-pane-btn" aria-label="Join tabs" onClick={() => { joinTabs(); setFocused('terminal'); typeIntoActiveShell() }} title="Put every terminal tab back side by side">
            <span className="codicon codicon-layers" aria-hidden />
            <span>Join tabs</span>
          </button>}
          {isSplit && <button className={`bs-pane-btn${visibleZoom ? ' bs-pane-btn--active' : ''}`} aria-label={visibleZoom ? 'Restore panes' : 'Zoom pane'} onClick={toggleZoom} title={visibleZoom ? 'Restore split panes' : 'Focus this pane full-width'}>
            <span className={`codicon ${visibleZoom ? 'codicon-screen-normal' : 'codicon-screen-full'}`} aria-hidden />
            <span>{visibleZoom ? 'Restore panes' : 'Zoom pane'}</span>
          </button>}
        </div>
        <span className="bs-pane-actions__sep" aria-hidden />
        <div className="bs-pane-actions__group bs-pane-actions__tools">
          <button className="bs-pane-btn" aria-label="Browser" onClick={() => { spawnBrowser(''); setFocused('terminal') }} title="Open a web page beside this pane">
            <span className="codicon codicon-globe" aria-hidden />
            <span>Browser</span>
          </button>
          <button className={`bs-pane-btn${activeIsShell ? '' : ' bs-pane-btn--quiet'}`} aria-label="More" disabled={!activeIsShell} aria-haspopup="menu"
            onClick={event => { const box = event.currentTarget.getBoundingClientRect(); openPaneMenu(tab.activePaneId, box.left, box.bottom + 6) }}
            title="Everything this pane can do. Right-click the pane for the same menu">
            <span className="codicon codicon-ellipsis" aria-hidden />
            <span>More</span>
          </button>
        </div>
        <button className="bs-pane-btn bs-pane-btn--danger" aria-label="Close pane" onClick={closeFocusedPane} title="Close the focused pane and stop its shell or agent">
          <span className="codicon codicon-close" aria-hidden />
          <span>Close pane</span>
        </button>
      </div>
      {/* tab strip — only when >1 tab, to keep the single-shell case clean */}
      {tabs.length > 1 && (
        <div
          className="bs-tabstrip"
          aria-hidden={fullscreen}
          role="tablist" aria-label="Terminal tabs"
          style={{
            display: 'flex',
            gap: 1,
            background: 'var(--bs-border-faint)',
            flexShrink: 0,
            overflowX: 'auto',
          }}
        >
          <span role="status" aria-live="polite" style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>{announcement}</span>
          {tabs.map((t, i) => {
            const activeLeaf = leavesOf(t.root).find(l => l.paneId === t.activePaneId)
            const kind = activeLeaf?.agent ? 'agent' : activeLeaf?.fileNav ? 'files' : activeLeaf?.browser ? 'web' : 'shell'
            const waiting = leavesOf(t.root).filter(l => notifications.has(l.paneId)).length
            const name = `Terminal tab ${i + 1}: ${kind}${waiting ? `, ${waiting} waiting` : ''}`
            const selected = t.id === activeTabId
            return (
              <button
                key={t.id}
                role="tab"
                aria-label={name}
                aria-selected={selected}
                aria-posinset={i + 1}
                aria-setsize={tabs.length}
                data-terminal-tab={t.id}
                onPointerDown={event => startPointerReorder(event, t.id, 'data-terminal-tab', (from, to) => {
                  const fromIndex = tabs.findIndex(candidate => candidate.id === from)
                  const toIndex = tabs.findIndex(candidate => candidate.id === to)
                  if (fromIndex < 0 || toIndex < 0) return
                  reorderTab(fromIndex, toIndex)
                  setAnnouncement(`Terminal tab ${fromIndex + 1} moved ${fromIndex < toIndex ? 'after' : 'before'} terminal tab ${toIndex + 1}`)
                })}
                onClick={() => { switchTab(i); setFocused('terminal'); typeIntoActiveShell() }}
                onKeyDown={event => {
                  if (!event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return
                  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
                  const target = i + (event.key === 'ArrowLeft' ? -1 : 1)
                  if (target < 0 || target >= tabs.length) return
                  event.preventDefault()
                  reorderTab(i, target)
                  setAnnouncement(`${name} moved ${event.key === 'ArrowLeft' ? 'before' : 'after'} terminal tab ${target + 1}`)
                }}
                style={{
                  padding: '2px 10px',
                  minHeight: 24,
                  fontSize: 11,
                  fontFamily: 'inherit',
                  border: 'none',
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                  color: selected ? 'var(--bs-fg)' : 'var(--bs-fg-muted)',
                  background: selected ? 'var(--bs-bg-elev)' : 'var(--bs-bg)',
                  boxShadow: selected ? 'inset 0 -2px 0 var(--bs-blue)' : undefined,
                }}
              >
                {i + 1} · {kind}
                {waiting > 0 && <span className="bs-notification-dot" data-tab-notification={t.id} aria-hidden />}
              </button>
            )
          })}
        </div>
      )}
      <div style={{ flex: 1, minHeight: 0, position: 'relative' }}>{renderNode(tab.root, ctx)}</div>
      <FindBar />
      <PaneThemeMenu />
      <PaneMenu />
    </div>
  )
}

export function killPty(id: number): void {
  invoke('pty_kill', { id }).catch(() => {})
}

export function closeFocusedPane(): void {
  const target = describeActivePane()
  requestDestructiveAction({
    kind: 'pane',
    targetPaneId: target.paneId,
    title: 'Close terminal pane?',
    detail: `This stops ${target.summary} and removes the highlighted pane from this workspace.`,
    onConfirm: closeFocusedPaneNow,
  })
}

export function closeFocusedPaneNow(): void {
  const target = describeActivePane()
  const { killPtyId, killBridgeId } = closeActivePane()
  noteHeadlessSplitClosed(target.paneId)
  if (killPtyId !== null) killPty(killPtyId)
  if (killBridgeId) void invoke('claude_kill', { projectId: killBridgeId }).catch(() => {})
}

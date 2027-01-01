// One top bar for both skins.
import { LimitUnderline, UsageCardHost, usageHover } from './UsageCard'
import { closeUsageCard } from '../state/usageCard'
import { NeedsYouChip } from './NeedsYouChip'
import { AwayChip } from './AwayChip'
//
//   [mark] Terminal | Designer: Requests Session History Pinned ...   <context>   [claude][codex][gemini]   <status>  [search] [keys] [gear]
//
// The left strip is a list of places: the Terminal and every Designer view, so
// any of them is one click (or one palette entry, or one shortcut) from
// anywhere. The launchers start a CLI in a new terminal pane, on a click only.

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ProviderMarkPath } from './ProviderMark'
import { getDesignerView, openDesignerView, useDesignerView, visibleDesignerViews, type DesignerView } from '../state/designerNav'
import { setLocalQwenDockOpen, showLocalQwenDesignerTab, showLocalQwenShortcut, toggleLocalQwenDock, useLocalQwenDockOpen, useLocalQwenPreferences } from '../state/localQwen'
import { setSkin, type Skin } from '../state/skin'
import { LAUNCHERS, useSessionPreferences, type LauncherId } from '../state/sessionPreferences'
import { agentStartCommand, geminiStartCommand } from '../state/agentHooks'
import { dismissLauncherProblem, preflightLauncher, useLauncherAlternative, useLauncherProblem, launcherLabel } from '../state/commandProbe'
import { launchInTerminalPane, typeIntoActiveShell } from '../state/termPanes'
import { setFocused } from '../state/vim'
import { openPalette } from '../state/palette'
import { openSettings } from '../state/settings'
import { openAgentConfig } from './AgentConfigExplorer'
import { shortcutLabel, useCommandBindings } from '../state/commands'

// Marks live in ProviderMark.tsx so the Designer views use the same ones.

/** The line typed into the new pane for a launcher. Claude and Codex also get the app's waiting signals. */
export function launcherCommand(id: LauncherId): string {
  return id === 'gemini' ? geminiStartCommand() : agentStartCommand(id)
}

/** Start a CLI in a new pane beside the active one. Only ever called from an explicit click or command. */
export function startLauncher(id: LauncherId): void {
  setSkin('terminal')
  if (id !== 'gemini') { typeLauncher(id); return }
  // The Gemini command is often not installed under that name. Ask the user's
  // shell first (a few hundred ms, cached) and show what else exists instead of
  // typing a line that only prints "command not found".
  void preflightLauncher(id).then(ok => { if (ok) typeLauncher(id) })
}

function typeLauncher(id: LauncherId): void {
  launchInTerminalPane(launcherCommand(id))
  setFocused('terminal')
  typeIntoActiveShell()
}

/** "Command not found" for a launcher: pick what exists, or set the command by hand. */
function LauncherProblemPopover() {
  const problem = useLauncherProblem()
  if (!problem) return null
  const label = launcherLabel(problem.id)
  return <div className="bs-launcher-problem" role="dialog" aria-label={`${label} command not found`} data-testid="launcher-problem">
    <p><strong>{label}</strong> is set to <code>{problem.command}</code>, which your shell does not know.</p>
    {problem.alternatives.length > 0 && <>
      <p>Found on this Mac:</p>
      <ul>
        {problem.alternatives.map(alternative => <li key={alternative.command}>
          <code>{alternative.command}</code>{alternative.expansion && <small> → {alternative.expansion}</small>}
          <button onClick={() => { useLauncherAlternative(problem.id, alternative.command); startLauncher(problem.id) }}>Use this</button>
        </li>)}
      </ul>
    </>}
    <div className="bs-launcher-problem__actions">
      <button onClick={() => { dismissLauncherProblem(); openSettings() }}>Set command…</button>
      <button onClick={dismissLauncherProblem}>Close</button>
    </div>
  </div>
}

/** Right-click on a launcher: start it, see its configuration, or change its command. */
function LauncherMenu({ id, x, y, onClose }: { id: LauncherId; x: number; y: number; onClose: () => void }) {
  const label = launcherLabel(id)
  useEffect(() => {
    const close = () => onClose()
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.stopPropagation(); onClose() } }
    window.addEventListener('mousedown', close)
    window.addEventListener('blur', close)
    window.addEventListener('keydown', onKey, true)
    return () => { window.removeEventListener('mousedown', close); window.removeEventListener('blur', close); window.removeEventListener('keydown', onKey, true) }
  }, [onClose])
  const item = (text: string, action: () => void) => <button role="menuitem" onMouseDown={event => event.stopPropagation()} onClick={() => { onClose(); action() }}>{text}</button>
  return <div className="bs-launcher-menu" role="menu" aria-label={`${label} launcher`} style={{ left: x, top: y }} data-testid="launcher-menu">
    {item(`Start ${label} in a new pane`, () => startLauncher(id))}
    {item(`${label} configuration…`, () => openAgentConfig(id))}
    {item(`Change the ${label} command…`, () => openSettings())}
  </div>
}

export interface LauncherOverride {
  /** Accessible name; defaults to "Start <CLI> chat". */
  label?: string
  disabled?: boolean
  title?: string
  onStart?: () => void
}

/** True while the list of views does not fit. It measures, because the room left depends on the sidebar, the workspace's controls and the text size. */
function useCrowded(places: { current: HTMLElement | null }): boolean {
  const [crowded, setCrowded] = useState(false)
  const needed = useRef(0)
  const measureRef = useRef(() => {})
  useLayoutEffect(() => {
    const strip = places.current
    const bar = strip?.parentElement
    if (!strip || !bar) return
    const measure = () => {
      bar.toggleAttribute('data-tight', bar.clientWidth < 620)
      bar.toggleAttribute('data-compact-pickers', bar.clientWidth < 480)
      const spare = bar.querySelector('.bs-topbar__spacer')?.clientWidth ?? 0
      if (!strip.hasAttribute('data-crowded')) {
        if (strip.scrollWidth <= strip.clientWidth + 1) return
        needed.current = strip.scrollWidth
        setCrowded(true)
      } else if (strip.offsetWidth + spare > needed.current + 12) setCrowded(false)
    }
    measureRef.current = measure
    measure()
  })
  useLayoutEffect(() => {
    const bar = places.current?.parentElement
    if (!bar || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => measureRef.current())
    observer.observe(bar)
    return () => observer.disconnect()
  }, [places])
  return crowded
}

export function TopBar({ skin, context, status, launchers }: {
  skin: Skin
  /** Controls that belong to the current skin (layout picker, tier toggle). */
  context?: ReactNode
  /** Transient status buttons (waiting panes, update available). */
  status?: ReactNode
  launchers?: Partial<Record<LauncherId, LauncherOverride>>
}) {
  const view = useDesignerView()
  const bindings = useCommandBindings()
  // Re-render when a launcher command changes: it is shown in the tooltip.
  useSessionPreferences()
  const hint = (id: string) => bindings[id] ? ` (${shortcutLabel(bindings[id])})` : ''
  const [menu, setMenu] = useState<{ id: LauncherId; x: number; y: number } | null>(null)
  const closeMenu = useCallback(() => setMenu(null), [])
  const places = useRef<HTMLElement>(null)
  const crowded = useCrowded(places)
  const localQwenPrefs = useLocalQwenPreferences()
  const qwenDockOpen = useLocalQwenDockOpen()
  const designerViews = visibleDesignerViews(showLocalQwenDesignerTab(localQwenPrefs))
  // Local Qwen: the dock in the Terminal, its own tab in the Designer when that placement is on.
  const onLocalQwen = () => {
    if (skin === 'terminal') { toggleLocalQwenDock(); return }
    if (showLocalQwenDesignerTab(localQwenPrefs)) { openDesignerView('qwen'); return }
    setSkin('terminal')
    setLocalQwenDockOpen(true)
  }

  return <header className="bs-toolbar bs-topbar bs-app-chrome" data-skin={skin}>
    <span className="bs-topbar__mark" title="Beads Station" aria-hidden />
    <nav ref={places} className="bs-topbar__places" aria-label="Views" data-crowded={crowded || undefined}>
      <button className="bs-topbar__place" aria-pressed={skin === 'terminal'} onClick={() => setSkin('terminal')} aria-label="Terminal" title={`Terminal${hint('toggleSkin')}`}>
        <span className="codicon codicon-terminal" aria-hidden /><span className="bs-topbar__word">Terminal</span>
      </button>
      <span className="bs-topbar__sep" aria-hidden />
      {crowded && <span className="bs-topbar__picker">
        <span className="codicon codicon-project" aria-hidden />
        <select
          className="bs-topbar__viewpick" aria-label="Designer view"
          title={skin === 'designer' ? `Designer view: ${designerViews.find(item => item.id === view)?.label ?? view}` : 'Designer view'}
          data-active={skin === 'designer' || undefined} value={skin === 'designer' ? view : ''}
          onChange={event => openDesignerView(event.target.value as DesignerView)}
        >
          {skin !== 'designer' && <option value="" disabled>Designer</option>}
          {designerViews.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select>
      </span>}
      {!crowded && <button className="bs-topbar__place bs-topbar__place--group" aria-pressed={skin === 'designer'} onClick={() => openDesignerView(getDesignerView())} title={`Designer: back to the view you last used${hint('toggleSkin')}`}>Designer</button>}
      {!crowded && designerViews.map((item, index) => {
        const prev = index > 0 ? designerViews[index - 1] : null
        const divider = prev && prev.group !== item.group
        return <span key={item.id} className="bs-topbar__view-slot">
          {divider && <span className="bs-topbar__cluster-sep" aria-hidden />}
          <button
            className="bs-topbar__place bs-topbar__place--view"
            aria-pressed={skin === 'designer' && view === item.id}
            title={`${item.purpose}${hint(`designer.${item.id}`)}`}
            onClick={() => openDesignerView(item.id)}
          >{item.label}</button>
        </span>
      })}
    </nav>
    {context && <div className="bs-topbar__context">{context}</div>}
    <span className="bs-topbar__spacer" />
    <div className="bs-topbar__launchers" role="group" aria-label="Start an agent in a new pane">
      <LauncherProblemPopover />
      {menu && <LauncherMenu id={menu.id} x={menu.x} y={menu.y} onClose={closeMenu} />}
      {LAUNCHERS.map(({ id, label }) => {
        const override = launchers?.[id]
        return <button
          key={id}
          className={`bs-topbar__launcher bs-topbar__launcher--${id}`}
          aria-label={override?.label ?? `Start ${label} chat`}
          // The card says more than a tooltip can; a disabled button gets no hover, so it keeps one.
          title={override?.title}
          {...usageHover(id, null, menu !== null)}
          disabled={override?.disabled}
          onClick={() => { closeUsageCard(); (override?.onStart ?? (() => startLauncher(id)))() }}
          onContextMenu={event => { event.preventDefault(); closeUsageCard(); setMenu({ id, x: Math.min(event.clientX, window.innerWidth - 240), y: event.clientY + 6 }) }}
        ><svg className="bs-topbar__glyph" viewBox="0 0 16 16" width="14" height="14" aria-hidden><ProviderMarkPath id={id} /></svg><LimitUnderline provider={id} /></button>
      })}
      {showLocalQwenShortcut(localQwenPrefs) && <button
        className={`bs-topbar__launcher bs-topbar__launcher--qwen${skin === 'terminal' && qwenDockOpen ? ' bs-topbar__launcher--active' : ''}`}
        aria-label="Toggle Local Qwen (KC AI)"
        aria-pressed={skin === 'terminal' ? qwenDockOpen : view === 'qwen'}
        title={`Local Qwen (KC AI) at ${localQwenPrefs.url}. Opens the page from your own server; starts nothing.`}
        onClick={onLocalQwen}
      ><svg className="bs-topbar__glyph" viewBox="0 0 16 16" width="14" height="14" aria-hidden><ProviderMarkPath id="qwen" /></svg></button>}
    </div>
    <UsageCardHost />
    <AwayChip />
    {skin === 'terminal' && <NeedsYouChip />}
    {status}
    <button className="bs-topbar__icon" aria-label="Commands" title="Open command palette" onClick={openPalette}><span className="codicon codicon-search" aria-hidden /><kbd>{shortcutLabel(bindings.palette)}</kbd></button>
    <button className="bs-topbar__icon bs-topbar__icon--extra" aria-label="Shortcut cheat sheet" title={`Every keyboard shortcut on one screen${hint("shortcuts")}`} onClick={() => window.dispatchEvent(new Event('shortcuts:open'))}><span className="codicon codicon-keyboard" aria-hidden /></button>
    <button className="bs-topbar__icon" aria-label="Settings" title="Open settings" onClick={() => openSettings()}><span className="codicon codicon-settings-gear" aria-hidden /></button>
  </header>
}

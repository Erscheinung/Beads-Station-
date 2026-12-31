// Right-click on a pane. What is under the pointer comes first, then copying,
// layout, the agent in the pane, and the pane itself.
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import './PaneMenu.css'
import { closePaneMenu, openPaneThemeMenu, usePaneMenu, type PaneMenuState } from '../state/paneMenu'
import { canRestoreSplit, focusPane, movePaneToNewTab, paneThemeId, restoreSplit, splitActive, toggleZoom, unsplitToTabs, joinTabs, useTermPanes, useZoom, leavesOf, typeIntoActiveShell, type Leaf } from '../state/termPanes'
import { agentPanesBeside, runPaneAction, sendTextToPane, tokenAt } from '../lib/paneActions'
import { openToken, startQuickSelect } from '../state/keyModes'
import { copyText, findTerminalSession } from '../lib/terminalSessions'
import { dispatchCommand, shortcutLabel, useCommandBindings } from '../state/commands'
import { isTranscriptOpen, toggleTranscript, transcriptTarget } from '../state/paneTranscript'
import { closeFocusedPane } from './TerminalPanes'
import { startLauncher } from './TopBar'

interface Item {
  id: string
  label: string
  icon: string
  hint?: string
  danger?: boolean
  run: () => void
}

export function PaneMenu() {
  const menu = usePaneMenu()
  return menu?.kind === 'actions' ? <OpenPaneMenu key={`${menu.paneId}:${menu.x}:${menu.y}`} menu={menu} /> : null
}

const short = (text: string) => text.length > 34 ? `…${text.slice(-33)}` : text

function OpenPaneMenu({ menu }: { menu: PaneMenuState }) {
  const { paneId } = menu
  const panes = useTermPanes()
  const zoomed = useZoom()
  const bindings = useCommandBindings()
  const ref = useRef<HTMLDivElement>(null)
  const [place, setPlace] = useState({ left: menu.x, top: menu.y })
  const tab = panes.tabs.find(t => leavesOf(t.root).some(l => l.paneId === paneId))
  const leaf: Leaf | undefined = tab && leavesOf(tab.root).find(l => l.paneId === paneId)
  // Read once, when the menu opens: output may scroll the token away meanwhile.
  const [{ token, selection }] = useState(() => ({ token: tokenAt(paneId, menu.x, menu.y), selection: findTerminalSession(paneId)?.terminal.getSelection() ?? '' }))

  const groups = useMemo<Item[][]>(() => {
    if (!leaf || !tab) return []
    const live = !leaf.restored && !!findTerminalSession(paneId)
    const split = tab.root.kind === 'split'
    const key = (id: string) => bindings[id] ? shortcutLabel(bindings[id]) : undefined
    const command = (id: Parameters<typeof dispatchCommand>[0]) => () => dispatchCommand(id)
    const target = transcriptTarget(leaf)
    const targets = selection ? agentPanesBeside(paneId) : []
    return [
      token ? [
        { id: 'open', label: token.kind === 'link' ? 'Open link' : token.kind === 'path' ? `Open ${short(token.text)}` : `Copy ${short(token.text)}`, icon: token.kind === 'link' ? 'link-external' : token.kind === 'path' ? 'go-to-file' : 'copy', run: () => openToken(token, paneId) },
        ...(token.kind === 'link' || token.kind === 'path' ? [{ id: 'copyToken', label: token.kind === 'link' ? 'Copy link' : 'Copy path', icon: 'copy', run: () => copyText(token.text) }] : []),
      ] : [],
      live ? [
        ...(selection ? [{ id: 'copy', label: 'Copy', icon: 'copy', hint: shortcutLabel('Mod+C'), run: () => { void runPaneAction('copySelection', paneId) } }] : []),
        { id: 'paste', label: 'Paste', icon: 'clippy', hint: shortcutLabel('Mod+V'), run: () => { void runPaneAction('paste', paneId) } },
        ...targets.map(({ leaf: other, label }) => ({ id: `send-${other.paneId}`, label: `Paste selection into ${label}`, icon: 'arrow-right', run: () => sendTextToPane(other.paneId, selection) })),
        ...(selection ? [{ id: 'pin', label: 'Pin selection', icon: 'pin', run: command('pinSelection') }] : []),
        { id: 'lastOutput', label: 'Copy last command output', icon: 'output', run: () => { void runPaneAction('copyLastOutput', paneId) } },
        { id: 'quick', label: 'Pick text by letter', icon: 'symbol-key', hint: key('quickSelect'), run: startQuickSelect },
        { id: 'find', label: 'Find', icon: 'search', hint: key('findInPane'), run: command('findInPane') },
        { id: 'clear', label: 'Clear', icon: 'clear-all', run: () => { void runPaneAction('clear', paneId) } },
      ] : [],
      [
        { id: 'right', label: 'Split right', icon: 'split-horizontal', hint: `${shortcutLabel('Mod+P')} v`, run: () => splitActive('v') },
        { id: 'down', label: 'Split down', icon: 'split-vertical', hint: `${shortcutLabel('Mod+P')} s`, run: () => splitActive('h') },
        ...(split ? [
          { id: 'zoom', label: zoomed === paneId ? 'Show every pane' : 'Zoom this pane', icon: zoomed === paneId ? 'screen-normal' : 'screen-full', hint: `${shortcutLabel('Mod+P')} z`, run: toggleZoom },
          { id: 'tab', label: 'Move to its own tab', icon: 'link-external', run: () => { movePaneToNewTab(paneId) } },
          { id: 'unsplit', label: 'Unsplit to tabs', icon: 'layout-panel-off', hint: `${shortcutLabel('Mod+P')} u`, run: unsplitToTabs },
        ] : []),
        ...(canRestoreSplit() ? [{ id: 'restore', label: 'Bring the split back', icon: 'history', run: () => { restoreSplit() } }] : []),
        ...(panes.tabs.length > 1 ? [{ id: 'join', label: 'Join tabs into splits', icon: 'layers', run: joinTabs }] : []),
      ],
      [
        ...(target ? [{ id: 'transcript', label: isTranscriptOpen(paneId) ? 'Hide transcript' : 'Show transcript beside it', icon: 'book', run: () => toggleTranscript(paneId) }] : []),
        ...(leaf.agentCli && live ? [{ id: 'handoff', label: 'Save a handoff note', icon: 'note', run: command('saveHandoff') }] : []),
        ...(!leaf.agentCli ? (['claude', 'codex', 'gemini'] as const).map(id => ({ id: `start-${id}`, label: `Start ${id[0].toUpperCase()}${id.slice(1)} beside it`, icon: 'play', run: () => startLauncher(id) })) : []),
      ],
      [
        { id: 'folder', label: 'Show folder in Finder', icon: 'folder-opened', run: () => { void runPaneAction('revealFolder', paneId) } },
        { id: 'copyFolder', label: 'Copy folder path', icon: 'copy', run: () => { void runPaneAction('copyFolder', paneId) } },
        { id: 'theme', label: paneThemeId(paneId) ? 'Change pane theme' : 'Give this pane a theme', icon: 'symbol-color', run: () => openPaneThemeMenu(paneId, menu.x, menu.y) },
        { id: 'close', label: 'Close pane', icon: 'close', hint: `${shortcutLabel('Mod+P')} x`, danger: true, run: closeFocusedPane },
      ],
    ].filter(group => group.length > 0)
  }, [leaf, tab, token, selection, zoomed, paneId, bindings, panes.tabs.length, menu.x, menu.y])

  const flat = groups.flat()
  const [at, setAt] = useState(-1)

  useLayoutEffect(() => {
    const box = ref.current?.getBoundingClientRect()
    if (!box) return
    setPlace({ left: Math.max(8, Math.min(menu.x, window.innerWidth - box.width - 8)), top: Math.max(8, Math.min(menu.y, window.innerHeight - box.height - 8)) })
    ref.current?.focus()
  }, [menu.x, menu.y])

  const run = (item: Item) => {
    closePaneMenu()
    focusPane(paneId)
    item.run()
    // Splits, zoom and copy leave you typing where you were.
    if (!['find', 'close', 'theme', 'quick', 'start-gemini'].includes(item.id)) typeIntoActiveShell()
  }
  const latest = useRef({ at, flat, run })
  latest.current = { at, flat, run }

  // The pane went away under the menu: without this, an invisible menu would keep taking every key.
  const gone = !leaf
  useEffect(() => { if (gone) closePaneMenu() }, [gone])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const { at, flat, run } = latest.current
      if (flat.length === 0) return
      if (event.key === 'Escape') { closePaneMenu(); typeIntoActiveShell() }
      else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') setAt((at + (event.key === 'ArrowDown' ? 1 : at < 0 ? 0 : -1) + flat.length) % flat.length)
      else if (event.key === 'Enter' || event.key === ' ') { if (flat[at]) run(flat[at]) }
      else if (event.key.length === 1 && !event.metaKey && !event.ctrlKey) {
        // First letter: the next item that starts with it.
        const order = [...flat.keys()].map(i => (at + 1 + i) % flat.length)
        const next = order.find(i => flat[i].label.toLowerCase().startsWith(event.key.toLowerCase()))
        if (next !== undefined) setAt(next)
      } else return
      event.preventDefault()
      event.stopImmediatePropagation()
    }
    const onDown = (event: PointerEvent) => { if (!ref.current?.contains(event.target as Node)) closePaneMenu() }
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('blur', closePaneMenu)
    return () => { window.removeEventListener('keydown', onKey, true); window.removeEventListener('pointerdown', onDown, true); window.removeEventListener('blur', closePaneMenu) }
  }, [])

  if (!leaf) return null
  let index = -1
  return <div ref={ref} className="bs-pane-menu" role="menu" aria-label="Pane actions" tabIndex={-1} style={place} onContextMenu={event => event.preventDefault()}>
    {groups.map((group, groupIndex) => <Fragment key={group[0].id}>
      {groupIndex > 0 && <div className="bs-pane-menu__sep" role="separator" />}
      {group.map(item => {
        index += 1
        const mine = index
        return <button key={item.id} type="button" role="menuitem" data-active={at === mine || undefined} data-danger={item.danger || undefined}
          onPointerMove={() => { if (at !== mine) setAt(mine) }} onClick={() => run(item)}>
          <span className={`codicon codicon-${item.icon}`} aria-hidden /><span>{item.label}</span>{item.hint && <kbd aria-hidden>{item.hint}</kbd>}
        </button>
      })}
    </Fragment>)}
    {(leaf.agentCli || findTerminalSession(paneId)?.terminal.modes.mouseTrackingMode !== 'none') && <p className="bs-pane-menu__note">In Neovim and other programs that use the mouse, hold Option while right-clicking.</p>}
  </div>
}

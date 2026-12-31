// The leader menu: one tree of keys. useVimNav resolves key presses against it,
// WhichKey draws it, and Settings and the shortcut sheet list it, so the help
// can never say something the keys do not do.
//
// Keys here are typed after Space (outside a terminal or field) or after
// Cmd/Ctrl+P (anywhere). They never reach an editor or a shell.

import { COMMANDS, dispatchCommand, type CommandId } from './commands'
import { openDesignerView, type DesignerView } from './designerNav'
import { getSkin, setSkin } from './skin'
import { getUiPreferences, setUiPreferences } from './uiPreferences'
import { setFocused } from './vim'
import {
  activeTerminalPaneId, canRestoreSplit, cyclePane, equalizeSplits, focusLastPane, leavesOf, activeTabRoot, movePaneToNewTab, rotateSplit,
  newTab, restoreSplit, splitActive, switchTab, typeIntoActiveShell, unsplitToTabs,
} from './termPanes'
import { startPaneHints, startQuickSelect, startResizeMode, startRecipeHints, setPaneMark, jumpToPaneMark, listPaneMarks } from './keyModes'
import { toggleTheme } from './theme'

export interface LeaderNode {
  key: string
  label: string
  /** Heading the entry sits under in the sheet. */
  group: string
  run?: () => void
  children?: () => readonly LeaderNode[]
  /** May be run again with `.`; only layout and view moves are. */
  repeat?: boolean
  /** Leaves the keyboard where the command put it (a dialog, another view) instead of returning to the shell. */
  moves?: boolean
  /** Extra keys that do the same, not shown (tmux habits). */
  alias?: readonly string[]
  /** Only listed when true. */
  when?: () => boolean
}

const command = (id: CommandId) => () => dispatchCommand(id)
const paneCount = () => leavesOf(activeTabRoot()).length

function inTerminal(action: () => void): () => void {
  return () => { setSkin('terminal'); setFocused('terminal'); action() }
}

/** Focus means nothing in a hidden list, so show it first. */
function showExplorer(): void {
  const { view } = getUiPreferences()
  setSkin('terminal')
  setUiPreferences({ view: view === 'board' || view === 'both' ? 'both' : 'explorer', sidebarCollapsed: false })
  setFocused('sidebar')
}

const go = (view: DesignerView) => () => openDesignerView(view)
export function goToTerminal(): void {
  setSkin('terminal'); setFocused('terminal'); typeIntoActiveShell()
}

const GO: readonly LeaderNode[] = [
  { key: 't', label: 'Terminal', group: 'Go to', run: goToTerminal },
  { key: 'd', label: 'Desk', group: 'Go to', run: go('desk'), moves: true },
  { key: 's', label: 'Session', group: 'Go to', run: go('session'), moves: true },
  { key: 'h', label: 'History', group: 'Go to', run: go('history'), moves: true },
  { key: 'r', label: 'Requests', group: 'Go to', run: go('requests'), moves: true },
  { key: 'm', label: 'Bead map', group: 'Go to', run: go('graph'), moves: true },
  { key: 'a', label: 'Agents', group: 'Go to', run: go('agents'), moves: true },
  { key: 'l', label: 'Timeline', group: 'Go to', run: go('timeline'), moves: true },
  { key: 'p', label: 'Pinned', group: 'Go to', run: go('shelf'), moves: true },
  { key: 'b', label: 'Board', group: 'Beads', run: () => { setSkin('terminal'); command('showBoard')(); setFocused('board') }, moves: true },
  { key: 'e', label: 'Explorer', group: 'Beads', run: showExplorer, moves: true },
  { key: 'w', label: 'Next workspace', group: 'Workspaces', run: command('workspaceNext'), repeat: true },
  { key: 'W', label: 'Previous workspace', group: 'Workspaces', run: command('workspacePrevious'), repeat: true },
  { key: 'o', label: 'Open a folder', group: 'Workspaces', run: command('workspace'), moves: true },
]

const AGENTS: readonly LeaderNode[] = [
  { key: 'c', label: 'Start Claude', group: 'Start', run: command('launchClaude') },
  { key: 'x', label: 'Start Codex', group: 'Start', run: command('launchCodex') },
  { key: 'g', label: 'Start Gemini', group: 'Start', run: command('launchGemini') },
  { key: 'a', label: 'Claude chat pane', group: 'Start', run: command('agent'), moves: true },
  { key: 'b', label: 'Bring in a running agent', group: 'Start', run: command('bringInTerminal'), moves: true },
  { key: 'n', label: 'Next pane that needs you', group: 'Follow', run: command('notificationJump'), repeat: true },
  { key: 'i', label: 'Everything that needs you', group: 'Follow', run: command('notificationPanel'), moves: true },
  { key: 't', label: 'Transcript beside the pane', group: 'Follow', run: command('toggleTranscript') },
  { key: 'u', label: 'Usage left', group: 'Follow', run: () => window.dispatchEvent(new Event('usage:open')), moves: true },
  { key: 'h', label: 'Save a handoff note', group: 'Keep', run: command('saveHandoff') },
  { key: 'j', label: 'Prompt journal', group: 'Keep', run: command('openPromptJournal'), moves: true },
  { key: 's', label: 'Search every session', group: 'Keep', run: command('searchAllSessions'), moves: true },
  { key: 'C', label: 'Claude settings', group: 'Configure', run: command('agentConfigClaude'), moves: true },
  { key: 'X', label: 'Codex settings', group: 'Configure', run: command('agentConfigCodex'), moves: true },
  { key: 'G', label: 'Gemini settings', group: 'Configure', run: command('agentConfigGemini'), moves: true },
]

const PANES: readonly LeaderNode[] = [
  { key: 'v', label: 'Split right', group: 'Split', run: inTerminal(() => splitActive('v')), repeat: true },
  { key: 's', label: 'Split down', group: 'Split', run: inTerminal(() => splitActive('h')), repeat: true },
  { key: '=', label: 'Equal sizes', group: 'Split', run: inTerminal(equalizeSplits) },
  { key: 'o', label: 'Turn the split', group: 'Split', run: inTerminal(rotateSplit), repeat: true },
  { key: 'r', label: 'Resize with h j k l', group: 'Split', run: inTerminal(startResizeMode), moves: true },
  { key: 'h', label: 'Left', group: 'Move', run: command('focusLeft'), repeat: true },
  { key: 'j', label: 'Down', group: 'Move', run: command('focusDown'), repeat: true },
  { key: 'k', label: 'Up', group: 'Move', run: command('focusUp'), repeat: true },
  { key: 'l', label: 'Right', group: 'Move', run: command('focusRight'), repeat: true },
  { key: 'w', label: 'Next pane', group: 'Move', run: inTerminal(cyclePane), repeat: true },
  { key: 't', label: 'Move pane to its own tab', group: 'Arrange', run: inTerminal(() => { movePaneToNewTab(activeTerminalPaneId()) }) },
  { key: 'u', label: 'Unsplit to tabs', group: 'Arrange', run: inTerminal(unsplitToTabs), when: () => paneCount() > 1 },
  { key: 'U', label: 'Bring the split back', group: 'Arrange', run: inTerminal(() => { restoreSplit() }), when: canRestoreSplit },
  { key: 'J', label: 'Join tabs into splits', group: 'Arrange', run: command('joinTabs') },
  { key: 'f', label: 'Fullscreen', group: 'Arrange', run: command('fullscreen') },
]

const COPY: readonly LeaderNode[] = [
  { key: 'y', label: 'Pick a path, link or commit', group: 'Copy', run: inTerminal(startQuickSelect), moves: true },
  { key: 'o', label: 'Output of the last command', group: 'Copy', run: () => window.dispatchEvent(new CustomEvent('pane:action', { detail: { action: 'copyLastOutput' } })) },
  { key: 's', label: 'Everything on screen', group: 'Copy', run: () => window.dispatchEvent(new CustomEvent('pane:action', { detail: { action: 'copyScreen' } })) },
  { key: 'd', label: 'Folder of this pane', group: 'Copy', run: () => window.dispatchEvent(new CustomEvent('pane:action', { detail: { action: 'copyFolder' } })) },
  { key: 'p', label: 'Pin the selection', group: 'Keep', run: command('pinSelection') },
  { key: '[', label: 'Previous prompt', group: 'Scroll', run: () => window.dispatchEvent(new CustomEvent('pane:action', { detail: { action: 'promptPrevious' } })), repeat: true },
  { key: ']', label: 'Next prompt', group: 'Scroll', run: () => window.dispatchEvent(new CustomEvent('pane:action', { detail: { action: 'promptNext' } })), repeat: true },
]

const LOOK: readonly LeaderNode[] = [
  { key: 't', label: 'Next theme', group: 'Theme', run: toggleTheme, repeat: true },
  { key: 'T', label: 'Choose a theme', group: 'Theme', run: command('themes'), moves: true },
  { key: '+', label: 'Larger terminal text', group: 'Size', run: command('terminalFontLarger'), repeat: true, alias: ['='] },
  { key: '-', label: 'Smaller terminal text', group: 'Size', run: command('terminalFontSmaller'), repeat: true },
  { key: '0', label: 'Normal terminal text', group: 'Size', run: command('terminalFontReset') },
  { key: 'e', label: 'Show or hide the explorer', group: 'Layout', run: () => window.dispatchEvent(new CustomEvent('sidebar:toggle')) },
  { key: 'v', label: 'Choose what the window shows', group: 'Layout', run: command('layout'), moves: true },
  { key: 's', label: 'Idle scene now', group: 'Play', run: () => window.dispatchEvent(new Event('charm:scene')), moves: true },
  { key: 'g', label: 'Cat games', group: 'Play', run: () => window.dispatchEvent(new Event('charm:games')), moves: true },
]

const LETTERS = 'abcdefghijklmnopqrstuvwxyz'

/** `'` then a letter jumps to a marked pane, in any workspace. */
function markTargets(): LeaderNode[] {
  return listPaneMarks().map(mark => ({ key: mark.letter, label: mark.label, group: 'Marked panes', run: () => { jumpToPaneMark(mark.letter) } }))
}

export const LEADER_ROOT: readonly LeaderNode[] = [
  { key: 'v', label: 'Split right', group: 'Panes', run: inTerminal(() => splitActive('v')), repeat: true, alias: ['|'] },
  { key: 's', label: 'Split down', group: 'Panes', run: inTerminal(() => splitActive('h')), repeat: true, alias: ['-'] },
  { key: 'x', label: 'Close pane', group: 'Panes', run: inTerminal(command('closePane')), moves: true },
  { key: 'z', label: 'Zoom pane', group: 'Panes', run: command('zoomPane'), repeat: true },
  { key: 'u', label: 'Unsplit or resplit', group: 'Panes', run: inTerminal(() => { if (paneCount() > 1) unsplitToTabs(); else restoreSplit() }) },
  { key: 'w', label: 'More pane moves', group: 'Panes', children: () => PANES },
  { key: 'f', label: 'Pane by letter', group: 'Move', run: inTerminal(startPaneHints), moves: true },
  { key: 'Space', label: 'Last pane', group: 'Move', run: inTerminal(() => { focusLastPane() }) },
  { key: 't', label: 'New tab', group: 'Move', run: inTerminal(newTab), repeat: true },
  { key: '1–9', label: 'Go to tab', group: 'Move' },
  { key: 'm', label: 'Mark this pane', group: 'Move', children: () => [...LETTERS].map(letter => ({ key: letter, label: '', group: 'Type any letter', run: () => setPaneMark(letter, activeTerminalPaneId()) })) },
  { key: "'", label: 'Jump to a mark', group: 'Move', children: markTargets, when: () => listPaneMarks().length > 0 },
  { key: 'a', label: 'Agents', group: 'Work', children: () => AGENTS },
  { key: 'n', label: 'Next that needs you', group: 'Work', run: command('notificationJump'), repeat: true },
  { key: 'g', label: 'Go to a view', group: 'Work', children: () => GO },
  { key: 'y', label: 'Copy', group: 'Work', children: () => COPY },
  { key: '/', label: 'Find in this pane', group: 'Work', run: command('findInPane'), moves: true },
  { key: 'r', label: 'Recipes', group: 'Work', run: startRecipeHints, moves: true },
  { key: 'e', label: 'Files', group: 'App', run: command('files') },
  { key: 'b', label: 'Browser pane', group: 'App', run: command('browser'), moves: true },
  { key: 'k', label: 'Every command', group: 'App', run: command('palette'), moves: true },
  { key: 'p', label: 'Next workspace', group: 'App', run: command('workspaceNext'), repeat: true },
  { key: 'l', label: 'Look and play', group: 'App', children: () => LOOK },
  { key: ',', label: 'Settings', group: 'App', run: command('settings'), moves: true },
  { key: '?', label: 'Every shortcut', group: 'App', run: command('shortcuts'), moves: true },
  { key: '.', label: 'Repeat last', group: 'App' },
]

/** The entries of a layer; an unknown path gives the root. */
export function leaderLayer(path: readonly string[]): readonly LeaderNode[] {
  let nodes: readonly LeaderNode[] = LEADER_ROOT
  for (const key of path) {
    const next = nodes.find(node => node.key === key)?.children?.()
    if (!next) return LEADER_ROOT
    nodes = next
  }
  return nodes.filter(node => !node.when || node.when())
}

/** "Agents", "Go to a view": the headings of the layers above the current one. */
export function leaderTrail(path: readonly string[]): string[] {
  const trail: string[] = []
  let nodes: readonly LeaderNode[] = LEADER_ROOT
  for (const key of path) {
    const node = nodes.find(n => n.key === key)
    if (!node?.children) break
    trail.push(node.label)
    nodes = node.children()
  }
  return trail
}

export type LeaderResult =
  | { kind: 'layer'; path: string[] }
  | { kind: 'ran'; moves: boolean }
  | { kind: 'unknown' }

let last: LeaderNode | null = null
export function __resetLeaderForTest(): void { last = null }

/** Resolve one key in a layer and run it. The caller owns arming and focus. */
export function pressLeaderKey(path: readonly string[], key: string): LeaderResult {
  const wanted = key === ' ' ? 'Space' : key
  if (path.length === 0 && /^[1-9]$/.test(wanted)) {
    inTerminal(() => switchTab(Number(wanted) - 1))()
    return { kind: 'ran', moves: false }
  }
  if (path.length === 0 && wanted === '.') {
    if (!last?.run) return { kind: 'unknown' }
    last.run()
    return { kind: 'ran', moves: !!last.moves }
  }
  const node = leaderLayer(path).find(entry => entry.key === wanted || entry.alias?.includes(wanted))
  if (!node) return { kind: 'unknown' }
  if (node.children) return { kind: 'layer', path: [...path, node.key] }
  if (!node.run) return { kind: 'unknown' }
  node.run()
  if (node.repeat) last = node
  return { kind: 'ran', moves: !!node.moves || (getSkin() === 'designer') }
}

/** Every chord as text, for Settings and the shortcut sheet: "g h" and "History". */
export function leaderChords(): { section: string; chord: string; label: string }[] {
  const rows: { section: string; chord: string; label: string }[] = []
  for (const node of LEADER_ROOT) {
    if (node.key === 'm' || node.key === "'" || !node.children) { rows.push({ section: node.group, chord: node.key, label: node.label }); continue }
    for (const child of node.children()) rows.push({ section: node.label, chord: `${node.key} ${child.key}`, label: child.label })
  }
  return rows
}

/** Guard for tests: every command id used above exists. */
export function leaderCommandIds(): string[] { return COMMANDS.map(c => c.id) }

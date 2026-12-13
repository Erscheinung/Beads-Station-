import { useSyncExternalStore } from 'react'
import { openPalette } from './palette'
import { openSettings } from './settings'
import { persistDurableUserConfigKey } from '../lib/durableUserConfig'

export const COMMANDS = [
  { id: 'palette', label: 'Command palette', binding: 'Mod+K' },
  { id: 'settings', label: 'Settings', binding: 'Mod+,' },
  { id: 'workspace', label: 'Open workspace' },
  { id: 'initializeBeads', label: 'Initialize Beads in workspace', repo: true },
  { id: 'projects', label: 'Switch project' },
  { id: 'newIssue', label: 'New issue', repo: true },
  { id: 'quickRequest', label: 'New request (quick capture)', binding: 'Mod+Shift+N', repo: true },
  { id: 'ready', label: 'Claim ready', repo: true },
  { id: 'grep', label: 'Search beads / issue explorer', repo: true },
  { id: 'toggleTheme', label: 'Toggle theme' },
  { id: 'themes', label: 'Choose theme' },
  { id: 'layout', label: 'View settings' },
  { id: 'showBoard', label: 'Show board' },
  { id: 'designer', label: 'Go to Designer' },
  { id: 'terminal', label: 'Go to Terminal' },
  { id: 'toggleSkin', label: 'Switch between Terminal and Designer', binding: 'Mod+Shift+D' },
  { id: 'designer.requests', label: 'Designer: Requests' },
  { id: 'designer.session', label: 'Designer: Session' },
  // Command+Y is "show history" in browsers.
  { id: 'designer.history', label: 'Designer: History (past conversations)', binding: 'Mod+Y' },
  { id: 'designer.shelf', label: 'Designer: Pinned context' },
  { id: 'designer.graph', label: 'Designer: Bead map' },
  { id: 'designer.agents', label: 'Designer: Agents' },
  { id: 'designer.timeline', label: 'Designer: Timeline' },
  { id: 'shortcuts', label: 'Keyboard shortcuts', binding: 'Mod+/' },
  { id: 'newTab', label: 'New terminal tab', repo: true },
  { id: 'splitH', label: 'Split terminal horizontally', repo: true },
  { id: 'splitV', label: 'Split terminal vertically', repo: true },
  { id: 'unsplit', label: 'Unsplit terminal to tabs (keep sessions)', repo: true },
  { id: 'restoreSplit', label: 'Restore the split layout before unsplit (keep sessions)', repo: true },
  { id: 'joinTabs', label: 'Join terminal tabs into splits (keep sessions)', repo: true },
  { id: 'toggleTranscript', label: 'Toggle transcript beside the focused agent pane', repo: true },
  { id: 'closePane', label: 'Close focused terminal pane', repo: true },
  { id: 'zoomPane', label: 'Zoom / restore terminal pane', repo: true },
  { id: 'fullscreen', label: 'Fullscreen terminal focus', binding: 'Mod+Shift+Enter', repo: true },
  { id: 'focusLeft', label: 'Focus terminal pane left', binding: 'Mod+Shift+ArrowLeft', repo: true },
  { id: 'focusRight', label: 'Focus terminal pane right', binding: 'Mod+Shift+ArrowRight', repo: true },
  { id: 'focusUp', label: 'Focus terminal pane up', binding: 'Mod+Shift+ArrowUp', repo: true },
  { id: 'focusDown', label: 'Focus terminal pane down', binding: 'Mod+Shift+ArrowDown', repo: true },
  // The same four moves on the home row, as in Hyprland and Neovim window keys.
  { id: 'focusLeftVim', label: 'Focus terminal pane left (H)', binding: 'Mod+Shift+H', repo: true },
  { id: 'focusDownVim', label: 'Focus terminal pane down (J)', binding: 'Mod+Shift+J', repo: true },
  { id: 'focusUpVim', label: 'Focus terminal pane up (K)', binding: 'Mod+Shift+K', repo: true },
  { id: 'focusRightVim', label: 'Focus terminal pane right (L)', binding: 'Mod+Shift+L', repo: true },
  { id: 'resizeLeft', label: 'Resize terminal split left', binding: 'Ctrl+Shift+ArrowLeft', repo: true },
  { id: 'resizeRight', label: 'Resize terminal split right', binding: 'Ctrl+Shift+ArrowRight', repo: true },
  { id: 'resizeUp', label: 'Resize terminal split up', binding: 'Ctrl+Shift+ArrowUp', repo: true },
  { id: 'resizeDown', label: 'Resize terminal split down', binding: 'Ctrl+Shift+ArrowDown', repo: true },
  { id: 'terminalFontLarger', label: 'Terminal text larger', binding: 'Mod+=' },
  { id: 'terminalFontSmaller', label: 'Terminal text smaller', binding: 'Mod+-' },
  { id: 'terminalFontReset', label: 'Terminal text default size', binding: 'Mod+0' },
  // The whole window (top bar, Designer, panes) scales like a browser zoom.
  { id: 'uiZoomIn', label: 'Zoom the whole window in', binding: 'Mod+Shift+=' },
  { id: 'uiZoomOut', label: 'Zoom the whole window out', binding: 'Mod+Shift+-' },
  { id: 'uiZoomReset', label: 'Whole window back to 100%', binding: 'Mod+Shift+0' },
  { id: 'notificationJump', label: 'Jump to latest pane notification', binding: 'Mod+Shift+U' },
  { id: 'notificationPanel', label: 'Show waiting panes', binding: 'Mod+I' },
  // Command+F is the macOS find shortcut. Control+F stays with the shell and editors (readline, nvim page-down).
  { id: 'findInPane', label: 'Find in this pane or conversation', binding: 'Mod+F' },
  { id: 'searchAllSessions', label: 'Search all sessions (every folder, Claude and Codex)', binding: 'Mod+Shift+Y' },
  { id: 'findInWorkspace', label: 'Find in all panes of this workspace', binding: 'Mod+Shift+F', repo: true },
  { id: 'notificationsClear', label: 'Clear pane notifications' },
  { id: 'checkForUpdates', label: 'Check for updates' },
  { id: 'pinSelection', label: 'Pin selected text (terminal or page) to Pinned', repo: true },
  { id: 'saveHandoff', label: 'Save handoff note for the focused agent (no model call)' },
  { id: 'openPromptJournal', label: 'Open prompt journal (every prompt sent to agents)' },
  { id: 'launchClaude', label: 'Start Claude Code in a terminal pane', repo: true },
  { id: 'launchCodex', label: 'Start Codex in a terminal pane', repo: true },
  { id: 'launchGemini', label: 'Start Gemini in a terminal pane', repo: true },
  { id: 'bringInTerminal', label: 'Bring in a terminal…' },
  { id: 'agentConfigClaude', label: 'Claude Code configuration (settings, CLAUDE.md, agents, skills, MCP)' },
  { id: 'agentConfigCodex', label: 'Codex configuration (config.toml, AGENTS.md, agents, skills)' },
  { id: 'agentConfigGemini', label: 'Gemini / Antigravity configuration (settings, GEMINI.md, MCP)' },
  { id: 'chatPanel', label: 'Open the chat panel', repo: true },
  { id: 'agent', label: 'New Claude agent pane', repo: true },
  { id: 'files', label: 'Open files explorer', repo: true },
  { id: 'browser', label: 'Open browser pane', binding: 'Mod+Shift+B', repo: true },
  { id: 'expand', label: 'Expand all beads', repo: true },
  { id: 'collapse', label: 'Collapse bead groups', repo: true },
  { id: 'hideExplorer', label: 'Collapse explorer' },
  { id: 'workspacePrevious', label: 'Previous workspace', binding: 'Mod+[' },
  { id: 'workspaceNext', label: 'Next workspace', binding: 'Mod+]' },
  { id: 'closeWorkspace', label: 'Close workspace', binding: 'Mod+Shift+W', repo: true },
  { id: 'workspaceMoveLeft', label: 'Move workspace tab left', repo: true },
  { id: 'workspaceMoveRight', label: 'Move workspace tab right', repo: true },
  { id: 'terminalPrevious', label: 'Previous terminal tab', binding: 'Mod+Shift+[', repo: true },
  { id: 'terminalNext', label: 'Next terminal tab', binding: 'Mod+Shift+]', repo: true },
  { id: 'terminalMoveLeft', label: 'Move terminal tab left', repo: true },
  { id: 'terminalMoveRight', label: 'Move terminal tab right', repo: true },
  ...Array.from({ length: 9 }, (_, index) => ({
    id: `workspaceSelect${index + 1}`,
    label: `Select workspace ${index + 1}`,
    binding: `Mod+${index + 1}`,
  })),
  ...Array.from({ length: 9 }, (_, index) => ({
    id: `terminalSelect${index + 1}`,
    label: `Select terminal tab ${index + 1}`,
    // Command+Shift+3/4/5 are the macOS screenshot keys.
    binding: `Ctrl+Shift+${index + 1}`,
    repo: true,
  })),
] satisfies { id: string; label: string; binding?: string; repo?: boolean }[]
export type CommandId = typeof COMMANDS[number]['id'] | `recipe:${string}`

export interface LeaderShortcut {
  key: string
  label: string
}

// Leader chords are intentionally not configurable: they are the small,
// context-sensitive navigation layer used to keep editor and shell input
// untouched. These tables are the single source for WhichKey and Settings.
export const LEADER_SHORTCUTS: Record<'global' | 'terminal', readonly LeaderShortcut[]> = {
  global: [
    { key: 'p', label: 'Cycle project' },
    { key: 'k', label: 'Command palette' },
    { key: 'g', label: 'Go to a view… (t r s h p m a l)' },
    { key: '\\', label: 'Toggle explorer' },
    { key: 'b', label: 'Focus board' },
    { key: 'c', label: 'Focus chat' },
    { key: 's', label: 'Focus sidebar' },
    { key: 'a', label: 'New agent pane' },
    { key: 'e', label: 'Open files explorer' },
    { key: 'q', label: 'Quit' },
  ],
  terminal: [
    { key: 'g', label: 'Go to a view… (t r s h p m a l)' },
    { key: 's', label: 'Split terminal horizontally' },
    { key: 'v', label: 'Split terminal vertically' },
    { key: 't', label: 'New terminal tab' },
    { key: 'z', label: 'Zoom / restore terminal pane' },
    { key: 'a', label: 'New agent pane' },
    { key: 'e', label: 'Open files explorer' },
    { key: 'x', label: 'Close focused terminal pane' },
    { key: 'b', label: 'Focus board' },
    { key: 'c', label: 'Focus chat' },
    { key: 'p', label: 'Cycle project' },
    { key: '1–9', label: 'Switch terminal tab' },
  ],
}
const KEY = 'beads-station.command-bindings.v1'
// Defaults before 0.1.7. Option changes the character a key reports on macOS
// and Shift changes it on digits and punctuation, so several of these could
// never fire. A saved copy of one is not a user choice: it moves to the new default.
const RETIRED_DEFAULTS = new Set([
  ...['Left', 'Right', 'Up', 'Down'].flatMap(side => [`Mod+Alt+Arrow${side}`, `Mod+Alt+Shift+Arrow${side}`]),
  'Mod+Alt+[', 'Mod+Alt+]',
  ...Array.from({ length: 9 }, (_, index) => `Mod+Alt+${index + 1}`),
  ...Array.from({ length: 9 }, (_, index) => `Mod+Shift+${index + 1}`),
  // 0.2.1: the browser pane moved to Mod+Shift+B so H/J/K/L can move between panes.
  'Mod+Shift+L',
])
const RECIPE_KEY = 'beads-station.recipe-bindings.v1'
const defaults: Record<string, string> = Object.fromEntries(COMMANDS.map(c => [c.id, ('binding' in c ? c.binding : '') || '']))
let bindings = { ...defaults }
let recipeBindings: Record<string, { label: string; binding: string }> = {}
// Commands with no saved entry are new since the user last changed a shortcut.
const unsavedIds = new Set(Object.keys(defaults))
try {
  const saved = JSON.parse(localStorage.getItem(KEY) || '{}')
  for (const id of Object.keys(defaults)) {
    if (typeof saved[id] !== 'string') continue
    if (RETIRED_DEFAULTS.has(saved[id]) && saved[id] !== defaults[id]) continue
    bindings[id] = saved[id]
    unsavedIds.delete(id)
  }
  // A command added by an update must not take a shortcut the user already
  // assigned: the new default yields, never the user's choice.
  if (unsavedIds.size < Object.keys(defaults).length) {
    const chosen = new Set(Object.keys(defaults).filter(id => !unsavedIds.has(id)).map(id => bindings[id]))
    for (const id of unsavedIds) if (bindings[id] && chosen.has(bindings[id])) bindings[id] = ''
  }
  for (const id of Object.keys(defaults)) if (bindingError(id, bindings[id])) bindings[id] = ''
} catch { /* optional storage */ }
try {
  const saved = JSON.parse(localStorage.getItem(RECIPE_KEY) || '{}')
  if (saved && typeof saved === 'object') {
    for (const [id, value] of Object.entries(saved)) {
      if (typeof value === 'object' && value !== null && typeof (value as { label?: unknown }).label === 'string' && typeof (value as { binding?: unknown }).binding === 'string') {
        recipeBindings[id] = { label: (value as { label: string }).label, binding: (value as { binding: string }).binding }
      }
    }
  }
  // The same rule for recipe shortcuts recorded before a command existed.
  const recipeChosen = new Set(Object.values(recipeBindings).map(value => value.binding))
  for (const id of unsavedIds) if (bindings[id] && recipeChosen.has(bindings[id])) bindings[id] = ''
} catch { /* optional storage */ }
const listeners = new Set<() => void>()
export function useCommandBindings() {
  return useSyncExternalStore(l => { listeners.add(l); return () => { listeners.delete(l) } }, () => bindings)
}
export function getBinding(id: string) { return bindings[id] || '' }
export function getRecipeBinding(recipeId: string) { return recipeBindings[recipeId]?.binding || '' }
export function getRecipeBindings() { return { ...recipeBindings } }
const isMac = () => /Mac|iPhone|iPad/.test(navigator.platform)
export function shortcutLabel(binding: string) {
  return binding.replace(/^Ctrl/, '\u2303').replace('Mod', isMac() ? '\u2318' : 'Ctrl').replace(/\+/g, ' ')
}
/**
 * The chord an event spells. `Mod` is Command on macOS and Control elsewhere.
 * On macOS a Control chord is spelled `Ctrl`: Command+Tab, Command+Space and
 * friends belong to the system and never reach the app, so Control is the
 * only way to bind Tab there.
 */
const PUNCTUATION_CODES: Record<string, string> = {
  BracketLeft: '[', BracketRight: ']', Minus: '-', Equal: '=', Comma: ',', Period: '.',
  Slash: '/', Backslash: '\\', Semicolon: ';', Quote: "'", Backquote: '`',
}
/** The key's own name. Shift and Option rewrite `key` (Shift+1 is `!`, Option+[ is a quote mark). */
function bindingKey(e: KeyboardEvent): string {
  const code = e.code ?? ''
  const digit = /^Digit(\d)$/.exec(code)?.[1]
  if (e.shiftKey || e.altKey) {
    if (digit) return digit
    if (PUNCTUATION_CODES[code]) return PUNCTUATION_CODES[code]
  }
  const letter = /^Key([A-Z])$/.exec(code)?.[1]
  if (e.altKey && letter) return letter
  return e.key.length === 1 ? e.key.toUpperCase() : e.key
}
export function eventBinding(e: KeyboardEvent, mac = isMac()): string {
  if (!(e.metaKey || e.ctrlKey) || (e.metaKey && e.ctrlKey) || ['Control', 'Meta', 'Alt', 'Shift'].includes(e.key)) return ''
  const modifier = mac && e.ctrlKey ? 'Ctrl' : 'Mod'
  return [modifier, ...(e.altKey ? ['Alt'] : []), ...(e.shiftKey ? ['Shift'] : []), bindingKey(e)].join('+')
}
export function bindingError(id: string, binding: string): string | null {
  if (!binding) return null
  if (!/^(Mod|Ctrl)\+(Alt\+)?(Shift\+)?([^+]|Enter|Tab|ArrowUp|ArrowDown|ArrowLeft|ArrowRight)$/.test(binding)) return 'Use Command or Control with a letter, number, punctuation key, Tab, Enter or an arrow.'
  // Control+letter is how a shell receives Ctrl-C, Ctrl-R, Ctrl-K and the rest.
  if (/^Ctrl\+[^+]$/.test(binding)) return 'Control with a single key is left to the shell. Add Shift or Option, or use Command.'
  if (['Mod+P', 'Mod+W', 'Mod+Q', 'Mod+C', 'Mod+V', 'Mod+X', 'Mod+A', 'Mod+Z', 'Mod+Shift+Z', 'Mod+R'].includes(binding)) return 'Reserved for pane controls, editing, or the application.'
  const conflict = COMMANDS.find(c => c.id !== id && bindings[c.id] === binding)
  if (conflict) return `Already assigned to ${conflict.label}.`
  const recipeConflict = Object.entries(recipeBindings).find(([recipeId, value]) => recipeId !== id && value.binding === binding)
  return recipeConflict ? `Already assigned to recipe ${recipeConflict[1].label}.` : null
}
export function setBinding(id: string, binding: string): string | null {
  if (!(id in defaults)) return 'Unknown command.'
  const error = bindingError(id, binding)
  if (error) return error
  bindings = { ...bindings, [id]: binding }
  try { localStorage.setItem(KEY, JSON.stringify(bindings)) } catch { /* optional storage */ }
  persistDurableUserConfigKey(KEY)
  listeners.forEach(l => l())
  return null
}
export function resetBindings() {
  bindings = { ...defaults }
  try { localStorage.removeItem(KEY) } catch { /* optional storage */ }
  persistDurableUserConfigKey(KEY)
  listeners.forEach(l => l())
}
function commandFor(binding: string): CommandId | undefined {
  const command = COMMANDS.find(c => bindings[c.id] === binding)?.id
  if (command) return command
  const recipe = Object.entries(recipeBindings).find(([, value]) => value.binding === binding)
  return recipe ? `recipe:${recipe[0]}` : undefined
}
export function matchedCommand(e: KeyboardEvent, mac = isMac()): CommandId | undefined {
  if (e.isComposing) return
  const binding = eventBinding(e, mac)
  if (!binding) return undefined
  const exact = commandFor(binding)
  if (exact || !binding.startsWith('Ctrl+')) return exact
  // macOS Control chord with no binding of its own. Control+key stays with
  // the shell; with Shift or Option it also answers to the Command binding.
  if (/^Ctrl\+[^+]$/.test(binding)) return undefined
  return commandFor(`Mod${binding.slice('Ctrl'.length)}`)
}
export function dispatchCommand(id: CommandId) {
  if (id === 'palette') { openPalette(); return }
  if (id === 'settings') { openSettings(); return }
  if (id === 'shortcuts') { window.dispatchEvent(new Event('shortcuts:open')); return }
  if (id === 'fullscreen') { window.dispatchEvent(new CustomEvent('terminal:focus-toggle')); return }
  if (id.startsWith('recipe:')) {
    window.dispatchEvent(new CustomEvent('recipe:run-binding', { detail: { recipeId: id.slice('recipe:'.length) } }))
    return
  }
  window.dispatchEvent(new CustomEvent('bs:command', { detail: id }))
}

/** Store recipe shortcuts alongside the normal binding registry so the one
 * global key handler can invoke them without a second keyboard listener. */
export function setRecipeBinding(recipeId: string, label: string, binding: string): string | null {
  const error = bindingError(recipeId, binding)
  if (error) return error
  recipeBindings = { ...recipeBindings, [recipeId]: { label, binding } }
  try { localStorage.setItem(RECIPE_KEY, JSON.stringify(recipeBindings)) } catch { /* optional storage */ }
  persistDurableUserConfigKey(RECIPE_KEY)
  listeners.forEach(l => l())
  return null
}

export function clearRecipeBinding(recipeId: string): void {
  if (!recipeBindings[recipeId]) return
  const next = { ...recipeBindings }
  delete next[recipeId]
  recipeBindings = next
  try { localStorage.setItem(RECIPE_KEY, JSON.stringify(recipeBindings)) } catch { /* optional storage */ }
  persistDurableUserConfigKey(RECIPE_KEY)
  listeners.forEach(l => l())
}

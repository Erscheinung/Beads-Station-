// Short modal key layers over the terminal: pane letters, quick select and
// resize. While one is open it takes every key press before xterm or the app's
// own shortcuts see it; closing it hands the keyboard back. Nothing listens
// while no mode is open.

import { useSyncExternalStore } from 'react'
import {
  activeTabRoot, activeTerminalPaneId, equalizeSplits, focusPane, leavesOf, locatePane, resizePane, swapPanes, typeIntoActiveShell,
} from './termPanes'
import { showPane } from './paneNotifications'
import { copyText, findTerminalSession, type ScreenToken } from '../lib/terminalSessions'
import { openInEditor } from '../lib/openInEditor'
import { openExternal } from '../lib/openExternal'
import { recipeStore, startRecipeReplay } from './recipeIntegration'

export interface HintBox { label: string; left: number; top: number; width: number; height: number; text?: string }
export type KeyMode =
  | { kind: 'panes'; hints: (HintBox & { paneId: string })[] }
  | { kind: 'select'; paneId: string; hints: (HintBox & { token: ScreenToken })[]; typed: string }
  | { kind: 'resize' }
  | { kind: 'recipes'; items: { label: string; id: string; name: string }[] }

let mode: KeyMode | null = null
/** What the last mode did, shown briefly: "Copied src/App.tsx". */
let notice: string | null = null
let noticeTimer: ReturnType<typeof setTimeout> | null = null
const listeners = new Set<() => void>()
const emit = () => listeners.forEach(listener => listener())
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }

export function useKeyMode(): KeyMode | null { return useSyncExternalStore(subscribe, () => mode, () => mode) }
export function useKeyNotice(): string | null { return useSyncExternalStore(subscribe, () => notice, () => notice) }
export function getKeyMode(): KeyMode | null { return mode }

export function showKeyNotice(text: string): void {
  notice = text
  if (noticeTimer) clearTimeout(noticeTimer)
  noticeTimer = setTimeout(() => { notice = null; noticeTimer = null; emit() }, 1600)
  emit()
}

// Home row first, then the keys next to it.
export const HINT_KEYS = 'asdfjklghqwertyuiopzxcvbnm'

/** `count` labels, one letter each while they fit, otherwise two each, so no label is the start of another. */
export function hintLabels(count: number, keys = HINT_KEYS): string[] {
  if (count <= keys.length) return [...keys.slice(0, count)]
  const pairs: string[] = []
  for (const first of keys) for (const second of keys) { pairs.push(first + second); if (pairs.length === count) return pairs }
  return pairs
}

function onKey(event: KeyboardEvent): void {
  if (!mode) return
  if (['Shift', 'Control', 'Alt', 'Meta'].includes(event.key)) return
  // A shortcut is not an answer to the mode: close it and let the shortcut through.
  if (event.metaKey || event.ctrlKey || event.altKey) { closeKeyMode(); return }
  event.preventDefault()
  event.stopImmediatePropagation()
  if (event.key === 'Escape') { closeKeyMode(); return }
  if (mode.kind === 'panes') paneKey(mode, event.key)
  else if (mode.kind === 'select') selectKey(mode, event.key)
  else if (mode.kind === 'resize') resizeKey(event.key)
  else recipeKey(mode, event.key)
}
const onPointer = () => closeKeyMode()

function open(next: KeyMode): void {
  if (!mode) {
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('pointerdown', onPointer, true)
    window.addEventListener('resize', onPointer)
  }
  mode = next
  emit()
}

/** Close the open mode and give the keyboard back to the shell. */
export function closeKeyMode(returnToShell = true): void {
  if (!mode) return
  mode = null
  window.removeEventListener('keydown', onKey, true)
  window.removeEventListener('pointerdown', onPointer, true)
  window.removeEventListener('resize', onPointer)
  emit()
  if (returnToShell) typeIntoActiveShell()
}

// ---- pane letters -------------------------------------------------------

const paneElement = (paneId: string) => document.querySelector<HTMLElement>(`[data-pane-id="${CSS.escape(paneId)}"]`)

/** Coming from the Designer, the panes are only in the page a frame or two later. */
function whenShown(run: () => void, tries = 20): void {
  const element = paneElement(activeTerminalPaneId())
  if (element || tries === 0) run()
  else requestAnimationFrame(() => whenShown(run, tries - 1))
}

export function startPaneHints(): void { whenShown(showPaneHints) }
function showPaneHints(): void {
  const leaves = leavesOf(activeTabRoot())
  if (leaves.length < 2) { showKeyNotice('Only one pane in this tab'); typeIntoActiveShell(); return }
  const labels = hintLabels(leaves.length)
  const hints = leaves.flatMap((leaf, index) => {
    const rect = paneElement(leaf.paneId)?.getBoundingClientRect()
    return rect ? [{ paneId: leaf.paneId, label: labels[index], left: rect.left, top: rect.top, width: rect.width, height: rect.height }] : []
  })
  if (hints.length < 2) return
  open({ kind: 'panes', hints })
}

function paneKey(current: Extract<KeyMode, { kind: 'panes' }>, key: string): void {
  const hint = current.hints.find(item => item.label === key.toLowerCase())
  if (!hint) { closeKeyMode(); return }
  if (key !== key.toLowerCase()) swapPanes(activeTerminalPaneId(), hint.paneId)
  else focusPane(hint.paneId)
  closeKeyMode()
}

// ---- quick select -------------------------------------------------------

export function startQuickSelect(): void { whenShown(showQuickSelect) }
function showQuickSelect(): void {
  const paneId = activeTerminalPaneId()
  const tokens = findTerminalSession(paneId)?.screenTokens() ?? []
  if (tokens.length === 0) { showKeyNotice('No path, link or commit on screen'); typeIntoActiveShell(); return }
  // The bottom of the screen is the newest, so it gets the easiest letters.
  const labels = hintLabels(tokens.length)
  const hints = [...tokens].reverse().map((token, index) => ({ token, label: labels[index], left: token.left, top: token.top, width: token.width, height: token.height, text: token.text }))
  open({ kind: 'select', paneId, hints, typed: '' })
}

function selectKey(current: Extract<KeyMode, { kind: 'select' }>, key: string): void {
  if (key.length !== 1) return
  const typed = current.typed + key.toLowerCase()
  const left = current.hints.filter(hint => hint.label.startsWith(typed))
  if (left.length === 0) { closeKeyMode(); return }
  const hit = left.find(hint => hint.label === typed)
  if (!hit) { open({ ...current, typed }); return }
  const { token } = hit
  closeKeyMode()
  if (key !== key.toLowerCase()) openToken(token, current.paneId)
  else { copyText(token.text); showKeyNotice(`Copied ${token.text}`) }
}

export function openToken(token: ScreenToken, paneId: string): void {
  if (token.kind === 'link') openExternal(token.text)
  else if (token.kind === 'path' && token.file) {
    const leaf = leavesOf(activeTabRoot()).find(item => item.paneId === paneId)
    void openInEditor(token.file, { ptyId: findTerminalSession(paneId)?.id ?? null, cwd: leaf?.cwd ?? '' })
  } else { copyText(token.text); showKeyNotice(`Copied ${token.text}`) }
}

// ---- resize -------------------------------------------------------------

export function startResizeMode(): void {
  if (leavesOf(activeTabRoot()).length < 2) { showKeyNotice('Nothing to resize: one pane in this tab'); typeIntoActiveShell(); return }
  open({ kind: 'resize' })
}

const RESIZE_KEYS: Record<string, 'left' | 'right' | 'up' | 'down'> = {
  h: 'left', j: 'down', k: 'up', l: 'right', ArrowLeft: 'left', ArrowDown: 'down', ArrowUp: 'up', ArrowRight: 'right',
}

function resizeKey(key: string): void {
  if (RESIZE_KEYS[key]) { resizePane(RESIZE_KEYS[key]); return }
  if (key === '=') { equalizeSplits(); return }
  closeKeyMode()
}

// ---- recipes ------------------------------------------------------------

export function startRecipeHints(): void {
  const recipes = recipeStore.getSnapshot().recipes
  if (recipes.length === 0) { showKeyNotice('No recipes yet. Record one in Settings'); typeIntoActiveShell(); return }
  const labels = hintLabels(recipes.length)
  open({ kind: 'recipes', items: recipes.map((recipe, index) => ({ id: recipe.id, name: recipe.name, label: labels[index] })) })
}

function recipeKey(current: Extract<KeyMode, { kind: 'recipes' }>, key: string): void {
  const item = current.items.find(entry => entry.label === key.toLowerCase())
  closeKeyMode()
  if (item) startRecipeReplay(item.id)
}

// ---- marks --------------------------------------------------------------

const MARKS_KEY = 'beads-station.pane-marks.v1'
let marks: Record<string, string> = {}
try {
  const saved = JSON.parse(localStorage.getItem(MARKS_KEY) || '{}')
  for (const [letter, paneId] of Object.entries(saved ?? {})) if (/^[a-z]$/.test(letter) && typeof paneId === 'string') marks[letter] = paneId
} catch { /* optional storage */ }

export function setPaneMark(letter: string, paneId: string): void {
  marks = { ...Object.fromEntries(Object.entries(marks).filter(([, id]) => id !== paneId)), [letter]: paneId }
  try { localStorage.setItem(MARKS_KEY, JSON.stringify(marks)) } catch { /* optional storage */ }
  showKeyNotice(`Marked this pane as ${letter}`)
}

/** Marks whose pane still exists, with what is in it. */
export function listPaneMarks(): { letter: string; paneId: string; label: string }[] {
  return Object.entries(marks).sort(([a], [b]) => a.localeCompare(b)).flatMap(([letter, paneId]) => {
    const place = locatePane(paneId)
    return place ? [{ letter, paneId, label: place.agentCli ? place.agentCli[0].toUpperCase() + place.agentCli.slice(1) : 'Shell' }] : []
  })
}

export function jumpToPaneMark(letter: string): boolean {
  return marks[letter] ? showPane(marks[letter]) : false
}

export function __resetKeyModesForTest(): void { closeKeyMode(false); marks = {}; notice = null }

// What a pane can do for you, shared by its right-click menu, the leader keys
// and the command palette. Nothing here starts an agent or submits a prompt.

import { invoke } from '@tauri-apps/api/core'
import { activeTerminalPaneId, workspaceLeaves, type Leaf } from '../state/termPanes'
import { showKeyNotice } from '../state/keyModes'
import { copyText, findTerminalSession, pasteIntoTerminalSession, type ScreenToken } from './terminalSessions'
import { abbreviatePath } from './abbreviatePath'

export type PaneAction = 'copySelection' | 'paste' | 'copyLastOutput' | 'copyScreen' | 'copyFolder' | 'revealFolder' | 'promptPrevious' | 'promptNext' | 'clear' | 'selectAll'

const count = (text: string) => { const lines = text.split('\n').length; return `${lines} ${lines === 1 ? 'line' : 'lines'}` }

/** The folder the pane is in now, or the one it was opened in when the process cannot be read. */
export async function paneFolder(paneId: string): Promise<string | null> {
  const ptyId = findTerminalSession(paneId)?.id
  if (ptyId != null) {
    try {
      const found = await invoke<{ cwd?: string | null } | null>('pty_foreground', { id: ptyId })
      if (found?.cwd) return found.cwd
    } catch { /* fall back to where the pane started */ }
  }
  return workspaceLeaves().find(({ leaf }) => leaf.paneId === paneId)?.leaf.cwd ?? null
}

export async function runPaneAction(action: PaneAction, paneId = activeTerminalPaneId()): Promise<void> {
  const session = findTerminalSession(paneId)
  if (action === 'copyFolder' || action === 'revealFolder') {
    const folder = await paneFolder(paneId)
    if (!folder) { showKeyNotice('This pane has no folder to show'); return }
    if (action === 'copyFolder') { copyText(folder); showKeyNotice(`Copied ${abbreviatePath(folder)}`); return }
    try { await (await import('@tauri-apps/plugin-opener')).revealItemInDir(folder) } catch { showKeyNotice('The folder could not be shown') }
    return
  }
  if (!session) { showKeyNotice('No terminal in this pane'); return }
  switch (action) {
    case 'copySelection': {
      const text = session.terminal.getSelection()
      if (text) { copyText(text); showKeyNotice(`Copied ${count(text)}`) }
      break
    }
    case 'paste':
      try {
        const text = await navigator.clipboard.readText()
        if (text) pasteIntoTerminalSession(paneId, text)
      } catch { showKeyNotice('Paste with Cmd+V: the clipboard could not be read') }
      break
    case 'copyLastOutput': {
      const text = session.lastCommandOutput()
      if (text === null) showKeyNotice('No command output to copy in this pane yet')
      else if (!text) showKeyNotice('The last command printed nothing')
      else { copyText(text); showKeyNotice(`Copied ${count(text)} of output`) }
      break
    }
    case 'copyScreen': { const text = session.visibleText(); copyText(text); showKeyNotice(`Copied ${count(text)} on screen`); break }
    case 'promptPrevious': case 'promptNext':
      if (!session.jumpToPrompt(action === 'promptPrevious' ? 'previous' : 'next')) showKeyNotice(action === 'promptPrevious' ? 'No earlier prompt' : 'No later prompt')
      break
    case 'clear': session.clear(); break
    case 'selectAll': session.selectAll(); break
  }
}

/** Running agent panes of this workspace, except `paneId`: where a selection can be sent. */
export function agentPanesBeside(paneId: string): { leaf: Leaf; label: string }[] {
  return workspaceLeaves()
    .filter(({ leaf }) => leaf.paneId !== paneId && leaf.agentCli && !leaf.restored && findTerminalSession(leaf.paneId))
    .map(({ leaf, tabNumber }) => ({ leaf, label: `${leaf.agentCli![0].toUpperCase()}${leaf.agentCli!.slice(1)} in tab ${tabNumber}` }))
}

/** Put text in another pane's prompt. It is pasted, never submitted: you read it and press Enter. */
export function sendTextToPane(paneId: string, text: string): void {
  if (pasteIntoTerminalSession(paneId, text)) showKeyNotice('Pasted, not sent. Press Enter there when ready')
  else showKeyNotice('That pane is not running')
}

/** The path, link or commit under the pointer, if any. */
export function tokenAt(paneId: string, x: number, y: number): ScreenToken | null {
  return findTerminalSession(paneId)?.screenTokens().find(token => x >= token.left && x <= token.left + token.width && y >= token.top && y <= token.top + token.height) ?? null
}

/** Leader keys reach pane actions through this event, so the key tree stays free of the terminal code. */
export function installPaneActions(): () => void {
  const onAction = (event: Event) => { void runPaneAction((event as CustomEvent<{ action: PaneAction }>).detail.action) }
  window.addEventListener('pane:action', onAction)
  return () => window.removeEventListener('pane:action', onAction)
}

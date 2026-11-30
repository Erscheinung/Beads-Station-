// Copy on select everywhere (Code-d2o.5). Terminals already copy their own
// selection (terminalSessions.ts); this covers the rest of the window: History,
// the transcript beside a pane, restored conversations, Pinned, the Designer.
// It follows the same "Copy on select" setting. Text fields are left alone:
// selecting in a field is usually editing, not copying.

import { getTerminalAppearance } from '../state/terminalAppearance'
import { copyText } from './terminalSessions'

/** Whether a finished selection should be copied. Pure, for tests. */
export function shouldCopySelection(text: string, anchor: Element | null, enabled: boolean): boolean {
  if (!enabled || !text.trim()) return false
  if (!anchor) return true
  // xterm copies its own selection; fields and editable areas are for editing.
  return !anchor.closest('.xterm, input, textarea, select, [contenteditable="true"], [contenteditable=""]')
}

export function installCopyOnSelect(): () => void {
  // Copy a selection once: a later click with the same selection still on the
  // page must not overwrite what the user copied elsewhere since.
  let lastCopied = ''
  const forget = () => { if (!(window.getSelection()?.toString() ?? '')) lastCopied = '' }
  const finish = () => {
    const selection = window.getSelection()
    const text = selection?.toString() ?? ''
    if (text === lastCopied) return
    const node = selection?.anchorNode ?? null
    const anchor = node ? (node.nodeType === Node.ELEMENT_NODE ? node as Element : node.parentElement) : null
    if (shouldCopySelection(text, anchor, getTerminalAppearance().copyOnSelect)) { copyText(text); lastCopied = text }
  }
  // A mouse selection ends on mouseup; a keyboard one (Shift+arrows) on keyup.
  const onMouseUp = () => window.setTimeout(finish, 0)
  const onKeyUp = (event: KeyboardEvent) => { if (event.shiftKey) finish() }
  document.addEventListener('mouseup', onMouseUp)
  document.addEventListener('keyup', onKeyUp)
  document.addEventListener('selectionchange', forget)
  return () => {
    document.removeEventListener('selectionchange', forget)
    document.removeEventListener('mouseup', onMouseUp)
    document.removeEventListener('keyup', onKeyUp)
  }
}

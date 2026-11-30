// Space g + a letter jumps to a view (Code-d2o.5), like a which-key "goto" layer
// in Neovim. useVimNav arms the layer on `g`; the next key resolves here.

import { openDesignerView, type DesignerView } from './designerNav'
import { setSkin } from './skin'
import { setFocused } from './vim'
import { typeIntoActiveShell } from './termPanes'

export const LEADER_GO: readonly { key: string; label: string; view: DesignerView | 'terminal' }[] = [
  { key: 't', label: 'Terminal', view: 'terminal' },
  { key: 'r', label: 'Requests', view: 'requests' },
  { key: 's', label: 'Session', view: 'session' },
  { key: 'h', label: 'History', view: 'history' },
  { key: 'p', label: 'Pinned', view: 'shelf' },
  { key: 'm', label: 'Bead map', view: 'graph' },
  { key: 'a', label: 'Agents', view: 'agents' },
  { key: 'l', label: 'Timeline', view: 'timeline' },
]

/** The view a key in the g layer goes to, or null for an unknown key. */
export function goTarget(key: string): DesignerView | 'terminal' | null {
  return LEADER_GO.find(entry => entry.key === key)?.view ?? null
}

/** Run a g-layer key. Returns false when the key means nothing there. */
export function runLeaderGo(key: string): boolean {
  const target = goTarget(key)
  if (!target) return false
  if (target === 'terminal') {
    setSkin('terminal')
    setFocused('terminal')
    typeIntoActiveShell()
  } else {
    openDesignerView(target)
  }
  return true
}

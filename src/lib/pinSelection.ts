// "Pin selected text" (Code-d2o.5): the focused terminal's selection, or else
// whatever text is selected on the page (History, transcript, a restored pane),
// becomes a Pinned note for the current workspace. Nothing is sent anywhere.

import { terminalSelection } from './terminalSessions'
import { activePaneId } from '../state/termPanes'
import { getActiveProjectId } from '../state/projects'
import { pinSelectedText } from '../components/designer/shelf'
import { pushNoticeToast } from './invokeErrorBoundary'
import { openDesignerView } from '../state/designerNav'

export function pinSelectionNow(): void {
  const workspace = getActiveProjectId()
  if (!workspace) { pushNoticeToast('Open a workspace first: pins belong to a workspace.'); return }
  const pane = activePaneId()
  const fromTerminal = pane ? terminalSelection(pane) : ''
  const text = fromTerminal || (window.getSelection()?.toString() ?? '')
  const item = pinSelectedText(workspace, text, fromTerminal ? 'Terminal' : 'Selection')
  if (!item) { pushNoticeToast('Select some text first, then pin it.'); return }
  pushNoticeToast(`Pinned “${item.label}”`, { label: 'Open Pinned', run: () => openDesignerView('shelf') })
}

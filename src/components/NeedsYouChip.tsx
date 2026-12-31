// The one "needs you" count in the top bar: waiting panes in every workspace,
// open gates and work to review. It opens the inbox (NotificationPanel).
// Hidden when there is nothing, so the bar stays calm. It polls nothing.

import { useAttentionItems } from '../state/attention'
import { closeNotificationPanel, openNotificationPanel, useNotificationPanelOpen } from '../state/notificationPanel'
import { notificationTone, usePaneNotifications } from '../state/paneNotifications'
import { useProjects } from '../state/projects'
import { shortcutLabel, useCommandBindings } from '../state/commands'

export function NeedsYouChip() {
  const { projects, activeId } = useProjects()
  const active = projects.find(project => project.id === activeId) ?? projects[0] ?? null
  const items = useAttentionItems(active?.path ?? '', active?.id ?? null)
  const notes = usePaneNotifications()
  const open = useNotificationPanelOpen()
  const bindings = useCommandBindings()
  if (items.length === 0) return null
  // Finished panes are worth knowing; only questions and errors get the strong colour.
  const urgent = items.length > notes.size || [...notes.values()].some(note => notificationTone(note) !== 'done')
  const shortcut = bindings.notificationPanel ? ` (${shortcutLabel(bindings.notificationPanel)})` : ''
  return <button
    type="button" className="bs-needs-you" data-testid="topbar-needs-you" data-urgent={urgent || undefined}
    aria-expanded={open} aria-haspopup="dialog" aria-label={`Needs you: ${items.length}`}
    title={`Panes waiting for you, open gates and work to review${shortcut}`}
    // The inbox closes on any press outside it; without this the same press would open it again.
    onPointerDown={event => event.stopPropagation()}
    onClick={() => (open ? closeNotificationPanel() : openNotificationPanel())}
  ><span className="codicon codicon-bell-dot" aria-hidden /> {items.length}</button>
}

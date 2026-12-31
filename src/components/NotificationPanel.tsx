// The inbox: everything that needs you, in every workspace, with enough of
// each pane's screen to decide whether to go there. Keys: j/k or arrows move,
// Enter goes, d dismisses, s asks again in 10 minutes, c clears the finished.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import './NotificationPanel.css'
import { clearAllPaneNotifications, clearPaneNotification, earlierPaneNotifications, notificationTone, showPane, snoozePaneNotification, usePaneNotifications, type NotificationTone, type PaneNotification } from '../state/paneNotifications'
import { openAttentionItem, useAttentionItems } from '../state/attention'
import { closeNotificationPanel, useNotificationPanelOpen } from '../state/notificationPanel'
import { locatePane, paneTabNumber, typeIntoActiveShell, workspaceLeaves } from '../state/termPanes'
import { useProjects } from '../state/projects'
import { getPaneUsage } from '../state/paneUsage'
import { getSkin } from '../state/skin'
import { findTerminalSession } from '../lib/terminalSessions'
import { screenPreview } from './notificationPreview'
import { ProviderMarkPath, type ProviderMarkId } from './ProviderMark'

const SNOOZE_MS = 10 * 60_000

function ago(at: number, now: number): string {
  const minutes = Math.floor(Math.max(0, now - at) / 60_000)
  if (minutes < 1) return 'just now'
  return minutes < 60 ? `${minutes} min ago` : `${Math.round(minutes / 60)} h ago`
}

type Tone = NotificationTone | 'review'
const GROUPS: readonly { tone: Tone; title: string }[] = [
  { tone: 'asks', title: 'Waiting for an answer' },
  { tone: 'failed', title: 'Went wrong' },
  { tone: 'review', title: 'Gates and reviews' },
  { tone: 'done', title: 'Finished' },
]
interface Row { id: string; tone: Tone; where: string; message: string; preview: string[]; at: number | null; provider: ProviderMarkId | null; note: PaneNotification | null; go: () => void }

export function NotificationPanel() {
  return useNotificationPanelOpen() ? <Inbox /> : null
}

function Inbox() {
  const notifications = usePaneNotifications()
  const { projects, activeId } = useProjects()
  const active = projects.find(project => project.id === activeId) ?? projects[0] ?? null
  const items = useAttentionItems(active?.path ?? '', active?.id ?? null)
  const [now, setNow] = useState(() => Date.now())
  const [at, setAt] = useState(0)
  const [showEarlier, setShowEarlier] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const [anchor] = useState(() => {
    const rect = document.querySelector('[data-testid="topbar-needs-you"]')?.getBoundingClientRect()
    return { top: rect ? rect.bottom + 8 : 48, right: rect ? Math.max(8, window.innerWidth - rect.right - 60) : 12 }
  })

  const rows = useMemo<Row[]>(() => {
    const where = (paneId: string) => {
      const location = locatePane(paneId)
      if (!location) return 'Closed pane'
      const tab = paneTabNumber(paneId)
      return `${projects.find(project => project.id === location.projectId)?.name ?? location.projectId}${tab ? `, tab ${tab}` : ''}`
    }
    const provider = (paneId: string): ProviderMarkId | null => getPaneUsage(paneId)?.provider ?? (workspaceLeaves().find(({ leaf }) => leaf.paneId === paneId)?.leaf.agentCli as ProviderMarkId | undefined) ?? null
    const all: Row[] = [...notifications.values()].sort((a, b) => b.at - a.at).map(note => ({
      id: note.paneId, tone: notificationTone(note), where: where(note.paneId), message: note.message, at: note.at, provider: provider(note.paneId), note,
      preview: screenPreview(findTerminalSession(note.paneId)?.visibleText() ?? ''),
      go: () => { showPane(note.paneId) },
    }))
    for (const item of items) if (item.kind !== 'pane') all.push({ id: item.id, tone: 'review', where: item.detail, message: item.label, at: null, provider: null, note: null, preview: [], go: () => openAttentionItem(item) })
    return GROUPS.flatMap(group => all.filter(row => row.tone === group.tone))
  }, [notifications, items, projects])
  const selected = Math.min(at, Math.max(0, rows.length - 1))
  const earlier = earlierPaneNotifications().filter(note => locatePane(note.paneId))

  const close = () => { closeNotificationPanel(); if (getSkin() === 'terminal') typeIntoActiveShell() }
  const go = (row: Row) => { closeNotificationPanel(); row.go() }
  const latest = useRef({ rows, selected, close, go })
  latest.current = { rows, selected, close, go }

  useLayoutEffect(() => { ref.current?.focus() }, [])
  useEffect(() => { ref.current?.querySelector('[data-selected]')?.scrollIntoView({ block: 'nearest' }) }, [selected])
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000)
    const onKey = (event: KeyboardEvent) => {
      const { rows, selected, close, go } = latest.current
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); return }
      if (event.metaKey || event.ctrlKey || event.altKey || !ref.current?.contains(document.activeElement)) return
      const row = rows[selected]
      const step = event.key === 'j' || event.key === 'ArrowDown' ? 1 : event.key === 'k' || event.key === 'ArrowUp' ? -1 : 0
      if (step) setAt(Math.max(0, Math.min(rows.length - 1, selected + step)))
      else if (event.key === 'Enter' && row && document.activeElement === ref.current) go(row)
      else if (event.key === 'd' && row?.note) clearPaneNotification(row.note.paneId)
      else if (event.key === 's' && row?.note) snoozePaneNotification(row.note.paneId, SNOOZE_MS)
      else if (event.key === 'c') clearAllPaneNotifications('done')
      else return
      event.preventDefault()
      event.stopPropagation()
    }
    const onDown = (event: PointerEvent) => { if (!ref.current?.contains(event.target as Node)) closeNotificationPanel() }
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('pointerdown', onDown)
    return () => { clearInterval(timer); window.removeEventListener('keydown', onKey, true); window.removeEventListener('pointerdown', onDown) }
  }, [])

  const finished = rows.filter(row => row.tone === 'done' && row.note).length
  return <div ref={ref} className="bs-inbox" role="dialog" aria-label="Needs you" tabIndex={-1} style={anchor}>
    {rows.length === 0 && <p className="bs-inbox__empty">Nothing is waiting for you.</p>}
    <div className="bs-inbox__list">
      {GROUPS.map(group => {
        const mine = rows.filter(row => row.tone === group.tone)
        if (mine.length === 0) return null
        return <section key={group.tone} aria-label={group.title} data-tone={group.tone}>
          <h3>{group.title}</h3>
          {mine.map(row => <div key={row.id} className="bs-inbox__row" data-selected={rows[selected] === row || undefined} onPointerMove={() => { const index = rows.indexOf(row); if (index !== selected) setAt(index) }}>
            <button type="button" className="bs-inbox__go" onClick={() => go(row)}>
              <span className="bs-inbox__who">
                {row.provider ? <svg viewBox="0 0 16 16" width="13" height="13" data-provider={row.provider} aria-hidden><ProviderMarkPath id={row.provider} /></svg> : <span className={`codicon codicon-${row.tone === 'review' ? 'checklist' : 'terminal'}`} aria-hidden />}
                <span>{row.where}</span>{row.at !== null && <time>{ago(row.at, now)}</time>}
              </span>
              <span className="bs-inbox__message">{row.message}</span>
              {row.preview.length > 0 && <pre aria-label="Last lines on screen">{row.preview.join('\n')}</pre>}
            </button>
            {row.note && <span className="bs-inbox__actions">
              <button type="button" onClick={() => snoozePaneNotification(row.note!.paneId, SNOOZE_MS)} title="Ask again in 10 minutes (s)" aria-label={`Ask again in 10 minutes: ${row.where}`}><span className="codicon codicon-clock" aria-hidden /></button>
              <button type="button" onClick={() => clearPaneNotification(row.note!.paneId)} title="Dismiss (d)" aria-label={`Dismiss notification from ${row.where}`}><span className="codicon codicon-check" aria-hidden /></button>
            </span>}
          </div>)}
        </section>
      })}
      {showEarlier && earlier.length > 0 && <section aria-label="Earlier"><h3>Earlier</h3>
        {earlier.map(note => <button key={`${note.paneId}:${note.at}`} type="button" className="bs-inbox__earlier" onClick={() => { closeNotificationPanel(); showPane(note.paneId) }}><span>{note.message}</span><time>{ago(note.at, now)}</time></button>)}
      </section>}
    </div>
    <footer>
      {rows.length > 0 && <span><kbd>j</kbd><kbd>k</kbd> move <kbd>Enter</kbd> go <kbd>d</kbd> dismiss <kbd>s</kbd> later</span>}
      {earlier.length > 0 && <button type="button" aria-expanded={showEarlier} onClick={() => setShowEarlier(value => !value)}>Earlier</button>}
      {finished > 0 && <button type="button" onClick={() => clearAllPaneNotifications('done')}>Clear finished</button>}
    </footer>
  </div>
}

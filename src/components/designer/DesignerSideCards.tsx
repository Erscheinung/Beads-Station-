// The Designer's side columns earn their width (Code-d2o.7, decision in
// docs/DESIGNER-DESK.md): the left column shows what needs you (waiting dots on
// workspaces), the agents' usage limits and the ticket handed to Session; the
// right column (gates, sensors, conductor, agents) can fold into a thin rail.

import { useEffect, useState, useSyncExternalStore } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { limitsText, paneUsageEntries, subscribePaneUsage, USAGE_PROVIDER_LABEL, contextPercent, type PaneUsage, type UsageProvider } from '../../state/paneUsage'
import { persistDurableUserConfigKey } from '../../lib/durableUserConfig'
import { openDesignerView, type DesignerView } from '../../state/designerNav'
import { setSkin } from '../../state/skin'
import { useBdSnapshot } from '../../lib/bdCache'
import { fileChanges } from './sessionChanges'
import type { ArtifactRevision } from './artifacts'

/** The newest reading per provider across every pane: limits are per account, so one line each. Pure, for tests. */
export function latestByProvider(entries: [string, PaneUsage][]): PaneUsage[] {
  const best = new Map<UsageProvider, PaneUsage>()
  for (const [, usage] of entries) {
    const known = usage.fiveHour || usage.weekly || contextPercent(usage) !== null
    if (!known) continue
    const current = best.get(usage.provider)
    if (!current || usage.updatedAt > current.updatedAt) best.set(usage.provider, usage)
  }
  return (['claude', 'codex', 'gemini'] as const).flatMap(provider => best.get(provider) ?? [])
}

function useUsageList(): PaneUsage[] {
  // The store is a Map mutated in place; snapshot a cheap key so React re-renders on change.
  const key = useSyncExternalStore(subscribePaneUsage, () => paneUsageEntries().map(([id, u]) => `${id}:${u.updatedAt}`).join('|'), () => '')
  void key
  return latestByProvider(paneUsageEntries())
}

export function UsageCard({ style, labelStyle }: { style: React.CSSProperties; labelStyle: React.CSSProperties }) {
  const list = useUsageList()
  return <div style={style} data-testid="designer-usage-card">
    <p style={labelStyle}>USAGE</p>
    {list.length === 0
      ? <p style={{ margin: 0, fontSize: 12, color: 'var(--bs-fg-muted)' }}>Shows each agent's limits once a running session reports them.</p>
      : list.map(usage => {
        const limits = limitsText(usage)
        const percent = contextPercent(usage)
        return <p key={usage.provider} style={{ margin: '2px 0', fontSize: 12 }} title={limits?.stale ? 'An old reading; it updates when the agent next reports.' : undefined}>
          <strong>{USAGE_PROVIDER_LABEL[usage.provider]}</strong>{' '}
          <span style={{ color: 'var(--bs-fg-muted)', opacity: limits?.stale ? 0.6 : 1 }}>{[limits?.text, percent !== null ? `ctx ${Math.round(percent)}%` : null].filter(Boolean).join(' · ')}</span>
        </p>
      })}
  </div>
}

export function GlanceStrip({
  repoPath,
  onNewRequest,
  style,
  labelStyle,
}: {
  repoPath: string
  onNewRequest: () => void
  style: React.CSSProperties
  labelStyle: React.CSSProperties
}) {
  const snap = useBdSnapshot(repoPath)
  const [diffSummary, setDiffSummary] = useState<{ files: number; added: number; removed: number } | null>(null)

  useEffect(() => {
    if (!repoPath) { setDiffSummary(null); return }
    let cancelled = false
    invoke<ArtifactRevision | null>('artifact_preview', { workspacePath: repoPath })
      .then(rev => {
        if (cancelled) return
        if (!rev) { setDiffSummary({ files: 0, added: 0, removed: 0 }); return }
        const changes = fileChanges(rev)
        const totals = changes.reduce((acc, c) => ({ added: acc.added + c.added, removed: acc.removed + c.removed }), { added: 0, removed: 0 })
        setDiffSummary({ files: changes.length, ...totals })
      })
      .catch(() => { if (!cancelled) setDiffSummary(null) })
    return () => { cancelled = true }
  }, [repoPath])

  return (
    <section style={style} data-testid="designer-glance-strip" aria-label="Workspace glance">
      <p style={labelStyle}>AT A GLANCE</p>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: 2 }}>
        <button
          type="button"
          style={glanceBtn}
          onClick={() => openDesignerView('requests')}
          title="Open the Requests board"
        >
          <span>Ready tickets</span>
          <strong style={{ fontVariantNumeric: 'tabular-nums' }}>{snap.ready.length}</strong>
        </button>
        <button
          type="button"
          style={glanceBtn}
          onClick={() => openDesignerView('session')}
          title="Review changed files in Session"
        >
          <span>Changed files</span>
          <strong style={{ fontVariantNumeric: 'tabular-nums' }}>
            {diffSummary === null
              ? '—'
              : diffSummary.files === 0
                ? 'clean'
                : `${diffSummary.files} (+${diffSummary.added} −${diffSummary.removed})`}
          </strong>
        </button>
      </div>
      <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
        <button type="button" style={glancePill} onClick={onNewRequest}>Quick capture</button>
        <button type="button" style={glancePill} onClick={() => setSkin('terminal')}>Back to Terminal</button>
      </div>
    </section>
  )
}

const glanceBtn: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 8,
  width: '100%',
  padding: '4px 6px',
  border: 'none',
  borderRadius: 6,
  background: 'transparent',
  color: 'var(--bs-fg-muted)',
  fontSize: 12,
  cursor: 'pointer',
  textAlign: 'left',
}

const glancePill: React.CSSProperties = {
  flex: 1,
  padding: '4px 8px',
  borderRadius: 6,
  border: '1px solid var(--bs-border)',
  background: 'var(--bs-bg)',
  color: 'var(--bs-fg)',
  fontSize: 11.5,
  cursor: 'pointer',
}

// ---------- right column rail ----------

export const RIGHT_RAIL_KEY = 'beads-station.designer-right-rail.v1'

/** Wide analytical views fold the right rail by default so diffs, prose and the graph have room. */
export const DEFAULT_COLLAPSED_VIEWS: ReadonlySet<DesignerView> = new Set(['session', 'history', 'graph'])

type RailOverrides = Partial<Record<DesignerView, boolean>>

function loadRailOverrides(): RailOverrides {
  try {
    const raw = localStorage.getItem(RIGHT_RAIL_KEY)
    if (!raw) return {}
    if (raw === 'collapsed') return { requests: true, session: true, history: true, shelf: true, graph: true, agents: true, timeline: true }
    if (raw === 'open') return { requests: false, session: false, history: false, shelf: false, graph: false, agents: false, timeline: false }
    const parsed = JSON.parse(raw) as unknown
    if (parsed && typeof parsed === 'object') {
      const next: RailOverrides = {}
      for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
        if (typeof v === 'boolean') next[k as DesignerView] = v
      }
      return next
    }
  } catch { /* in memory only */ }
  return {}
}

let railOverrides: RailOverrides = loadRailOverrides()
const railListeners = new Set<() => void>()

export function isRightRailCollapsed(view: DesignerView = 'requests'): boolean {
  const override = railOverrides[view]
  return typeof override === 'boolean' ? override : DEFAULT_COLLAPSED_VIEWS.has(view)
}

export function setRightRailCollapsed(collapsed: boolean, view: DesignerView = 'requests'): void {
  railOverrides = { ...railOverrides, [view]: collapsed }
  try { localStorage.setItem(RIGHT_RAIL_KEY, JSON.stringify(railOverrides)) } catch { /* in memory only */ }
  persistDurableUserConfigKey(RIGHT_RAIL_KEY)
  railListeners.forEach(listener => listener())
}

export function __resetRightRailForTest(): void {
  railOverrides = {}
  try { localStorage.removeItem(RIGHT_RAIL_KEY) } catch { /* ignore */ }
  railListeners.forEach(listener => listener())
}

export function useRightRailCollapsed(view: DesignerView = 'requests'): boolean {
  return useSyncExternalStore(
    listener => { railListeners.add(listener); return () => { railListeners.delete(listener) } },
    () => isRightRailCollapsed(view),
    () => DEFAULT_COLLAPSED_VIEWS.has(view),
  )
}
export const RAIL_WIDTH = 28

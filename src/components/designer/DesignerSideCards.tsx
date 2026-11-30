// The Designer's side columns earn their width (Code-d2o.7, decision in
// docs/DESIGNER-DESK.md): the left column shows what needs you (waiting dots on
// workspaces), the agents' usage limits and the ticket handed to Session; the
// right column (gates, sensors, conductor, agents) can fold into a thin rail.

import { useSyncExternalStore } from 'react'
import { limitsText, paneUsageEntries, subscribePaneUsage, USAGE_PROVIDER_LABEL, contextPercent, type PaneUsage, type UsageProvider } from '../../state/paneUsage'
import { persistDurableUserConfigKey } from '../../lib/durableUserConfig'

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

// ---------- right column rail ----------

export const RIGHT_RAIL_KEY = 'beads-station.designer-right-rail.v1'
let railCollapsed = (() => { try { return localStorage.getItem(RIGHT_RAIL_KEY) === 'collapsed' } catch { return false } })()
const railListeners = new Set<() => void>()
export function setRightRailCollapsed(collapsed: boolean): void {
  railCollapsed = collapsed
  try { localStorage.setItem(RIGHT_RAIL_KEY, collapsed ? 'collapsed' : 'open') } catch { /* in memory only */ }
  persistDurableUserConfigKey(RIGHT_RAIL_KEY)
  railListeners.forEach(listener => listener())
}
export function useRightRailCollapsed(): boolean {
  return useSyncExternalStore(listener => { railListeners.add(listener); return () => { railListeners.delete(listener) } }, () => railCollapsed, () => false)
}
export const RAIL_WIDTH = 28

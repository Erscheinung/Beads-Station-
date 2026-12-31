// Lualine-style statusline pinned to the bottom of the app.
// Sections: mode pill | path | branch | counts | (spacer) | clock | pending dot
//
// RV3.3 — counts now come from the shared bd snapshot cache (useBdSnapshot),
// the SAME deduped fetch that feeds Board + IssueList. The statusline no longer
// spawns its own bd_counts (= bd_ready + bd_list) on a 5s poll or its own
// bd_changed listener — that independent fan-out was a big part of the 8s cold
// escalation. EXP backbone (Code-p2p): the git branch is now fetched on repo
// change ONLY, not on every bd_changed — one fewer uncached spawn per bead write.

import { useEffect, useMemo, useState } from 'react'
import { safeInvoke } from '../lib/invokeErrorBoundary'
import { abbreviatePath } from '../lib/abbreviatePath'
import { InitializeBeadsAction } from './InitializeBeadsAction'
import { setBeadsSetupDismissed, useBeadsSetupDismissed } from '../state/beadsSetupHint'
import { useBdSnapshot } from '../lib/bdCache'
import { activeTerminalPaneId, useTermPanes } from '../state/termPanes'
import { needsStatuslineInstall, statusbarUsage, usePaneUsage, USAGE_PROVIDER_LABEL, LIMITS_AGE_NOTE } from '../state/paneUsage'
import { setAgentHooksInstalled, useAgentHooks } from '../state/agentHooks'
import { CharmMascotSlot } from '../charm/CharmHost'
import { useVim } from '../state/vim'

interface BdCounts {
  ready: number
  in_progress: number
  blocked: number
  closed: number
}

interface Props {
  repoPath: string
  projectPath: string
}

function nowHHMM(): string {
  const d = new Date()
  const h = String(d.getHours()).padStart(2, '0')
  const m = String(d.getMinutes()).padStart(2, '0')
  return `${h}:${m}`
}

function ModePill() {
  const { mode } = useVim()
  return (
    <span
      style={{
        height: 12,
        padding: '0 6px',
        display: 'inline-flex',
        alignItems: 'center',
        background: 'var(--bs-blue)',
        color: 'var(--bs-bg-dark)',
        fontWeight: 600,
        fontSize: 10,
        letterSpacing: '0.04em',
        borderRadius: 1,
      }}
    >
      {mode}
    </span>
  )
}

export function Statusline({ repoPath, projectPath }: Props) {
  const [branch, setBranch] = useState<string>('…')
  const [clock, setClock] = useState<string>(nowHHMM())
  const [pending, setPending] = useState<boolean>(false)
  const [setupOpen, setSetupOpen] = useState(false)
  const setupDismissed = useBeadsSetupDismissed(repoPath)

  // RV3.3 — counts derived client-side from the shared snapshot (same match
  // arms the old bd_counts used). No independent bd subprocess.
  const snap = useBdSnapshot(repoPath)
  const counts: BdCounts = useMemo(() => {
    const c: BdCounts = { ready: snap.ready.length, in_progress: 0, blocked: 0, closed: 0 }
    for (const i of snap.all) {
      if (i.status === 'in_progress') c.in_progress++
      else if (i.status === 'blocked') c.blocked++
      else if (i.status === 'closed') c.closed++
    }
    return c
  }, [snap])

  // Git branch — cheap one-shot, fetched on repo change only. It does NOT
  // refetch on bd_changed: a bead write is not a branch change, and firing an
  // unsemaphored git spawn on every bd_changed (multiplied per mounted view)
  // was part of the fan-out that fed the fork/fd storm. A genuine branch switch
  // remounts with a new repoPath, which re-runs this. (EXP backbone Code-p2p.)
  useEffect(() => {
    let cancelled = false
    safeInvoke<string>('bd_git_branch', { repoPath }, { rethrow: true })
      .then(b => { if (!cancelled) setBranch(b!) })
      .catch(() => { if (!cancelled) setBranch('(unknown)') })
    return () => { cancelled = true }
  }, [repoPath])

  // Pending-write dot — flipped by `window` events.
  useEffect(() => {
    const onPending = (e: Event) => {
      const detail = (e as CustomEvent).detail
      setPending(Boolean(detail))
    }
    window.addEventListener('bd:pending', onPending as EventListener)
    return () => window.removeEventListener('bd:pending', onPending as EventListener)
  }, [])

  // Clock — recompute every minute while visible; stop the timer while hidden.
  useEffect(() => {
    let id: number | null = null
    const start = () => {
      if (id === null) id = window.setInterval(() => setClock(nowHHMM()), 60_000)
    }
    const stop = () => {
      if (id !== null) { window.clearInterval(id); id = null }
    }
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        setClock(nowHHMM())
        start()
      } else {
        stop()
      }
    }
    if (document.visibilityState === 'visible') {
      setClock(nowHHMM())
      start()
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      stop()
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])

  const sep = (
    <span
      style={{
        width: 1,
        alignSelf: 'stretch',
        background: 'var(--bs-border)',
        margin: '0 8px',
      }}
    />
  )

  const labelStyle: React.CSSProperties = { color: 'var(--bs-fg-muted)' }
  const valueStyle: React.CSSProperties = { color: 'var(--bs-fg)' }

  return (
    <div
      style={{
        height: 22,
        display: 'flex',
        alignItems: 'center',
        padding: '0 8px',
        background: 'var(--bs-bg-elev)',
        borderTop: '1px solid var(--bs-border)',
        fontFamily: "'JetBrains Mono', ui-monospace, Menlo, monospace",
        fontSize: 11,
        lineHeight: 1,
        color: 'var(--bs-fg-muted)',
        userSelect: 'none',
        gap: 0,
      }}
    >
      {/* Mode pill */}
      <ModePill />

      {sep}

      {/* Project path */}
      <span style={{ color: 'var(--bs-fg-muted)', fontSize: 12 }}>
        <span style={{ marginRight: 4 }}>{'›'}</span>
        {abbreviatePath(projectPath)}
      </span>

      {sep}

      {/* Branch */}
      <span style={valueStyle}>{branch}</span>

      {sep}

      {/* Counts — RV3.7 (Code-hc9): distinguish loading / error / no-db /
          real counts instead of silently rendering 0s for all four. */}
      {!snap.loaded ? (
        <span style={labelStyle}>counts …</span>
      ) : snap.error ? (
        <span style={{ ...labelStyle, color: 'var(--bs-red)' }}>bd error</span>
      ) : snap.noDb ? (
        setupDismissed ? null : <span style={{ position: 'relative' }}>
          <button type="button" aria-expanded={setupOpen} onClick={() => setSetupOpen(open => !open)} title="This folder has no Beads tickets yet. Click to set them up."
            style={{ ...labelStyle, background: 'transparent', border: 'none', padding: 0, cursor: 'pointer', textDecoration: 'underline dotted' }}>
            no beads db · set up
          </button>
          {setupOpen && <div style={{ position: 'absolute', bottom: '100%', left: 0, width: 340, zIndex: 20 }}>
            <InitializeBeadsAction repoPath={repoPath} compact />
            <button type="button" onClick={() => { setBeadsSetupDismissed(repoPath, true); setSetupOpen(false) }}
              style={{ ...labelStyle, background: 'var(--bs-bg-elev)', border: '1px solid var(--bs-border)', borderRadius: 4, padding: '4px 8px', cursor: 'pointer', fontSize: 11 }}>
              Don’t show for this folder
            </button>
          </div>}
        </span>
      ) : (
        <span>
          <span style={labelStyle}>ready=</span>
          <span style={valueStyle}>{counts.ready}</span>
          <span style={labelStyle}>{' blocked='}</span>
          <span style={valueStyle}>{counts.blocked}</span>
          <span style={labelStyle}>{' closed='}</span>
          <span style={valueStyle}>{counts.closed}</span>
        </span>
      )}

      {/* Spacer */}
      <span style={{ marginLeft: 'auto' }} />

      <CharmMascotSlot />
      <PaneLimits />

      {/* Clock */}
      <span style={valueStyle}>{clock}</span>

      {pending && (
        <>
          {sep}
          <span
            aria-label="pending bd writes"
            style={{
              width: 6,
              height: 6,
              borderRadius: '50%',
              background: 'var(--bs-magenta)',
              display: 'inline-block',
            }}
          />
        </>
      )}
    </div>
  )
}

/**
 * Usage of the agent in the focused pane, for Claude, Codex and Antigravity:
 * `Claude ctx 42% · 5h 81% · wk 69% · resets 14:20`, with whatever is known.
 * Each split keeps its own reading; switching focus (split, tab) switches it.
 * Context and tokens come from the CLI's session file when its status line has
 * not reported; limits need the status line (Claude, Antigravity) or the
 * rollout (Codex). A pane without the Beads status line gets a one-click offer.
 */
function PaneLimits() {
  useTermPanes()
  const paneId = activeTerminalPaneId()
  const usage = usePaneUsage(paneId)
  const hooks = useAgentHooks()
  // Re-evaluate old readings, passed resets and the overdue-report hint twice a minute while visible.
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    let id: number | null = null
    const start = () => {
      if (id === null) id = window.setInterval(() => setNow(Date.now()), 30_000)
    }
    const stop = () => {
      if (id !== null) { window.clearInterval(id); id = null }
    }
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        setNow(Date.now())
        start()
      } else {
        stop()
      }
    }
    if (document.visibilityState === 'visible') start()
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      stop()
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])
  if (!usage) return null
  const summary = statusbarUsage(usage, now / 1000)
  const offer = needsStatuslineInstall(usage, { claude: hooks.installed, gemini: hooks.geminiInstalled }, now)
  if (!summary && !offer) return null
  const label = USAGE_PROVIDER_LABEL[usage.provider]
  const seen = usage.limitsAt ? new Date(usage.limitsAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : null
  const title = [
    `${label} usage in the focused pane${seen ? `, limits read at ${seen}` : ''}.`,
    summary?.stale ? `The limits reading is old or a window has reset since. ${LIMITS_AGE_NOTE}` : null,
    summary?.hasLimits && !summary.stale ? LIMITS_AGE_NOTE : null,
    summary && !summary.hasLimits && usage.provider === 'codex' ? 'Codex limits appear after its first reply in this session.' : null,
    summary && !summary.hasLimits && usage.provider !== 'codex' ? `${label} reports limits through its status line${offer ? '; this pane has not sent one.' : ' after its next reply.'}` : null,
  ].filter(Boolean).join(' ')
  const provider = usage.provider === 'gemini' ? 'gemini' : 'claude'
  return (
    <>
      <span data-testid="statusline-limits" data-provider={usage.provider} data-stale={summary?.stale ? 'true' : undefined} title={title}
        style={{ color: 'var(--bs-fg)', opacity: summary?.stale ? 0.6 : 1 }}>
        <span style={{ color: 'var(--bs-fg-muted)' }}>{label} </span>{summary?.text ?? 'usage not reported'}
      </span>
      {offer && <button type="button" data-testid="statusline-install" onClick={() => void setAgentHooksInstalled(true, provider)}
        title={`${label} limits need the Beads status line. This adds it to your own ${label === 'Claude' ? '~/.claude' : '~/.gemini/antigravity-cli'}/settings.json (a backup is kept; Settings → Notifications removes it again).`}
        style={{ marginLeft: 6, background: 'transparent', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--bs-blue)', textDecoration: 'underline dotted', font: 'inherit' }}>
        {label} limits need the Beads status line · Install
      </button>}
      <span style={{ width: 1, alignSelf: 'stretch', background: 'var(--bs-border)', margin: '0 8px' }} />
    </>
  )
}

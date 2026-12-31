import { useCallback, useEffect, useMemo, useState } from 'react'
import { openSplitInFolder, openTicketTerminal } from '../../state/termPanes'
import { setSkin } from '../../state/skin'
import { invoke } from '@tauri-apps/api/core'
import '../../theme/designer-light.css'
import { BeadGraph } from './BeadGraph'
import { BeadLinks } from './BeadInspector'
import { RequestBoard } from './RequestBoard'
import { beadRelations, classifyBead } from './beadMap'
import { PRIORITY_LABEL, StatePill } from './beadPresentation'
import { useBdSnapshot } from '../../lib/bdCache'
import { BdLiveProvider } from '../../lib/BdLiveProvider'
import { PaneBoundary } from '../PaneBoundary'
import { GateCockpit } from './GateCockpit'
import { SensorsPanel } from './SensorsPanel'
import { ConductorControl } from './ConductorControl'
import { ActiveAgents } from './ActiveAgents'
import { Timeline } from './Timeline'
import { DesignerEmptyState } from './DesignerEmptyState'
import { ColumnResizer } from './ColumnResizer'
import { loadDesignerLayout, saveDesignerLayout, type DesignerLayout } from './designerLayout'
import { openFolder, useProjects } from '../../state/projects'
import { conductorSetDefaultTier } from '../../lib/conductorBridge'
import { useConductorStatus, statusPresentation } from '../../lib/useConductorStatus'
import { bdCreate, bdNote, bdShow, type Issue } from '../../types/issue'
import { cancelNativeRun, reconcileNativeRuns, startNativeRun, useAllNativeRuns, useNativeRun, type NativeProvider } from './nativeRuns'
import { approveArtifact, captureArtifact, requestArtifactChanges, useArtifactReview, type ArtifactRevision } from './artifacts'
import { TopBar } from '../TopBar'
import { ProviderMarkPath, type ProviderMarkId } from '../ProviderMark'
import { designerViewInfo, openDesignerView, setDesignerView, useDesignerView, type DesignerView } from '../../state/designerNav'
import { showLocalQwenDesignerTab, useLocalQwenPreferences } from '../../state/localQwen'
import { useUiCustomization } from '../../state/uiCustomization'
import { LocalQwenEmbed } from '../LocalQwenEmbed'
import { dispatchSemanticCommand } from '../../state/recipeIntegration'
import { abbreviatePath } from '../../lib/abbreviatePath'
import { SessionView, requestSessionStart, sessionIsRunning, sessionTicket } from './SessionView'
import { Desk } from './desk/Desk'
import { SessionDraft } from './desk/DeskNotes'
import { HistoryView } from './HistoryView'
import { listTranscripts, mentionsBead, relativeTime, requestHistoryFocus, type TranscriptSummary } from './transcripts'
import { ShelfView } from './ShelfView'
import { agentResumeCommand } from '../../state/agentHooks'
import { linksForTicket, useTicketLinks } from '../../state/ticketLinks'
import { GlanceStrip, UsageCard, RAIL_WIDTH, setRightRailCollapsed, useRightRailCollapsed } from './DesignerSideCards'
import { NeedsYourEyeCard } from './NeedsYourEyeCard'
import { OPEN_ATTENTION_EVENT, useActiveGates, type OpenAttentionDetail } from '../../state/attention'
import { DiffViewer } from './DiffViewer'
import { consumePendingSessionTicket, openNewRequestModal, subscribePendingSessionTicket } from './NewRequestModal'
import { HeadlessWatcherDock } from '../HeadlessAgentView'
import { notifiedWorkspaceIds, usePaneNotifications } from '../../state/paneNotifications'

type Tier = 'everyday' | 'heavy'
type NavItem = DesignerView
interface ProviderAvailability {
  provider: NativeProvider
  available: boolean
  detail: string
}

// Code-da0.5 — direct provider CLIs and conductor backends for ticket runs.
const RUN_OPTIONS: { value: NativeProvider; label: string }[] = [
  { value: 'claude', label: 'Claude (native login)' },
  { value: 'codex', label: 'Codex (native login)' },
  { value: 'codex-orchestrator', label: 'Codex orchestrator (Sol + Luna)' },
  { value: 'opus-conductor', label: 'Opus conductor (Opus + Sonnet workers)' },
]

const TIER_META = {
  everyday: { model: 'standard routing', effort: 'Provider decides model and effort', heavy: 'Switch to Heavy to request more capable routing for difficult work.' },
  heavy:    { model: 'heavy routing', effort: 'Provider decides model and effort', heavy: 'Heavy is a routing preference, not a claim about the model that ran.' },
}

export function DesignerShell() {
  const [tier, setTier] = useState<Tier>('everyday')
  const nav = useDesignerView()
  const desk = nav === 'desk'
  const setNav = setDesignerView
  const [selectedIssue, setSelectedIssue] = useState<Issue | null>(null)
  // The ticket handed to the live session; starting anything on it is a separate click there.
  const [sessionIssue, setSessionIssue] = useState<Issue | null>(() => consumePendingSessionTicket())
  useEffect(() => {
    const pick = () => {
      const next = consumePendingSessionTicket()
      if (next) setSessionIssue(next)
    }
    pick()
    return subscribePendingSessionTicket(pick)
  }, [])
  const openSession = useCallback((issue: Issue) => { setSessionIssue(issue); setNav('session') }, [])
  const [layout, setLayout] = useState<DesignerLayout>(loadDesignerLayout)
  const railCollapsed = useRightRailCollapsed(nav)
  const waiting = notifiedWorkspaceIds(usePaneNotifications())
  const allRuns = useAllNativeRuns()
  const resizeColumn = useCallback((side: keyof DesignerLayout, width: number) => {
    setLayout(current => (current[side] === width ? current : { ...current, [side]: width }))
  }, [])
  const commitColumn = useCallback((side: keyof DesignerLayout, width: number) => {
    setLayout(current => {
      const next = { ...current, [side]: width }
      saveDesignerLayout(next)
      return next
    })
  }, [])

  // Code-9z4 — gate the whole shell on project availability. Without this every
  // right-panel surface independently renders "No project selected." on a fresh
  // machine (or a rejected projects_list), with no path forward. Show one
  // purposeful first-run / error panel instead.
  const { projects, activeId, loaded, error: projectsError } = useProjects()
  const activeProject = projects.find(p => p.id === activeId) ?? projects[0] ?? null
  const activeRepoPath = activeProject?.path ?? ''

  // The Local Qwen tab exists only while that integration is on and placed in the Designer.
  const localQwenTab = showLocalQwenDesignerTab(useLocalQwenPreferences())
  useEffect(() => {
    if (nav === 'qwen' && !localQwenTab) setNav('requests')
  }, [nav, localQwenTab, setNav])

  // One shared reader for gates (src/state/attention.ts): the Terminal top bar and Cmd+K show the same list.
  const gates = useActiveGates(activeRepoPath)

  const railBadgeCount = useMemo(() => {
    let running = 0
    for (const run of allRuns.values()) {
      if (run.status === 'running' || run.status === 'starting') running++
    }
    return gates.length + running
  }, [allRuns, gates.length])

  const openTicketById = useCallback((ticketId: string) => {
    setNav('requests')
    if (!activeRepoPath) return
    void bdShow(activeRepoPath, ticketId)
      .then(issue => setSelectedIssue(issue))
      .catch(() => { /* stay on Requests board if ticket cannot be loaded */ })
  }, [activeRepoPath, setNav])

  // "Needs you" items picked in the Terminal top bar or Cmd+K land here.
  useEffect(() => {
    const onOpen = (event: Event) => {
      const detail = (event as CustomEvent<OpenAttentionDetail>).detail
      if (detail?.kind === 'review') openTicketById(detail.targetId)
      else if (detail?.kind === 'gate') setRightRailCollapsed(false, nav)
    }
    window.addEventListener(OPEN_ATTENTION_EVENT, onOpen)
    return () => window.removeEventListener(OPEN_ATTENTION_EVENT, onOpen)
  }, [openTicketById, nav])

  const meta = TIER_META[tier]

  // DU3 (Code-d7j) — the toggle drives BOTH the ACTIVE TIER card (local state)
  // AND the conductor's default tier ceiling (Everyday=Sonnet/medium,
  // Heavy=Opus/xhigh). Per-bead size/model labels still override the default.
  // Fire-and-forget: the setting is a cheap atomic write on the Rust side, and
  // a failure (e.g. no backend in the vite mock) must not block the UI toggle.
  const selectTier = useCallback((next: Tier) => {
    setTier(next)
    void conductorSetDefaultTier(next).catch(() => {})
  }, [])

  // Empty (fresh machine) or rejected (slow/broken backend) project load: show
  // the first-run panel, not a shell full of "No project selected." Render the
  // shell only once projects_list has resolved with at least one project (or is
  // still loading — the surfaces show their own loading state then).
  if (loaded && projects.length === 0) {
    return <DesignerEmptyState error={projectsError} />
  }

  return (
    <div className="bs-designer" style={styles.root}>
      <TopBar
        skin="designer"
        context={
          <div style={styles.tierToggle} role="group" aria-label="Workflow tier" title={`${meta.model}. ${meta.heavy}`}>
            <button
              style={{ ...styles.tierBtn, ...(tier === 'everyday' ? styles.tierBtnActive : {}) }}
              onClick={() => selectTier('everyday')}
            >
              Everyday
            </button>
            <button
              style={{ ...styles.tierBtn, ...(tier === 'heavy' ? styles.tierBtnActive : {}) }}
              onClick={() => selectTier('heavy')}
            >
              Heavy
            </button>
          </div>
        }
      />

      {/* ── Body: sidebar + main + right ── */}
      <div
        className={desk ? 'desk-layout' : undefined}
        style={{ ...styles.body, gridTemplateColumns: `${layout.left}px ${desk ? 'minmax(0, 1fr)' : '1fr'} ${railCollapsed ? RAIL_WIDTH : layout.right}px` }}
        onKeyDown={event => {
          // Let buttons handle activation before the window's Vim shortcuts.
          if (desk && !event.ctrlKey && !event.metaKey && !event.altKey && (event.key === 'Enter' || event.key === ' ')) event.stopPropagation()
        }}
      >
        {/* Left sidebar */}
        <aside style={styles.sidebar}>
          {nav === 'session' && activeProject && <SessionDraft key={activeProject.id} workspaceId={activeProject.id} />}
          {!desk && <NeedsYourEyeCard
            gates={gates}
            activeWorkspaceId={activeProject?.id ?? null}
            onOpenGate={() => setRightRailCollapsed(false, nav)}
            onOpenTicket={openTicketById}
            style={{ ...styles.tierCard, marginTop: 0, marginBottom: 14 }}
            labelStyle={styles.tierCardLabel}
          />}
          {/* The views live in the top bar; this column says where you are. */}
          <nav style={styles.nav} aria-label="Workspaces">
            <p style={styles.navGroup}>WORKSPACE</p>
            {projects.map(candidate => (
              <button
                key={candidate.id}
                style={{ ...styles.navItem, ...(candidate.id === (activeId ?? projects[0]?.id) ? styles.navItemActive : {}) }}
                title={abbreviatePath(candidate.path)}
                onClick={() => dispatchSemanticCommand('workspace.select', { workspaceId: candidate.id }, { kind: 'workspace', workspaceId: candidate.id })}
              >
                {candidate.name}
                {waiting.has(candidate.id) && <span aria-label="waiting for you" title="A pane in this workspace is waiting for you" style={styles.waitingDot} />}
              </button>
            ))}
            <button style={{ ...styles.navItem, color: 'var(--bs-fg-faint)' }} onClick={() => window.dispatchEvent(new Event('workspace:open'))}>Open workspace</button>
          </nav>

          {/* The tier is in the top bar; this column shows what needs you instead. */}
          {!desk && (() => {
            const ticket = activeId ? sessionTicket(activeId) : null
            return ticket && <div style={styles.tierCard} data-testid="designer-session-card">
              <p style={styles.tierCardLabel}>IN SESSION</p>
              <button style={{ ...styles.navItem, padding: 0, fontWeight: 600 }} onClick={() => openDesignerView('session')} title="Open the Session view">{ticket.ticketId}</button>
              <p style={styles.tierCardHint}>{ticket.title}</p>
            </div>
          })()}
          {!desk && <GlanceStrip repoPath={activeRepoPath} onNewRequest={openNewRequestModal} style={styles.tierCard} labelStyle={styles.tierCardLabel} />}
          {!desk && <UsageCard style={styles.tierCard} labelStyle={styles.tierCardLabel} />}
        </aside>

        <div className={desk ? 'desk-resizer' : undefined} style={{ ...styles.resizerSlot, left: layout.left - 3 }}>
          <ColumnResizer
            side="left"
            width={layout.left}
            label="Resize navigation column"
            onResize={width => resizeColumn('left', width)}
            onCommit={width => commitColumn('left', width)}
          />
        </div>
        {!railCollapsed && <div className={desk ? 'desk-resizer' : undefined} style={{ ...styles.resizerSlot, right: layout.right - 3 }}>
          <ColumnResizer
            side="right"
            width={layout.right}
            label="Resize gates and agents panel"
            onResize={width => resizeColumn('right', width)}
            onCommit={width => commitColumn('right', width)}
          />
        </div>}

        {/* Center — main view */}
        <main style={desk ? { ...styles.main, background: 'var(--bs-bg-sunken)' } : styles.main}>
          {!desk && <p style={styles.purpose} data-testid="designer-purpose"><strong style={{ color: 'var(--bs-fg)' }}>{designerViewInfo(nav).label}</strong> {designerViewInfo(nav).purpose}</p>}
          <PaneBoundary paneId="designer-center">
            {desk
              ? activeProject && <Desk key={activeProject.id} project={activeProject} onSelectIssue={setSelectedIssue} />
              : <CenterView nav={nav} selectedIssue={selectedIssue} onSelectIssue={setSelectedIssue} sessionIssue={sessionIssue} onSessionIssue={setSessionIssue} onOpenSession={openSession} onNavigate={setNav} />}
          </PaneBoundary>
        </main>

        {/* Right — gate cockpit (RV5.0) + sensors (RV5.1) + conductor (Code-9ud) + agents placeholder (DU3) */}
        {railCollapsed
          ? <aside className={desk ? 'desk-rail' : undefined} style={styles.rail} data-testid="designer-right-rail">
            <button style={styles.railButton} onClick={() => setRightRailCollapsed(false, nav)} aria-label="Show gates and agents" title="Show gates, sensors, conductor and agents">
              <span aria-hidden>‹</span>
              {!desk && railBadgeCount > 0 && <span style={styles.railBadge} data-testid="designer-rail-badge" aria-label={`${railBadgeCount} active`}>{railBadgeCount}</span>}
              <span style={styles.railText}>Gates · Agents</span>
            </button>
          </aside>
          : <aside style={styles.rightPanel}>
          <button style={styles.railHide} onClick={() => setRightRailCollapsed(true, nav)} aria-label="Fold the gates and agents panel" title="Fold this panel into a thin rail">›</button>
          <GateCockpit />
          <div style={styles.panelDivider} />
          <SensorsPanel />
          <div style={styles.panelDivider} />
          <ConductorControl />
          <div style={styles.panelDivider} />
          <p style={styles.panelLabel}>ACTIVE AGENTS</p>
          <div id="du-agents-panel" style={styles.panelPlaceholder}>
            <ActiveAgents />
          </div>
        </aside>}
      </div>

      {/* ── Footer — live conductor status (Code-9ud) ── */}
      <ConductorFooter />
      <HeadlessWatcherDock />
    </div>
  )
}

// Footer driven by the shared conductor_status subscription — one source of
// truth with ConductorControl (both read useConductorStatus).
//
// DU4 (Code-kp4) — the "Claude is awake" heartbeat. The dot goes green while a
// pulse landed recently (< HEARTBEAT_FRESH_MS ago) and dims once the loop is
// stopped or has gone quiet, so a glance at the footer tells you whether Claude
// is still breathing. A 1s tick re-evaluates freshness even between pulses (the
// status event only fires on a pulse, so without the tick a fresh dot would
// never decay to dim on its own).
const HEARTBEAT_FRESH_MS = 120_000

function ConductorFooter() {
  const status = useConductorStatus()
  const [now, setNow] = useState(() => Date.now())

  const stopped = status == null || status.state === 'stopped'

  useEffect(() => {
    if (stopped) return
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [stopped])

  const pres = statusPresentation(status)
  const lastPulse = status?.last_pulse_ms ?? null
  const fresh = lastPulse != null && now - lastPulse < HEARTBEAT_FRESH_MS && !stopped

  const dot = fresh ? 'var(--bs-green)' : 'var(--bs-fg-faint)'
  const text = stopped
    ? pres.text
    : fresh
      ? `Claude is awake · ${pres.text}`
      : `${pres.text} · resting`

  return (
    <footer style={styles.footer}>
      <span
        style={{
          ...styles.footerDot,
          background: dot,
          // Soft breathing pulse only while genuinely fresh.
          animation: fresh ? 'du-heartbeat 1.8s ease-in-out infinite' : 'none',
        }}
      />
      <span style={styles.footerText}>{text}</span>
    </footer>
  )
}

function CenterView({ nav, selectedIssue, onSelectIssue, sessionIssue, onSessionIssue, onOpenSession, onNavigate }: {
  nav: NavItem
  selectedIssue: Issue | null
  onSelectIssue: (issue: Issue | null) => void
  sessionIssue: Issue | null
  onSessionIssue: (issue: Issue | null) => void
  onOpenSession: (issue: Issue) => void
  onNavigate: (nav: NavItem) => void
}) {
  const { projects, activeId } = useProjects()
  const project = projects.find(p => p.id === activeId) ?? projects[0] ?? null
  const localQwenPrefs = useLocalQwenPreferences()
  const customization = useUiCustomization()
  if (nav === 'qwen') {
    // Turned off while showing: fall back to the board until the effect above moves the nav.
    if (!showLocalQwenDesignerTab(localQwenPrefs)) return <div id="du-bead-graph" style={styles.graphSlot}><RequestBrowser onSelect={onSelectIssue} /></div>
    return <div className="bs-qwen-tab-host" style={{ ...styles.graphSlot, display: 'flex', minWidth: 0, overflow: 'hidden' }} data-testid="designer-local-qwen">
      <LocalQwenEmbed mode="tab" initialView="overview" repoPath={project?.path ?? ''} look={customization.designerLook} />
    </div>
  }
  if (nav === 'session') {
    return project
      ? <SessionView key={project.id} project={project} issue={sessionIssue} onClearIssue={() => onSessionIssue(null)} />
      : <div style={styles.viewPlaceholder}><p style={styles.graphPlaceholderText}>Session</p><p style={styles.graphPlaceholderSub}>Open a workspace to start a session.</p></div>
  }
  if (nav === 'history' || nav === 'shelf') {
    if (!project) return <div style={styles.viewPlaceholder}><p style={styles.graphPlaceholderText}>{nav === 'history' ? 'History' : 'Pinned'}</p><p style={styles.graphPlaceholderSub}>Open a workspace first.</p></div>
    return nav === 'history'
      ? <HistoryView key={project.id} project={project} sessionRunning={sessionIsRunning(project.id)}
          onResume={summary => { if (summary.provider === 'qwen') return /* no resume contract yet: docs/roadmap-0.2/QWEN-INTEGRATION.md */; requestSessionStart(project.id, agentResumeCommand(summary.provider, summary.id)); onNavigate('session') }}
          onGoToSession={() => onNavigate('session')}
          onResumeInPane={summary => { if (summary.provider === 'qwen') return; openSplitInFolder(project.path, agentResumeCommand(summary.provider, summary.id)); setSkin('terminal') }} />
      : <ShelfView key={project.id} project={project} />
  }
  if (nav === 'agents') {
    return <div style={{ ...styles.graphSlot, padding: 16, overflow: 'auto' }}><ActiveAgents full /></div>
  }
  if (nav === 'requests' || nav === 'graph') {
    return (
      <div id="du-bead-graph" style={styles.graphSlot}>
        {selectedIssue
          ? <BdLiveProvider><TicketRun key={selectedIssue.id} issue={selectedIssue} onBack={() => onSelectIssue(null)} onOpenSession={onOpenSession} onSelectIssue={onSelectIssue} onReadSession={summary => { if (project) requestHistoryFocus(project.id, summary); onNavigate('history') }} /></BdLiveProvider>
          : nav === 'requests'
            ? <RequestBrowser onSelect={onSelectIssue} />
            : <BeadGraph onSelect={onSelectIssue} onOpenSession={onOpenSession} />}
      </div>
    )
  }
  if (nav === 'timeline') {
    return (
      <div id="du-timeline" style={styles.graphSlot}>
        <Timeline />
      </div>
    )
  }
  return null
}

function RequestBrowser({ onSelect }: { onSelect: (issue: Issue) => void }) {
  const { projects, activeId } = useProjects()
  const project = projects.find(p => p.id === activeId) ?? projects[0] ?? null
  const [creating, setCreating] = useState(false)
  const [title, setTitle] = useState('')
  const [context, setContext] = useState('')
  const [error, setError] = useState<string | null>(null)
  const create = async () => {
    if (!project || !title.trim()) return
    setError(null)
    try {
      const id = await bdCreate(project.path, title.trim())
      if (context.trim()) await bdNote(project.path, id, `Designer request context:\n${context.trim()}`)
      setTitle(''); setContext(''); setCreating(false)
    } catch (e) { setError(String(e)) }
  }
  return <div style={styles.requestBrowser}>
    <div style={styles.requestBrowserHeader}>
      <div style={{ minWidth: 0, flex: '1 1 260px' }}><h2 style={{ ...styles.requestTitle, lineHeight: 1.25 }}>Requests</h2><p style={styles.requestMeta}>Open anything to read it or start work, or capture a new outcome.</p></div>
      <button style={styles.primaryBtn} onClick={openNewRequestModal}>New request</button>
    </div>
    {creating && <div style={styles.reviewBox}>
      <input value={title} onChange={e => setTitle(e.target.value)} placeholder="What outcome do you need?" style={styles.providerSelect} />
      <textarea value={context} onChange={e => setContext(e.target.value)} placeholder="Context, constraints, acceptance criteria, references" style={styles.feedback} />
      {error && <span style={{ color: 'var(--bs-red)' }}>{error}</span>}
      <button style={styles.primaryBtn} disabled={!title.trim()} onClick={create}>Create request</button>
    </div>}
    <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}><RequestBoard onOpen={onSelect} /></div>
  </div>
}

function TicketRun({ issue: summary, onBack, onOpenSession, onSelectIssue, onReadSession }: { issue: Issue; onBack: () => void; onOpenSession: (issue: Issue) => void; onSelectIssue: (issue: Issue) => void; onReadSession: (summary: TranscriptSummary) => void }) {
  const { projects, activeId } = useProjects()
  const project = projects.find(p => p.id === activeId) ?? projects[0] ?? null
  const snap = useBdSnapshot(project?.path ?? '')
  const readyIds = useMemo(() => new Set(snap.ready.map(item => item.id)), [snap.ready])
  const relations = useMemo(() => beadRelations(snap.all), [snap.all])
  // The list has the summary; the prompt and the page want the notes and criteria too.
  const [detail, setDetail] = useState<Issue | null>(null)
  useEffect(() => {
    if (!project) return
    let cancelled = false
    bdShow(project.path, summary.id).then(value => { if (!cancelled) setDetail(value) }).catch(() => {})
    return () => { cancelled = true }
  }, [project?.path, summary.id])
  const issue = useMemo(() => (detail ? { ...summary, ...detail } : summary), [summary, detail])
  const beadState = classifyBead(snap.all.find(item => item.id === summary.id) ?? summary, readyIds)
  const [provider, setProvider] = useState<NativeProvider>('claude')
  const [providers, setProviders] = useState<ProviderAvailability[]>([])
  const [useWorktree, setUseWorktree] = useState(false)
  const [worktreeError, setWorktreeError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState('')
  const [artifactBusy, setArtifactBusy] = useState(false)
  const [artifactError, setArtifactError] = useState<string | null>(null)
  const runKey = `${project?.id ?? 'missing'}:${issue.id}`
  const run = useNativeRun(runKey, project?.id ?? 'missing', issue.id)
  const { status, output } = run
  const artifactIdentity = {
    workspaceId: run.workspaceId,
    ticketId: run.ticketId,
    runId: run.runId ?? '',
    attemptId: run.attemptId ?? '',
  }
  const review = useArtifactReview(artifactIdentity, status)
  const availability = providers.find(p => p.provider === provider)
  const prompt = useMemo(() => [
    `Work on ticket ${issue.id}: ${issue.title}`,
    issue.description ? `Request context:\n${issue.description}` : 'No additional description was provided.',
    issue.acceptance_criteria ? `Acceptance criteria:\n${issue.acceptance_criteria}` : '',
    issue.notes ? `Notes:\n${issue.notes}` : '',
    'Keep the work scoped to this ticket. Run relevant checks and report changed files, evidence, and limitations.',
    // Approval binds to this run's captured revision, so the agent must not
    // close the ticket ahead of the requester's review.
    'Do not close or mark the ticket done; the requester reviews and approves the result in Beads Station.',
  ].filter(Boolean).join('\n\n'), [issue])

  useEffect(() => {
    invoke<ProviderAvailability[]>('native_provider_status', { cwd: project?.path ?? null }).then(value => setProviders(Array.isArray(value) ? value : [])).catch(error => {
      setProviders(RUN_OPTIONS.map(option => ({ provider: option.value, available: false, detail: String(error) })))
    })
  }, [project?.path])

  const start = async (revisionFeedback?: string) => {
    if (!project || availability?.available !== true || status === 'starting' || status === 'running' || status === 'unknown') return
    setWorktreeError(null)
    let targetCwd = project.path
    if (useWorktree) {
      try {
        const branch = `bead/${issue.id.toLowerCase()}`
        const trees = await invoke<{ path: string; branch: string | null }[]>('worktree_list', { workspacePath: project.path }).catch(() => [])
        const existing = trees.find(tree => tree.branch === branch)
        if (existing) {
          targetCwd = existing.path
        } else {
          const created = await invoke<{ path: string; branch: string | null }>('worktree_create', { workspacePath: project.path, ticket: issue.id })
          targetCwd = created.path
        }
      } catch (err) {
        setWorktreeError(String(err))
        return
      }
    }
    const attemptId = crypto.randomUUID()
    const nextRunId = `${project.id}:${issue.id}:${attemptId}`
    await startNativeRun(runKey, {
        runId: nextRunId,
        workspaceId: project.id,
        ticketId: issue.id,
        attemptId,
        provider,
        cwd: targetCwd,
        prompt: revisionFeedback ? `${prompt}\n\nRequested revision:\n${revisionFeedback}` : prompt,
    })
  }

  const cancel = async () => {
    await cancelNativeRun(runKey)
  }

  const capture = async () => {
    if (!project || status !== 'needs_review' || !run.runId || !run.attemptId) return
    setArtifactBusy(true); setArtifactError(null)
    try { await captureArtifact(artifactIdentity, run.cwd || project.path) }
    catch (error) { setArtifactError(String(error)) }
    finally { setArtifactBusy(false) }
  }

  const approve = async () => {
    if (!review.revision) return
    setArtifactBusy(true); setArtifactError(null)
    try { await approveArtifact(review.revision, status) }
    catch (error) { setArtifactError(String(error)) }
    finally { setArtifactBusy(false) }
  }

  const requestChanges = () => {
    const text = feedback.trim()
    if (!text || !run.runId || !run.attemptId) return
    try {
      requestArtifactChanges(artifactIdentity, text)
      setFeedback('')
      setArtifactError(null)
      void start(text)
    } catch (error) { setArtifactError(String(error)) }
  }

  return (
    <section style={styles.requestDetail} data-testid="designer-ticket-run">
      <button style={{ ...styles.skinBtn, alignSelf: 'flex-start' }} onClick={onBack}>← Back</button>
      <div>
        <div className="du-request-head">
          <span style={styles.requestEyebrow}>REQUEST · {issue.id}</span>
          <StatePill state={beadState} />
          <span style={styles.requestMeta}>{PRIORITY_LABEL[issue.priority] ?? `P${issue.priority}`} priority</span>
        </div>
        <h2 style={styles.requestTitle}>{issue.title}</h2>
        <p className="du-request-body" style={styles.requestBody}>{issue.description || 'No additional request context was provided.'}</p>
        {issue.acceptance_criteria && <p className="du-request-body" style={styles.requestBody}><strong>Acceptance</strong>{'\n'}{issue.acceptance_criteria}</p>}
      </div>
      <BeadLinks issue={summary} issues={snap.all} relations={relations} readyIds={readyIds} onSelect={id => { const next = snap.all.find(item => item.id === id); if (next) onSelectIssue(next) }} />
      {beadState === 'blocked' && <p style={styles.requestMeta}>This request is waiting on the items above. You can still start it, but they may need to land first.</p>}
      {(() => {
        const activeProvider = status === 'running' || status === 'starting' ? run.provider : provider
        const markId: ProviderMarkId = activeProvider === 'codex' || activeProvider === 'codex-orchestrator' ? 'codex' : activeProvider === 'opus-conductor' ? 'conductor' : 'claude'
        return <div style={styles.runBar} data-testid="designer-run-bar">
          <div style={styles.runBarTop}>
            <div style={styles.providerRow}>
              <svg viewBox="0 0 16 16" width={14} height={14} aria-hidden style={{ color: `var(--bs-${markId})`, flexShrink: 0 }}>
                <ProviderMarkPath id={markId} />
              </svg>
              <label htmlFor="designer-provider" style={{ fontSize: 12, fontWeight: 600 }}>Run with</label>
              <select id="designer-provider" disabled={status === 'running' || status === 'starting'} value={activeProvider} onChange={e => setProvider(e.target.value as NativeProvider)} style={styles.providerSelect}>
                {RUN_OPTIONS.map(option => {
                  const known = providers.find(p => p.provider === option.value)
                  return <option key={option.value} value={option.value} disabled={known ? !known.available : false}>{option.label}</option>
                })}
              </select>
              <label style={styles.worktreeToggle} title="Run this ticket in an isolated git worktree branch (bead/<id>)">
                <input type="checkbox" checked={useWorktree} disabled={status === 'running' || status === 'starting'} onChange={e => setUseWorktree(e.target.checked)} />
                <span>Run in git worktree</span>
              </label>
            </div>
            <div style={styles.runActions}>
              <button style={styles.primaryBtn} disabled={!availability?.available || status === 'running' || status === 'starting' || status === 'unknown'} onClick={() => void start()}>
                {status === 'idle' ? 'Start work' : status === 'failed' || status === 'cancelled' ? 'Try again' : 'Run started'}
              </button>
              <button style={styles.skinBtn} onClick={() => onOpenSession(issue)} title="Work on this ticket with the interactive CLI and watch the changed files">Open in a live session</button>
              {project && <OpenTicketTerminal workspacePath={project.path} issueId={issue.id} />}
              {(status === 'running' || status === 'unknown') && <button style={styles.skinBtn} onClick={() => void reconcileNativeRuns(project?.id ?? 'missing')}>Check run status</button>}
              {(status === 'running' || status === 'starting' || status === 'unknown') && run.runId && <button style={styles.skinBtn} onClick={cancel}>Cancel</button>}
            </div>
          </div>
          <div style={styles.runBarMeta}>
            <span style={styles.requestMeta}>Status: <strong>{status.replace('_', ' ')}</strong></span>
            <span style={styles.requestMeta}>{availability?.detail ?? 'Checking installation…'}</span>
            <span style={styles.requestMeta}>Effective model and usage: unknown until reported by the CLI.</span>
          </div>
          {worktreeError && <span role="alert" style={{ fontSize: 12, color: 'var(--bs-red)' }}>{worktreeError}</span>}
          {project && <TicketWorktree workspacePath={project.path} issueId={issue.id} />}
        </div>
      })()}
      <TicketSessions workspaceId={project?.id ?? ''} workspacePath={project?.path ?? ''} issueId={issue.id} onRead={onReadSession} />
      {status === 'unknown' && <span style={styles.requestMeta}>Backend state unavailable; no new run will start automatically.</span>}
      <div style={styles.runOutput} aria-live="polite">
        {output.length === 0 ? 'Provider output will appear here. No work starts until you choose Start work.' : output.map((line, i) => <p key={i}>{line}</p>)}
      </div>
      {run.workers.length > 0 && <div style={styles.reviewBox} data-testid="designer-run-workers">
        <strong>Workers</strong>
        <span style={styles.requestMeta}>The run above shows the primary agent. Open a worker to read what it has done so far.</span>
        {run.workers.map((threadId, index) => <WorkerActivity key={threadId} threadId={threadId} label={`Worker ${index + 1}`} live={status === 'running'} />)}
      </div>}
      {status === 'needs_review' && <div style={styles.reviewBox}>
        <strong>Run finished; review is required.</strong>
        <span>Approval is available only for this exact run and an immutable workspace capture. Completion has not been claimed.</span>
        <div style={styles.runActions}>
          <button style={styles.skinBtn} disabled={artifactBusy || Boolean(review.approval)} onClick={() => void capture()}>{artifactBusy ? 'Capturing…' : review.revision ? 'Recapture artifact' : 'Capture artifact'}</button>
          <button style={styles.primaryBtn} disabled={artifactBusy || !review.revision || Boolean(review.approval)} onClick={() => void approve()}>{review.approval ? 'Approved exact revision' : 'Approve revision'}</button>
        </div>
        {review.revision && <ArtifactReview revision={review.revision} approval={Boolean(review.approval)} />}
        {review.feedback.length > 0 && <div style={styles.feedbackHistory}><strong>Revision feedback</strong>{review.feedback.map(item => <p key={item.feedbackId}>{item.text}</p>)}</div>}
        <textarea value={feedback} onChange={e => setFeedback(e.target.value)} placeholder="Describe what should change" style={styles.feedback} />
        <button style={styles.skinBtn} disabled={!feedback.trim() || artifactBusy} onClick={requestChanges}>Request changes</button>
        {artifactError && <span style={{ color: 'var(--bs-red)' }}>{artifactError}</span>}
      </div>}
    </section>
  )
}

/** A delegated Codex worker's own activity, read from its session file only while open. */
/**
 * Claude/Codex sessions on this ticket: linked ones (the Designer session
 * recorded the exact session, or the user linked it in History) and, as a
 * fallback, sessions whose opening prompt names the ticket. Read-only.
 */
function TicketSessions({ workspaceId, workspacePath, issueId, onRead }: { workspaceId: string; workspacePath: string; issueId: string; onRead: (summary: TranscriptSummary) => void }) {
  const [sessions, setSessions] = useState<(TranscriptSummary & { linked: boolean })[]>([])
  const links = useTicketLinks()
  useEffect(() => {
    if (!workspacePath) return
    let cancelled = false
    const linked = linksForTicket(workspaceId, issueId)
    listTranscripts(workspacePath)
      .then(all => {
        if (cancelled) return
        const isLinked = (item: TranscriptSummary) => linked.some(link => link.provider === item.provider && link.sessionId === item.id)
        setSessions(all.filter(item => isLinked(item) || mentionsBead(item, issueId)).map(item => ({ ...item, linked: isLinked(item) })))
      })
      .catch(() => { if (!cancelled) setSessions([]) })
    return () => { cancelled = true }
  }, [workspaceId, workspacePath, issueId, links])
  if (sessions.length === 0) return null
  return <div data-testid="ticket-sessions" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
    <strong style={{ fontSize: 12 }}>Sessions on this ticket</strong>
    {sessions.map(item => <button key={`${item.provider}:${item.id}`} style={styles.skinBtn} onClick={() => onRead(item)} title="Read this conversation in History">
      {item.provider === 'claude' ? 'Claude' : 'Codex'} · {relativeTime(item.modifiedMs)} · {item.title}{item.linked ? ' · linked' : ''}
    </button>)}
  </div>
}

function WorkerActivity({ threadId, label, live }: { threadId: string; label: string; live: boolean }) {
  const [open, setOpen] = useState(false)
  const [lines, setLines] = useState<string[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (!open) return
    let cancelled = false
    const read = () => invoke<string[]>('codex_thread_activity', { threadId })
      .then(value => { if (!cancelled) { setLines(Array.isArray(value) ? value : []); setError(null) } })
      .catch(failure => { if (!cancelled) setError(String(failure)) })
    void read()
    if (!live) return () => { cancelled = true }
    const timer = setInterval(() => { if (document.visibilityState === 'visible') void read() }, 5000)
    return () => { cancelled = true; clearInterval(timer) }
  }, [open, live, threadId])
  return <details onToggle={event => setOpen((event.currentTarget as HTMLDetailsElement).open)}>
    <summary>{label} <span style={styles.requestMeta}>{threadId.slice(0, 8)}</span></summary>
    {error && <p style={{ color: 'var(--bs-red)' }}>{error}</p>}
    {lines === null ? <p style={styles.requestMeta}>Reading…</p>
      : lines.length === 0 ? <p style={styles.requestMeta}>Nothing recorded for this worker yet.</p>
        : <div style={styles.runOutput}>{lines.map((line, index) => <p key={index}>{line}</p>)}</div>}
  </details>
}

function ArtifactReview({ revision, approval }: { revision: ArtifactRevision; approval: boolean }) {
  return <div style={styles.artifactReview} data-testid="designer-artifact-review">
    <div style={styles.artifactHeader}><strong>Artifact revision {revision.revisionId}</strong><span style={styles.requestMeta}>hash {revision.revisionHash}</span>{approval && <span style={{ color: 'var(--bs-green)' }}>Approved</span>}</div>
    <p style={styles.requestMeta}>Captured {new Date(revision.capturedAt).toLocaleString()} · {revision.files.length} changed file{revision.files.length === 1 ? '' : 's'}{revision.sourceRevision ? ` · source ${revision.sourceRevision.slice(0, 12)}` : ''}</p>
    <ul style={styles.artifactManifest}>{revision.files.map(file => <li key={file.path}><code>{file.status || 'changed'}</code> <span>{file.path}</span>{file.truncated && <em> (preview truncated)</em>}</li>)}</ul>
    <div style={styles.validationList}><strong>Validation evidence</strong>{revision.validation.length > 0 ? revision.validation.map((item, index) => <span key={index}>{item}</span>) : <span>No independent checks were captured for this revision.</span>}</div>
    {revision.diff && <details open><summary>Diff preview</summary><DiffViewer diff={revision.diff} /></details>}
    {!revision.diff && revision.files.map(file => file.content != null && <details key={file.path}><summary>{file.path} preview{file.binary ? ' (binary)' : ''}</summary><pre style={styles.artifactPreview}>{file.content}</pre></details>)}
  </div>
}

// ── Inline styles ─────────────────────────────────────────────────────────────
// Using inline styles (not CSS classes) for the shell frame so the designer
// surface has zero class-name surface area that could collide with tokyonight.
const styles: Record<string, React.CSSProperties> = {
  root: {
    display: 'grid',
    gridTemplateRows: '52px 1fr 36px',
    height: '100vh',
    background: 'var(--bs-bg-dark)',
    color: 'var(--bs-fg)',
    fontFamily: 'var(--du-font-sans)',
    fontSize: 14,
  },
  topbar: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '0 24px',
    background: 'var(--bs-bg)',
    borderBottom: '1px solid var(--bs-border)',
    flexShrink: 0,
  },
  wordmark: {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
  },
  dot: {
    display: 'inline-block',
    width: 12,
    height: 12,
    borderRadius: '50%',
    background: 'var(--bs-accent)',
    flexShrink: 0,
  },
  wordmarkText: {
    fontWeight: 600,
    fontSize: 15,
    letterSpacing: '-0.01em',
    color: 'var(--bs-fg)',
  },
  tierToggle: {
    display: 'flex',
    border: '1px solid var(--bs-border)',
    borderRadius: 8,
    overflow: 'hidden',
  },
  topbarRight: {
    display: 'flex',
    alignItems: 'center',
    gap: 12,
  },
  skinBtn: {
    padding: '5px 12px',
    background: 'transparent',
    border: '1px solid var(--bs-border)',
    borderRadius: 8,
    color: 'var(--bs-fg-muted)',
    fontSize: 13,
    fontFamily: 'var(--du-font-sans)',
    cursor: 'pointer',
    transition: 'background 120ms ease, color 120ms ease',
  },
  tierBtn: {
    padding: '5px 16px',
    background: 'transparent',
    border: 'none',
    borderRight: '1px solid var(--bs-border)',
    color: 'var(--bs-fg-muted)',
    fontSize: 13,
    fontFamily: 'var(--du-font-sans)',
    cursor: 'pointer',
    transition: 'background 120ms ease, color 120ms ease',
  },
  tierBtnActive: {
    background: 'var(--bs-accent)',
    color: 'var(--bs-on-orange)',
    fontWeight: 600,
  },
  body: {
    display: 'grid',
    gridTemplateColumns: '220px 1fr 280px',
    minHeight: 0,
    overflow: 'hidden',
    position: 'relative',
  },
  resizerSlot: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 6,
    zIndex: 5,
  },
  sidebar: {
    background: 'var(--bs-bg)',
    borderRight: '1px solid var(--bs-border)',
    display: 'flex',
    flexDirection: 'column',
    padding: '16px 0',
    gap: 0,
    overflowY: 'auto',
    overflowX: 'hidden',
  },
  purpose: { margin: 0, padding: '7px 16px', fontSize: 12, color: 'var(--bs-fg-muted)', borderBottom: '1px solid var(--bs-border)', display: 'flex', gap: 8, alignItems: 'baseline', flexShrink: 0 },
  nav: {
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
    padding: '0 12px',
    gap: 2,
  },
  navGroup: {
    margin: '0 0 8px 8px',
    fontSize: 10,
    fontWeight: 600,
    letterSpacing: '0.08em',
    color: 'var(--bs-fg-faint)',
  },
  navItem: {
    padding: '7px 12px',
    borderRadius: 6,
    background: 'transparent',
    border: 'none',
    color: 'var(--bs-fg-muted)',
    fontSize: 13,
    fontFamily: 'var(--du-font-sans)',
    textAlign: 'left',
    cursor: 'pointer',
    transition: 'background 100ms ease, color 100ms ease',
  },
  navItemActive: {
    background: 'color-mix(in srgb, var(--bs-accent) 10%, var(--bs-bg-dark))',
    color: 'var(--bs-accent)',
    fontWeight: 600,
  },
  tierCard: {
    margin: '16px 12px 0',
    padding: '14px',
    background: 'var(--bs-bg-dark)',
    border: '1px solid var(--bs-border)',
    borderRadius: 10,
    display: 'flex',
    flexDirection: 'column',
    gap: 4,
  },
  tierCardLabel: {
    margin: 0,
    fontSize: 9,
    fontWeight: 700,
    letterSpacing: '0.1em',
    color: 'var(--bs-fg-faint)',
  },
  tierCardName: {
    margin: 0,
    fontSize: 14,
    fontWeight: 700,
    color: 'var(--bs-fg)',
  },
  tierCardModel: {
    fontWeight: 400,
    color: 'var(--bs-fg-muted)',
  },
  tierCardEffort: {
    margin: 0,
    fontSize: 11,
    color: 'var(--bs-fg-muted)',
  },
  tierCardHint: {
    margin: '4px 0 0',
    fontSize: 11,
    color: 'var(--bs-fg-faint)',
    lineHeight: 1.45,
  },
  main: {
    background: 'var(--bs-bg-dark)',
    overflow: 'auto',
    display: 'flex',
    flexDirection: 'column',
  },
  graphSlot: {
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
    minHeight: 0,
  },
  requestDetail: { display: 'flex', flexDirection: 'column', gap: 20, padding: 28, maxWidth: 900, width: '100%', margin: '0 auto', boxSizing: 'border-box' },
  requestBrowser: { display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, overflow: 'hidden' },
  requestBrowserHeader: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, padding: '16px 24px 8px', flexShrink: 0, position: 'relative', zIndex: 1, minWidth: 0 },
  requestEyebrow: { fontSize: 10, fontWeight: 700, letterSpacing: '0.1em', color: 'var(--bs-accent)' },
  requestTitle: { margin: 0, fontSize: 24, color: 'var(--bs-fg)' },
  requestBody: { margin: '10px 0 0', whiteSpace: 'pre-wrap', lineHeight: 1.6, color: 'var(--bs-fg-muted)' },
  requestMeta: { fontSize: 12, color: 'var(--bs-fg-muted)' },
  providerRow: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
  providerSelect: { padding: '7px 10px', borderRadius: 7, border: '1px solid var(--bs-border)', background: 'var(--bs-bg)', color: 'var(--bs-fg)' },
  runBar: { display: 'flex', flexDirection: 'column', gap: 10, padding: '14px 16px', borderRadius: 10, border: '1px solid var(--bs-border)', background: 'var(--bs-bg)' },
  runBarTop: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' },
  runBarMeta: { display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', fontVariantNumeric: 'tabular-nums' },
  worktreeToggle: { display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--bs-fg-muted)', cursor: 'pointer', userSelect: 'none' },
  runActions: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  primaryBtn: { padding: '8px 14px', borderRadius: 8, border: 'none', background: 'var(--bs-accent)', color: 'var(--bs-on-accent)', fontWeight: 600, cursor: 'pointer' },
  runOutput: { minHeight: 160, maxHeight: 360, overflow: 'auto', padding: 16, borderRadius: 10, border: '1px solid var(--bs-border)', background: 'var(--bs-bg)', color: 'var(--bs-fg-muted)', whiteSpace: 'pre-wrap', fontSize: 13, lineHeight: 1.55 },
  reviewBox: { display: 'flex', flexDirection: 'column', gap: 10, padding: 16, borderRadius: 10, border: '1px solid var(--bs-yellow)', color: 'var(--bs-fg)' },
  feedback: { minHeight: 72, padding: 10, borderRadius: 7, border: '1px solid var(--bs-border)', background: 'var(--bs-bg)', color: 'var(--bs-fg)', fontFamily: 'var(--du-font-sans)', resize: 'vertical' },
  artifactReview: { display: 'flex', flexDirection: 'column', gap: 8, padding: 12, borderRadius: 8, border: '1px solid var(--bs-border)', background: 'var(--bs-bg-dark)' },
  artifactHeader: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
  artifactManifest: { margin: 0, paddingLeft: 20, maxHeight: 160, overflow: 'auto', fontSize: 12, lineHeight: 1.5 },
  artifactPreview: { maxHeight: 260, overflow: 'auto', whiteSpace: 'pre-wrap', wordBreak: 'break-word', margin: '8px 0 0', padding: 10, borderRadius: 6, background: 'var(--bs-bg)', color: 'var(--bs-fg-muted)', fontSize: 11 },
  validationList: { display: 'flex', flexDirection: 'column', gap: 3, fontSize: 12, color: 'var(--bs-fg-muted)' },
  feedbackHistory: { display: 'flex', flexDirection: 'column', gap: 4, padding: 8, borderLeft: '2px solid var(--bs-border)', color: 'var(--bs-fg-muted)', fontSize: 12 },
  viewPlaceholder: {
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    padding: 40,
  },
  graphPlaceholderText: {
    margin: 0,
    fontSize: 18,
    fontWeight: 600,
    color: 'var(--bs-fg)',
  },
  graphPlaceholderSub: {
    margin: 0,
    fontSize: 13,
    color: 'var(--bs-fg-muted)',
    textAlign: 'center',
    maxWidth: 360,
    lineHeight: 1.5,
  },
  rail: { borderLeft: '1px solid var(--bs-border)', background: 'var(--bs-bg-dark)', display: 'flex', justifyContent: 'center', paddingTop: 8 },
  railButton: { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, border: 'none', background: 'transparent', color: 'var(--bs-fg-muted)', cursor: 'pointer', padding: '4px 0', fontSize: 11 },
  railBadge: { minWidth: 16, height: 16, padding: '0 4px', borderRadius: 999, background: 'var(--bs-orange)', color: 'var(--bs-on-orange)', fontSize: 10, fontWeight: 700, fontVariantNumeric: 'tabular-nums', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' },
  railText: { writingMode: 'vertical-rl', letterSpacing: '.08em' },
  railHide: { position: 'absolute', top: 4, right: 6, border: 'none', background: 'transparent', color: 'var(--bs-fg-muted)', cursor: 'pointer', fontSize: 14, zIndex: 1 },
  waitingDot: { display: 'inline-block', width: 7, height: 7, borderRadius: '50%', background: 'var(--bs-orange)', marginLeft: 6, verticalAlign: 'middle' },
  rightPanel: {
    position: 'relative',
    background: 'var(--bs-bg)',
    borderLeft: '1px solid var(--bs-border)',
    padding: '20px 16px',
    display: 'flex',
    flexDirection: 'column',
    gap: 12,
    overflow: 'auto',
  },
  panelDivider: {
    height: 1,
    background: 'var(--bs-border)',
    margin: '4px 0',
    flexShrink: 0,
  },
  panelLabel: {
    margin: 0,
    fontSize: 9,
    fontWeight: 700,
    letterSpacing: '0.1em',
    color: 'var(--bs-fg-faint)',
  },
  panelPlaceholder: {
    flex: 1,
  },
  footer: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    padding: '0 24px',
    background: 'var(--bs-bg)',
    borderTop: '1px solid var(--bs-border)',
    flexShrink: 0,
  },
  footerDot: {
    display: 'inline-block',
    width: 8,
    height: 8,
    borderRadius: '50%',
    background: 'var(--bs-green)',
    flexShrink: 0,
  },
  footerText: {
    fontSize: 12,
    color: 'var(--bs-fg-muted)',
  },
}

/**
 * 0.2.7: "Open terminal here" — a plain shell split in the ticket's worktree
 * (branch `bead/<id>`) when one exists, else the workspace folder, labelled
 * with the ticket id. Switches to the Terminal. Never starts an agent.
 */
export function OpenTicketTerminal({ workspacePath, issueId }: { workspacePath: string; issueId: string }) {
  const [busy, setBusy] = useState(false)
  const open = async () => {
    setBusy(true)
    const branch = `bead/${issueId.toLowerCase()}`
    const trees = await invoke<{ path: string; branch: string | null }[]>('worktree_list', { workspacePath }).catch(() => [])
    const cwd = (Array.isArray(trees) ? trees.find(tree => tree.branch === branch)?.path : undefined) ?? workspacePath
    setSkin('terminal')
    openTicketTerminal(cwd, issueId)
    setBusy(false)
  }
  return <button style={styles.skinBtn} disabled={busy} data-testid="open-ticket-terminal" onClick={() => void open()}
    title="A plain shell beside your panes, in this ticket's worktree if it has one, else the workspace folder">Open terminal here</button>
}

/**
 * A git worktree for this ticket (Code-d2o.6): a branch `bead/<id>` checked out
 * in a sibling folder, opened as its own workspace, so agents on different
 * tickets never edit the same checkout. Asks once before creating anything.
 */
export function TicketWorktree({ workspacePath, issueId }: { workspacePath: string; issueId: string }) {
  const [existing, setExisting] = useState<{ path: string; branch: string | null } | null>(null)
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const branch = `bead/${issueId.toLowerCase()}`
  useEffect(() => {
    let cancelled = false
    invoke<{ path: string; branch: string | null }[]>('worktree_list', { workspacePath })
      .then(trees => { if (!cancelled) setExisting(trees.find(tree => tree.branch === branch) ?? null) })
      .catch(() => { if (!cancelled) setExisting(null) })
    return () => { cancelled = true }
  }, [workspacePath, branch])
  const openIt = async (path: string) => {
    try { await openFolder(path); setMessage(`Opened ${abbreviatePath(path)} as a workspace.`) } catch (failure) { setMessage(String(failure)) }
  }
  const create = async () => {
    setBusy(true)
    try {
      const tree = await invoke<{ path: string; branch: string | null }>('worktree_create', { workspacePath, ticket: issueId })
      setExisting(tree)
      setAsking(false)
      await openIt(tree.path)
    } catch (failure) { setMessage(String(failure)) } finally { setBusy(false) }
  }
  return <div data-testid="ticket-worktree" style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
    {existing
      ? <button style={styles.skinBtn} onClick={() => void openIt(existing.path)} title={abbreviatePath(existing.path)}>Open worktree ({branch})</button>
      : asking
        ? <>
          <span style={styles.requestMeta}>Create branch <code>{branch}</code> in a sibling <code>…-worktrees</code> folder and open it as a workspace?</span>
          <button style={styles.primaryBtn} disabled={busy} onClick={() => void create()}>Create worktree</button>
          <button style={styles.skinBtn} onClick={() => setAsking(false)}>Cancel</button>
        </>
        : <button style={styles.skinBtn} onClick={() => setAsking(true)} title="Work on this ticket in its own checkout so other agents are not disturbed">New worktree</button>}
    {message && <span style={styles.requestMeta} role="status">{message}</span>}
  </div>
}

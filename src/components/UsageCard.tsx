// What a provider has left, in one card. Hovering an icon shows it after a
// moment, focusing shows it at once, and a click on "Keep open" pins it.
import { useEffect, useLayoutEffect, useRef, useState, type FocusEvent, type PointerEvent } from 'react'
import './UsageCard.css'
import { closeUsageCard, openUsageCard, pinUsageCard, readGeminiUsage, showUsageProvider, useAccountLimits, useUsageCard, useUsageDays, type UsageCardState } from '../state/usageCard'
import { contextPercent, paneUsageEntries, subscribePaneUsage, usePaneUsage, USAGE_PROVIDER_LABEL, type UsageProvider } from '../state/paneUsage'
import { formatTokens } from './designer/transcripts'
import { freshTokens, meterView, readingAge, type MeterView } from './usageCardLogic'
import { ProviderMarkPath } from './ProviderMark'
import { openAgentConfig } from './AgentConfigExplorer'
import { setHeadlessRunMode, useHeadlessRuns } from '../state/headlessWatch'
import { showPane } from '../state/paneNotifications'
import { activeTerminalPaneId, locatePane, paneTabNumber } from '../state/termPanes'
import { openDesignerView } from '../state/designerNav'
import { useProjects } from '../state/projects'

const HOVER_MS = 220
const LEAVE_MS = 180
const PROVIDERS: readonly UsageProvider[] = ['claude', 'codex', 'gemini']

let hoverTimer: number | undefined
let leaveTimer: number | undefined
const cancelLeave = () => { window.clearTimeout(leaveTimer); leaveTimer = undefined }
const leaveSoon = () => { window.clearTimeout(hoverTimer); cancelLeave(); leaveTimer = window.setTimeout(closeUsageCard, LEAVE_MS) }

/** Handlers for anything the card can hang from. Hovering starts no CLI: it only opens the card. */
export function usageHover(provider: UsageProvider, paneId: string | null = null, pinned = false) {
  return {
    onPointerEnter: (event: PointerEvent<HTMLElement>) => {
      if (event.pointerType === 'touch') return
      const element = event.currentTarget
      window.clearTimeout(hoverTimer)
      cancelLeave()
      if (pinned) return
      hoverTimer = window.setTimeout(() => { if (element.isConnected) openUsageCard(provider, element, { paneId }) }, HOVER_MS)
    },
    onPointerLeave: () => { if (!pinned) leaveSoon() },
    onFocus: (event: FocusEvent<HTMLElement>) => {
      // Keyboard focus only: a click on the icon starts the agent and must not leave a card behind.
      if (!pinned && event.currentTarget.matches(':focus-visible')) openUsageCard(provider, event.currentTarget, { paneId })
    },
    onBlur: () => { if (!pinned) leaveSoon() },
  }
}

/** The thin line under a launcher icon: what is left of the tighter window. */
export function LimitUnderline({ provider }: { provider: UsageProvider }) {
  const limits = useAccountLimits(provider)
  const views = [limits?.fiveHour, limits?.weekly].flatMap(window => window ? [meterView('', window)] : []).filter(view => view.left !== null)
  if (views.length === 0) return null
  const tightest = views.reduce((a, b) => (a.left! <= b.left! ? a : b))
  return <span className="bs-limit-line" data-tone={tightest.tone} data-provider={provider} aria-hidden><i style={{ transform: `scaleX(${tightest.left! / 100})` }} /></span>
}

/** One line: what is left, for places that already have a title. Opens the card. */
export function LimitsLeft({ provider }: { provider: UsageProvider }) {
  const limits = useAccountLimits(provider)
  const parts = [limits?.fiveHour && meterView('Session', limits.fiveHour), limits?.weekly && meterView('Week', limits.weekly)]
    .filter((view): view is MeterView => !!view && view.left !== null)
  if (parts.length === 0) return null
  return <button type="button" className="bs-limits-left" data-testid="limits-left" {...usageHover(provider)} onClick={event => openUsageCard(provider, event.currentTarget, { pinned: true })}>
    {parts.map(view => <span key={view.label} data-tone={view.tone}>{view.label} <b>{view.left}%</b></span>)} left
  </button>
}

export function UsageCardHost() {
  const card = useUsageCard()
  // The leader and the palette open it without a pointer: hang it from the provider of the focused pane.
  useEffect(() => {
    const onOpen = () => {
      const paneId = activeTerminalPaneId()
      const own = paneUsageEntries().find(([id]) => id === paneId)?.[1].provider
      const provider = own ?? 'claude'
      const icon = document.querySelector(`.bs-topbar__launcher--${provider}`)
      if (icon) openUsageCard(provider, icon, { paneId: own ? paneId : null, pinned: true })
    }
    // A press on the icon starts the agent or its menu, so a card that was about to open must not.
    const onPress = () => window.clearTimeout(hoverTimer)
    const onMenu = () => { window.clearTimeout(hoverTimer); closeUsageCard() }
    window.addEventListener('pointerdown', onPress, true)
    window.addEventListener('usage:open', onOpen)
    window.addEventListener('contextmenu', onMenu, true)
    return () => { window.removeEventListener('usage:open', onOpen); window.removeEventListener('contextmenu', onMenu, true); window.removeEventListener('pointerdown', onPress, true) }
  }, [])
  return card ? <Card card={card} /> : null
}

function Meter({ view, provider }: { view: MeterView; provider: UsageProvider }) {
  return <div className="bs-usage__meter" data-tone={view.tone}>
    <div className="bs-usage__meter-head"><span>{view.label}</span>{view.left === null ? <span>reset</span> : <strong>{view.left}<small>% left</small></strong>}</div>
    <div className="bs-usage__track" role="meter" aria-label={`${view.label} left`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={view.left ?? undefined} data-provider={provider}>
      {view.left !== null && <i style={{ transform: `scaleX(${view.left / 100})` }} />}
      {view.left !== null && <b style={{ left: `${view.even}%` }} title={`An even pace would have ${view.even}% left now`} />}
    </div>
    <p>{view.note ? <><em>{view.note}</em>, {view.resets}</> : view.resets}</p>
  </div>
}

function Running({ provider }: { provider: UsageProvider }) {
  const { projects } = useProjects()
  const runs = useHeadlessRuns().filter(run => run.alive && run.provider === provider)
  const panes = paneUsageEntries().filter(([, usage]) => usage.provider === provider)
  if (runs.length === 0 && panes.length === 0) return null
  return <section aria-label="Running now">
    <h4>Running now</h4>
    {panes.slice(0, 4).map(([paneId, usage]) => {
      const where = locatePane(paneId)
      const percent = contextPercent(usage)
      const tab = paneTabNumber(paneId)
      return <button key={paneId} type="button" className="bs-usage__row" onClick={() => { closeUsageCard(); showPane(paneId) }}>
        <span className="codicon codicon-terminal" aria-hidden />
        <span>{projects.find(project => project.id === where?.projectId)?.name ?? 'This workspace'}{tab ? `, tab ${tab}` : ''}</span>
        {percent !== null && <small>{Math.round(percent)}% of context</small>}
      </button>
    })}
    {runs.slice(0, 4).map(run => <button key={run.id} type="button" className="bs-usage__row" onClick={() => { closeUsageCard(); setHeadlessRunMode(run.id, 'floating') }}>
      <span className="codicon codicon-server-process" aria-hidden /><span>{run.commandSummary || 'Headless run'}</span><small>headless</small>
    </button>)}
  </section>
}

function PaneSession({ paneId }: { paneId: string }) {
  const usage = usePaneUsage(paneId)
  if (!usage) return null
  const percent = contextPercent(usage)
  if (percent === null && usage.contextTokens === null && !usage.tokens) return null
  return <section aria-label="This session">
    <h4>This session</h4>
    {percent !== null && <div className="bs-usage__meter" data-tone={percent >= 95 ? 'out' : percent >= 80 ? 'low' : 'ok'}>
      <div className="bs-usage__meter-head"><span>Context used</span><strong>{Math.round(percent)}<small>%</small></strong></div>
      <div className="bs-usage__track" data-provider={usage.provider} role="meter" aria-label="Context used" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(percent)}><i style={{ transform: `scaleX(${percent / 100})` }} /></div>
    </div>}
    <dl className="bs-usage__facts">
      {usage.contextTokens !== null && <><dt>Context</dt><dd>{formatTokens(usage.contextTokens)}{usage.contextWindow ? ` of ${formatTokens(usage.contextWindow)}` : ''}</dd></>}
      {usage.tokens && <><dt>In</dt><dd>{formatTokens(usage.tokens.input + usage.tokens.cacheCreate)}</dd><dt>From cache</dt><dd>{formatTokens(usage.tokens.cacheRead)}</dd><dt>Out</dt><dd>{formatTokens(usage.tokens.output)}</dd></>}
      {usage.subagents > 0 && <><dt>Subagents</dt><dd>{usage.subagents}</dd></>}
    </dl>
  </section>
}

function Card({ card }: { card: UsageCardState }) {
  const { provider } = card
  const limits = useAccountLimits(provider)
  const days = useUsageDays(provider)
  const ref = useRef<HTMLDivElement>(null)
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null)
  const [reading, setReading] = useState<'idle' | 'busy' | string>('idle')
  const [, redraw] = useState(0)

  // The list of running sessions has no subscription of its own.
  useEffect(() => subscribePaneUsage(() => redraw(n => n + 1)), [])

  useLayoutEffect(() => {
    const box = ref.current?.getBoundingClientRect()
    if (!box) return
    const { anchor } = card
    const left = Math.max(8, Math.min((anchor.left + anchor.right) / 2 - box.width / 2, window.innerWidth - box.width - 8))
    const below = anchor.bottom + 8
    setPlace({ left, top: below + box.height > window.innerHeight - 8 && anchor.top - box.height - 8 > 8 ? anchor.top - box.height - 8 : below })
  }, [card, limits, days])
  useEffect(() => { if (card.pinned) ref.current?.focus({ preventScroll: true }) }, [card.pinned])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // A card the pointer left behind never takes a key: Escape belongs to the
      // editor or dialog that has focus. It just gets out of the way.
      if (!card.pinned) {
        if (!ref.current?.contains(document.activeElement) && !['Meta', 'Control', 'Shift', 'Alt', 'Tab'].includes(event.key)) closeUsageCard()
        return
      }
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeUsageCard(); return }
      if (!ref.current?.contains(document.activeElement)) return
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
      event.preventDefault()
      showUsageProvider(PROVIDERS[(PROVIDERS.indexOf(provider) + (event.key === 'ArrowRight' ? 1 : 2)) % 3])
    }
    const onDown = (event: globalThis.PointerEvent) => { if (!ref.current?.contains(event.target as Node)) closeUsageCard() }
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('pointerdown', onDown, true)
    return () => { window.removeEventListener('keydown', onKey, true); window.removeEventListener('pointerdown', onDown, true) }
  }, [card.pinned, provider])

  const label = USAGE_PROVIDER_LABEL[provider]
  const views = [limits?.fiveHour && meterView('Session', limits.fiveHour), limits?.weekly && meterView('Week', limits.weekly)].filter((view): view is MeterView => !!view)
  const today = days?.[days.length - 1]
  const most = Math.max(1, ...(days ?? []).map(freshTokens))
  const age = readingAge(limits?.limitsAt ?? null)

  const readNow = () => {
    setReading('busy')
    readGeminiUsage().then(() => setReading('idle'), error => setReading(String(error)))
  }

  return <div ref={ref} className="bs-usage" role="dialog" aria-label={`${label} usage`} tabIndex={-1} data-pinned={card.pinned || undefined} data-testid="usage-card"
    style={place ?? { left: 0, top: 0, visibility: 'hidden' }}
    onPointerEnter={cancelLeave} onPointerLeave={() => { if (!card.pinned) leaveSoon() }} onFocus={cancelLeave}>
    <header>
      <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden data-provider={provider}><ProviderMarkPath id={provider} /></svg>
      <strong>{label}</strong>
      {card.pinned
        ? <span className="bs-usage__tabs" role="group" aria-label="Provider">{PROVIDERS.filter(id => id !== provider).map(id => <button key={id} type="button" onClick={() => showUsageProvider(id)}>{USAGE_PROVIDER_LABEL[id]}</button>)}</span>
        : <button type="button" onClick={pinUsageCard}>Keep open</button>}
      {card.pinned && <button type="button" aria-label="Close" onClick={closeUsageCard}><span className="codicon codicon-close" aria-hidden /></button>}
    </header>

    {views.length > 0
      ? <>{views.map(view => <Meter key={view.label} view={view} provider={provider} />)}</>
      : <p className="bs-usage__unknown">{provider === 'claude'
        ? 'No limits seen yet. Claude reports them at the end of a turn, in a session started from this app.'
        : provider === 'codex' ? 'No limits seen yet. Codex writes them to its session file after a turn.'
          : 'No limits seen yet. Gemini reports them while a session runs.'}</p>}

    {card.paneId && <PaneSession paneId={card.paneId} />}

    {today && <section aria-label="Tokens by day">
      <h4>Today <strong>{formatTokens(freshTokens(today))} tokens</strong></h4>
      <div className="bs-usage__days">{days!.map(day => <i key={day.day} data-provider={provider} style={{ height: `${Math.max(3, Math.round((freshTokens(day) / most) * 28))}px` }} title={`${day.day}: ${formatTokens(freshTokens(day))} tokens, ${formatTokens(day.cacheRead)} more read from cache`} />)}</div>
    </section>}

    <Running provider={provider} />

    <footer>
      <button type="button" onClick={() => { closeUsageCard(); openAgentConfig(provider) }}>Configuration</button>
      <button type="button" onClick={() => { closeUsageCard(); openDesignerView('history') }}>Conversations</button>
      {provider === 'gemini' && <button type="button" disabled={reading === 'busy'} onClick={readNow} title="Runs `agy usage` once. It prints your limits and uses no tokens.">{reading === 'busy' ? 'Reading' : 'Read now'}</button>}
      {age && <span>Read {age}</span>}
    </footer>
    {reading !== 'idle' && reading !== 'busy' && <p className="bs-usage__unknown" role="alert">Could not read it: {reading}</p>}
  </div>
}

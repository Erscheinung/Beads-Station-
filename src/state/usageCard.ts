// The usage card: one provider's limits, opened from its icon in the top bar,
// from a pane's usage chip, or with the leader (g u).
//
// Opening it reads files on this machine and nothing else. No CLI is started
// and no tokens are spent. The one exception is Gemini's "Read now", which
// runs `agy usage` because Antigravity keeps no readable limits on disk, and
// only when that button is pressed.

import { useSyncExternalStore } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { readMeter, type DayUsage, type LimitWindow, type Meter } from '../components/designer/transcripts'
import { accountLimits, applyAccountLimits, subscribePaneUsage, type AccountLimits, type UsageProvider } from './paneUsage'

export interface UsageCardState {
  provider: UsageProvider
  /** Show this pane's own session too. */
  paneId: string | null
  /** The control it hangs from. */
  anchor: { left: number; right: number; bottom: number; top: number }
  /** Pinned: stays until closed. Otherwise it follows the pointer. */
  pinned: boolean
}

let card: UsageCardState | null = null
let meter: { value: Meter; at: number } | null = null
let reading = false
const listeners = new Set<() => void>()
const emit = () => listeners.forEach(listener => listener())
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }

/** Session files are re-read at most this often, however often the card opens. */
const METER_FRESH_MS = 5 * 60_000

function readLocalFiles(): void {
  if (reading || (meter && Date.now() - meter.at < METER_FRESH_MS)) return
  reading = true
  void readMeter()
    .then(value => {
      if (!value) return
      meter = { value, at: Date.now() }
      const codex = value.codex
      const at = codex?.observedAt ? Date.parse(codex.observedAt) : NaN
      if (codex && Number.isFinite(at)) applyAccountLimits('codex', { fiveHour: codex.primary, weekly: codex.secondary, limitsAt: at })
    })
    .catch(() => { /* the card says what is unknown */ })
    .finally(() => { reading = false; emit() })
}

export function openUsageCard(provider: UsageProvider, element: Element, options: { paneId?: string | null; pinned?: boolean } = {}): void {
  const { left, right, bottom, top } = element.getBoundingClientRect()
  card = { provider, paneId: options.paneId ?? null, anchor: { left, right, bottom, top }, pinned: options.pinned ?? false }
  readLocalFiles()
  emit()
}
export function pinUsageCard(): void { if (card && !card.pinned) { card = { ...card, pinned: true }; emit() } }
export function closeUsageCard(): void { if (card) { card = null; emit() } }
/** Another provider in the same place. */
export function showUsageProvider(provider: UsageProvider): void { if (card) { card = { ...card, provider, paneId: null }; emit() } }

export function useUsageCard(): UsageCardState | null { return useSyncExternalStore(subscribe, () => card, () => card) }

export function useAccountLimits(provider: UsageProvider): AccountLimits | null {
  return useSyncExternalStore(subscribePaneUsage, () => accountLimits(provider), () => null)
}

/** Tokens per day for the last week, oldest first, or null when this provider records none we can read. */
export function useUsageDays(provider: UsageProvider): DayUsage[] | null {
  useSyncExternalStore(subscribe, () => meter?.at ?? 0, () => 0)
  if (!meter) return null
  return provider === 'claude' ? meter.value.claudeDays : provider === 'codex' ? meter.value.codexDays ?? null : null
}

interface GeminiUsage { fiveHour: LimitWindow | null; weekly: LimitWindow | null }
/** Runs `agy usage` once. Only ever called from the button that says so. */
export async function readGeminiUsage(): Promise<void> {
  const found = await invoke<GeminiUsage>('gemini_usage')
  applyAccountLimits('gemini', { ...found, limitsAt: Date.now() })
}

export function __resetUsageCardForTest(): void { card = null; meter = null; reading = false; emit() }

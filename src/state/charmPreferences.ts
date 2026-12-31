// Settings for the optional "charm": the pixel cat, the agent-mood face in the
// status bar and the idle ASCII scenes. Each has its own switch, and one master
// switch turns all of it off. Small on purpose: this file is in the startup
// bundle, the animation code is not.

import { useSyncExternalStore } from 'react'
import { persistDurableUserConfigKey } from '../lib/durableUserConfig'

export type SceneId = 'aquarium' | 'rain' | 'stars' | 'bonsai' | 'warp' | 'beadrain' | 'life' | 'city' | 'lighthouse' | 'fireflies' | 'orbits' | 'crossing' | 'jellyfish' | 'rooftop' | 'mycelium' | 'terminal'
export const SCENE_IDS: readonly SceneId[] = ['aquarium', 'rain', 'stars', 'bonsai', 'warp', 'beadrain', 'life', 'city', 'lighthouse', 'fireflies', 'orbits', 'crossing', 'jellyfish', 'rooftop', 'mycelium', 'terminal']
export const SCENE_LABEL: Record<SceneId, string> = {
  crossing: 'Night crossing', jellyfish: 'Jellyfish', rooftop: 'Rooftop meteors', mycelium: 'Glowing mycelium', terminal: 'Cat terminal',
  aquarium: 'Aquarium', rain: 'Rain and lightning', stars: 'Night sky', bonsai: 'Bonsai through the seasons',
  warp: 'Warp speed', beadrain: 'Falling beads', life: 'Game of life', city: 'Night city', lighthouse: 'Lighthouse and sea', fireflies: 'Fireflies', orbits: 'Orbiting planets',
}
/** Where an idle scene may appear: over the whole window, or only where you are not working. */
export type IdleArea = 'full' | 'empty'

export const CAT_COATS = ['tuxedo', 'ginger', 'grey', 'calico', 'void'] as const
export type CatCoat = typeof CAT_COATS[number]

export interface CharmPreferences {
  /** Master switch: when on, nothing below shows or runs. */
  reduceAll: boolean
  cat: boolean
  coat: CatCoat
  mascot: boolean
  idle: boolean
  /** Minutes without input before an idle scene appears. */
  idleMinutes: number
  /** One scene, or rotate through all of them. */
  scene: SceneId | 'rotate'
  /** Full window, or only in empty areas and over panes that are not focused. */
  idleArea: IdleArea
}

export const DEFAULT_CHARM: CharmPreferences = { reduceAll: false, cat: true, coat: 'tuxedo', mascot: true, idle: true, idleMinutes: 10, scene: 'rotate', idleArea: 'full' }
export const IDLE_MINUTES_RANGE = { min: 1, max: 120 } as const

const STORAGE_KEY = 'beads-station.charm-preferences'

export function normalizeCharm(value: unknown): CharmPreferences {
  const raw = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>
  const minutes = typeof raw.idleMinutes === 'number' && Number.isFinite(raw.idleMinutes) ? Math.round(raw.idleMinutes) : DEFAULT_CHARM.idleMinutes
  return {
    reduceAll: raw.reduceAll === true,
    cat: raw.cat !== false,
    coat: CAT_COATS.includes(raw.coat as CatCoat) ? raw.coat as CatCoat : DEFAULT_CHARM.coat,
    mascot: raw.mascot !== false,
    idle: raw.idle !== false,
    idleMinutes: Math.min(IDLE_MINUTES_RANGE.max, Math.max(IDLE_MINUTES_RANGE.min, minutes)),
    scene: raw.scene === 'rotate' || SCENE_IDS.includes(raw.scene as SceneId) ? (raw.scene as CharmPreferences['scene']) : 'rotate',
    idleArea: raw.idleArea === 'empty' ? 'empty' : 'full',
  }
}

function load(): CharmPreferences {
  try { return normalizeCharm(JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}')) } catch { return { ...DEFAULT_CHARM } }
}

let state = load()
const listeners = new Set<() => void>()

export function getCharmPreferences(): CharmPreferences { return state }
export function subscribeCharmPreferences(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
export function useCharmPreferences(): CharmPreferences {
  return useSyncExternalStore(subscribeCharmPreferences, getCharmPreferences, getCharmPreferences)
}

export function setCharmPreferences(next: Partial<CharmPreferences>): void {
  const updated = normalizeCharm({ ...state, ...next })
  if ((Object.keys(updated) as (keyof CharmPreferences)[]).every(key => updated[key] === state[key])) return
  state = updated
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)) } catch { /* optional */ }
  persistDurableUserConfigKey(STORAGE_KEY)
  listeners.forEach(listener => listener())
}

export function resetCharmPreferences(): void {
  setCharmPreferences({ ...DEFAULT_CHARM })
}

export function __resetCharmPreferencesForTest(): void {
  state = { ...DEFAULT_CHARM }
  listeners.forEach(listener => listener())
}

/** The system asks for less motion. Read on demand, never cached. */
export function prefersReducedMotion(): boolean {
  try { return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches } catch { return false }
}

export type CharmFeature = 'cat' | 'mascot' | 'idle'

/** Whether a feature may show. The mascot stays (static) under reduced motion; the moving pieces do not. */
export function charmEnabled(feature: CharmFeature, prefs: CharmPreferences = state): boolean {
  if (prefs.reduceAll || !prefs[feature]) return false
  if (feature !== 'mascot' && prefersReducedMotion()) return false
  return true
}

/** Test hook: `window.__bsCharmTimeScale = 1000` makes minutes pass in milliseconds. */
export function charmTimeScale(): number {
  const scale = typeof window === 'undefined' ? undefined : (window as unknown as { __bsCharmTimeScale?: number }).__bsCharmTimeScale
  return typeof scale === 'number' && scale >= 1 ? scale : 1
}

// Ticket ↔ session links (Code-d2o.5).
//
// A ticket used to find its sessions only by looking for its id in each
// session's first prompt, so an edited prompt lost the link. Now a link is
// also recorded when a session works on a ticket (the Designer session learns
// the exact session id from the agent's own report) and when the user links a
// conversation by hand from History. Prompt matching stays as the fallback.
//
// Stored per workspace in the durable app config: ids only, no text.

import { useSyncExternalStore } from 'react'
import { persistDurableUserConfigKey } from '../lib/durableUserConfig'

export type LinkProvider = 'claude' | 'codex' | 'gemini'
export interface TicketLink { provider: LinkProvider; sessionId: string; source: 'session' | 'manual'; at: number }
type Store = Record<string, Record<string, TicketLink[]>>

export const TICKET_LINKS_KEY = 'beads-station.ticket-links.v1'
const MAX_PER_TICKET = 50

const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/

/** A bead id as typed by a person: `Code-12`, `Code-12.3`. */
export function isBeadId(value: string): boolean {
  return /^[A-Za-z][A-Za-z0-9_]*-[A-Za-z0-9]+(\.[A-Za-z0-9]+)*$/.test(value.trim())
}

let store: Store = load()
const listeners = new Set<() => void>()

function load(): Store {
  try {
    const parsed = JSON.parse(localStorage.getItem(TICKET_LINKS_KEY) ?? '{}')
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Store : {}
  } catch { return {} }
}

function save(next: Store) {
  store = next
  try { localStorage.setItem(TICKET_LINKS_KEY, JSON.stringify(store)) } catch { /* in memory only */ }
  persistDurableUserConfigKey(TICKET_LINKS_KEY)
  listeners.forEach(listener => listener())
}

export function linksForTicket(workspaceId: string, beadId: string): TicketLink[] {
  return store[workspaceId]?.[beadId] ?? []
}

/** Tickets a session is linked to, in this workspace. */
export function ticketsForSession(workspaceId: string, provider: LinkProvider, sessionId: string): string[] {
  return Object.entries(store[workspaceId] ?? {}).filter(([, links]) => links.some(link => link.provider === provider && link.sessionId === sessionId)).map(([bead]) => bead)
}

/** Record a link. Repeating one is a no-op; returns whether anything changed. */
export function linkSession(workspaceId: string, beadId: string, provider: LinkProvider, sessionId: string, source: TicketLink['source']): boolean {
  if (!workspaceId || !isBeadId(beadId) || !ID.test(sessionId)) return false
  const ticket = linksForTicket(workspaceId, beadId)
  if (ticket.some(link => link.provider === provider && link.sessionId === sessionId)) return false
  const nextTicket = [{ provider, sessionId, source, at: Date.now() }, ...ticket].slice(0, MAX_PER_TICKET)
  save({ ...store, [workspaceId]: { ...(store[workspaceId] ?? {}), [beadId.trim()]: nextTicket } })
  return true
}

export function unlinkSession(workspaceId: string, beadId: string, provider: LinkProvider, sessionId: string): void {
  const ticket = linksForTicket(workspaceId, beadId)
  const next = ticket.filter(link => !(link.provider === provider && link.sessionId === sessionId))
  if (next.length === ticket.length) return
  save({ ...store, [workspaceId]: { ...(store[workspaceId] ?? {}), [beadId]: next } })
}

export function useTicketLinks(): Store {
  return useSyncExternalStore(listener => { listeners.add(listener); return () => { listeners.delete(listener) } }, () => store, () => store)
}

export function __resetTicketLinksForTest() {
  store = {}
  try { localStorage.removeItem(TICKET_LINKS_KEY) } catch { /* noop */ }
}

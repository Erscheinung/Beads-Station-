import { beforeEach, describe, expect, it } from 'vitest'
import { __resetTicketLinksForTest, isBeadId, linkSession, linksForTicket, ticketsForSession, unlinkSession, TICKET_LINKS_KEY } from './ticketLinks'

describe('ticket links', () => {
  beforeEach(() => __resetTicketLinksForTest())

  it('records a session once per ticket and survives in storage', () => {
    expect(linkSession('ws', 'Code-12', 'claude', 'abc-123', 'session')).toBe(true)
    expect(linkSession('ws', 'Code-12', 'claude', 'abc-123', 'manual')).toBe(false)
    expect(linksForTicket('ws', 'Code-12')).toHaveLength(1)
    expect(JSON.parse(localStorage.getItem(TICKET_LINKS_KEY)!).ws['Code-12'][0].sessionId).toBe('abc-123')
    expect(ticketsForSession('ws', 'claude', 'abc-123')).toEqual(['Code-12'])
    expect(ticketsForSession('other', 'claude', 'abc-123')).toEqual([])
  })

  it('refuses bad ids and unlinks', () => {
    expect(linkSession('ws', 'not a bead', 'codex', 'x', 'manual')).toBe(false)
    expect(linkSession('ws', 'Code-1', 'codex', 'bad id with spaces', 'manual')).toBe(false)
    linkSession('ws', 'Code-1.2', 'codex', 'r1', 'manual')
    unlinkSession('ws', 'Code-1.2', 'codex', 'r1')
    expect(linksForTicket('ws', 'Code-1.2')).toEqual([])
  })

  it('knows a bead id when it sees one', () => {
    expect(isBeadId('Code-d2o.5')).toBe(true)
    expect(isBeadId(' Code-12 ')).toBe(true)
    expect(isBeadId('Code')).toBe(false)
    expect(isBeadId('rm -rf')).toBe(false)
  })
})

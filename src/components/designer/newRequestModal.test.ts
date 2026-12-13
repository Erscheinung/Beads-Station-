import { describe, expect, it } from 'vitest'
import { COMMANDS } from '../../state/commands'
import { consumePendingSessionTicket, formatRequestNotes, handTicketToSession } from './NewRequestModal'
import type { Issue } from '../../types/issue'

describe('NewRequestModal helpers & shortcut registration', () => {
  it('registers quickRequest with Mod+Shift+N default binding', () => {
    const cmd = COMMANDS.find(c => c.id === 'quickRequest')
    expect(cmd).toBeDefined()
    expect(cmd?.binding).toBe('Mod+Shift+N')
  })

  it('formats optional context and parent epic into a clean note', () => {
    expect(formatRequestNotes('', '')).toBeNull()
    expect(formatRequestNotes('  Needs dark mode  ', '')).toBe('Designer request context:\nNeeds dark mode')
    expect(formatRequestNotes('Keep it fast', 'Code-123')).toBe('Parent epic: Code-123\n\nDesigner request context:\nKeep it fast')
  })

  it('hands a newly created ticket to Session once and clears it on consume', () => {
    const issue = { id: 'Code-99', title: 'Polish modal' } as Issue
    handTicketToSession(issue)
    expect(consumePendingSessionTicket()?.id).toBe('Code-99')
    expect(consumePendingSessionTicket()).toBeNull()
  })
})

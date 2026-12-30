import { describe, expect, it } from 'vitest'
import { matchingSections, RESETTABLE_SECTIONS, rowMatchesQuery, SETTINGS_GROUPS, SETTINGS_SECTIONS } from './settingsSearch'

describe('settingsSearch', () => {
  it('groups every settings section exactly once', () => {
    const flattened = SETTINGS_GROUPS.flatMap(g => [...g.sections])
    expect(flattened).toEqual([...SETTINGS_SECTIONS])
  })

  it('matches sections by keyword and title', () => {
    expect(matchingSections('scrollback')).toEqual(['Terminal'])
    expect(matchingSections('handoff')).toEqual(['Sessions', 'Todoist'])
    expect(matchingSections('resize')).toContain('Keyboard shortcuts')
    expect(matchingSections('nonexistent-xyz-setting')).toEqual([])
  })

  it('filters individual rows by multi-word query while showing all rows when section name matches', () => {
    expect(rowMatchesQuery('Terminal', '', 'Scrollback lines')).toBe(true)
    expect(rowMatchesQuery('Terminal', 'terminal', 'Scrollback lines')).toBe(true)
    expect(rowMatchesQuery('Terminal', 'scrollback', 'Scrollback lines more history')).toBe(true)
    expect(rowMatchesQuery('Terminal', 'scrollback', 'Cursor shape block bar')).toBe(false)
    expect(rowMatchesQuery('Sessions', 'auto continue', 'Auto-continue after 5-hour limit resets')).toBe(true)
  })

  it('marks all configurable sections as resettable', () => {
    for (const section of ['General', 'Appearance', 'Terminal', 'Notifications', 'Charm', 'Keyboard shortcuts', 'Sessions'] as const) {
      expect(RESETTABLE_SECTIONS.has(section)).toBe(true)
    }
    expect(RESETTABLE_SECTIONS.has('About')).toBe(false)
  })
})

describe('matchingSections ranking', () => {
  it('puts a section whose word starts with the query before one matching inside a word', () => {
    expect(matchingSections('cat')[0]).toBe('Charm')
    expect(matchingSections('cat')).toContain('Notifications')
    for (const query of ['phone', 'remote control', 'reminders', 'away']) expect(matchingSections(query)).toContain('Notifications')
  })
})

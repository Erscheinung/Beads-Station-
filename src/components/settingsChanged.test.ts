import { describe, expect, it } from 'vitest'
import { changedSettingTitles, rowTitle, type SettingsValues } from './settingsChanged'
import { DEFAULT_CHARM } from '../state/charmPreferences'
import { DEFAULT_NOTIFICATION_PREFERENCES } from '../state/notificationPreferences'
import { DEFAULT_SESSION_PREFERENCES } from '../state/sessionPreferences'
import { DEFAULT_TERMINAL_APPEARANCE } from '../state/terminalAppearance'
import { DEFAULT_UI_PREFERENCES } from '../state/uiPreferences'

const defaults = (): SettingsValues => ({
  terminal: { ...DEFAULT_TERMINAL_APPEARANCE }, charm: { ...DEFAULT_CHARM }, notifications: { ...DEFAULT_NOTIFICATION_PREFERENCES },
  session: { ...DEFAULT_SESSION_PREFERENCES }, ui: { ...DEFAULT_UI_PREFERENCES },
})

describe('settings changed from the default (0.2.7)', () => {
  it('lists nothing for defaults and exactly the rows that differ', () => {
    expect(changedSettingTitles(defaults()).size).toBe(0)
    const values = defaults()
    values.terminal.fontSize = 15
    values.charm.cat = false
    values.terminal.cmdColorCustom = '#000000'
    expect([...changedSettingTitles(values)].sort()).toEqual(['Font size', 'Typed command colour', 'Walking cat'])
  })

  it('marks the Phone rows (0.2.9)', () => {
    const values = defaults()
    values.notifications.phoneClaude = true
    values.notifications.phoneIdleMinutes = 10
    expect([...changedSettingTitles(values)].sort()).toEqual(['Claude on my phone (Remote Control)', 'Count me as away after'])
  })

  it('reads a row title without its hint text', () => {
    const row = document.createElement('label')
    row.innerHTML = '<span>Font size<small>Shortcuts…</small></span><input>'
    expect(rowTitle(row)).toBe('Font size')
  })
})

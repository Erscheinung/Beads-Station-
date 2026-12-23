import { afterEach, describe, expect, it } from 'vitest'
import {
  __resetLocalQwenForTest,
  buildLocalQwenEmbedUrl,
  DEFAULT_LOCAL_QWEN_PREFERENCES,
  getLocalQwenDockOpen,
  getLocalQwenPreferences,
  LOCAL_QWEN_STORAGE_KEY,
  resetLocalQwenPreferences,
  setLocalQwenDockOpen,
  setLocalQwenPreferences,
  showLocalQwenDesignerTab,
  showLocalQwenShortcut,
  toggleLocalQwenDock,
  validateLoopbackUrl,
} from './localQwen'
import { isDurableUserConfigKey } from '../lib/durableUserConfig'

afterEach(() => {
  __resetLocalQwenForTest()
  localStorage.clear()
})

describe('local Qwen preferences', () => {
  it('is off by default with the documented defaults', () => {
    expect(DEFAULT_LOCAL_QWEN_PREFERENCES).toEqual({ enabled: false, url: 'http://127.0.0.1:3090', placement: 'both', dockDefaultView: 'chat' })
    expect(getLocalQwenPreferences()).toEqual(DEFAULT_LOCAL_QWEN_PREFERENCES)
    expect(showLocalQwenShortcut(getLocalQwenPreferences())).toBe(false)
    expect(showLocalQwenDesignerTab(getLocalQwenPreferences())).toBe(false)
    expect(getLocalQwenDockOpen()).toBe(false)
  })

  it('is durable user config and saves on write', () => {
    expect(isDurableUserConfigKey(LOCAL_QWEN_STORAGE_KEY)).toBe(true)
    setLocalQwenPreferences({ enabled: true, placement: 'designer-tab' })
    expect(JSON.parse(localStorage.getItem(LOCAL_QWEN_STORAGE_KEY) ?? '{}')).toMatchObject({ enabled: true, placement: 'designer-tab' })
  })

  it('keeps the last valid URL when an invalid one is written', () => {
    setLocalQwenPreferences({ url: 'http://localhost:8080/' })
    expect(getLocalQwenPreferences().url).toBe('http://localhost:8080')
    setLocalQwenPreferences({ url: 'https://example.com' })
    expect(getLocalQwenPreferences().url).toBe('http://localhost:8080')
  })

  it('resets to defaults', () => {
    setLocalQwenPreferences({ enabled: true, url: 'http://127.0.0.1:9000', placement: 'terminal-shortcut', dockDefaultView: 'jobs' })
    resetLocalQwenPreferences()
    expect(getLocalQwenPreferences()).toEqual(DEFAULT_LOCAL_QWEN_PREFERENCES)
  })
})

describe('validateLoopbackUrl', () => {
  it.each([
    ['http://127.0.0.1:3090', 'http://127.0.0.1:3090'],
    ['http://127.0.0.1:3090/', 'http://127.0.0.1:3090'],
    ['  http://localhost:1  ', 'http://localhost:1'],
    ['http://LOCALHOST:65535', 'http://localhost:65535'],
    ['HTTP://127.0.0.1:80', 'http://127.0.0.1:80'],
  ])('accepts %s', (raw, origin) => {
    expect(validateLoopbackUrl(raw)).toEqual({ valid: true, origin })
  })

  it.each([
    '',
    'http://127.0.0.1',
    'http://localhost',
    'https://127.0.0.1:3090',
    'http://0.0.0.0:3090',
    'http://192.168.1.10:3090',
    'http://10.0.0.2:3090',
    'http://127.1:3090',
    'http://example.com:3090',
    'http://localhost.example.com:3090',
    'http://127.0.0.1:3090/desktop',
    'http://127.0.0.1:3090/?x=1',
    'http://127.0.0.1:3090/#top',
    'http://user:pass@127.0.0.1:3090',
    'http://user@localhost:3090',
    'http://127.0.0.1:0',
    'http://127.0.0.1:65536',
    'http://127.0.0.1:99999',
    'http://[::1]:3090',
    'javascript:alert(1)',
    'data:text/html,hi',
    'file:///etc/passwd',
    'ws://127.0.0.1:3090',
  ])('rejects %s', raw => {
    const result = validateLoopbackUrl(raw)
    expect(result.valid).toBe(false)
    if (!result.valid) expect(result.error).toBeTruthy()
  })
})

describe('buildLocalQwenEmbedUrl', () => {
  it('builds the desktop embed URL from a loopback origin', () => {
    expect(buildLocalQwenEmbedUrl('http://127.0.0.1:3090/', { mode: 'dock', view: 'chat', look: 'paper' }))
      .toBe('http://127.0.0.1:3090/desktop?embed=beads-station&mode=dock&view=chat&look=paper')
    expect(buildLocalQwenEmbedUrl('http://localhost:4000', { mode: 'tab', view: 'overview', look: 'standard' }))
      .toBe('http://localhost:4000/desktop?embed=beads-station&mode=tab&view=overview&look=standard')
  })

  it('returns null for anything that is not loopback', () => {
    expect(buildLocalQwenEmbedUrl('https://evil.example', { mode: 'tab', view: 'jobs', look: 'standard' })).toBeNull()
    expect(buildLocalQwenEmbedUrl('javascript:alert(1)', { mode: 'tab', view: 'jobs', look: 'standard' })).toBeNull()
  })
})

describe('placement helpers', () => {
  it('follows enabled and placement', () => {
    const base = { ...DEFAULT_LOCAL_QWEN_PREFERENCES, enabled: true }
    expect(showLocalQwenShortcut({ ...base, placement: 'both' })).toBe(true)
    expect(showLocalQwenDesignerTab({ ...base, placement: 'both' })).toBe(true)
    expect(showLocalQwenShortcut({ ...base, placement: 'terminal-shortcut' })).toBe(true)
    expect(showLocalQwenDesignerTab({ ...base, placement: 'terminal-shortcut' })).toBe(false)
    expect(showLocalQwenShortcut({ ...base, placement: 'designer-tab' })).toBe(false)
    expect(showLocalQwenDesignerTab({ ...base, placement: 'designer-tab' })).toBe(true)
    expect(showLocalQwenShortcut({ ...base, enabled: false })).toBe(false)
    expect(showLocalQwenDesignerTab({ ...base, enabled: false })).toBe(false)
  })
})

describe('dock open state', () => {
  it('cannot open while disabled', () => {
    setLocalQwenDockOpen(true)
    expect(getLocalQwenDockOpen()).toBe(false)
    toggleLocalQwenDock()
    expect(getLocalQwenDockOpen()).toBe(false)
  })

  it('toggles when enabled and closes when disabled', () => {
    setLocalQwenPreferences({ enabled: true })
    toggleLocalQwenDock()
    expect(getLocalQwenDockOpen()).toBe(true)
    setLocalQwenPreferences({ enabled: false })
    expect(getLocalQwenDockOpen()).toBe(false)
  })

  it('closes when placement drops the terminal shortcut', () => {
    setLocalQwenPreferences({ enabled: true, placement: 'terminal-shortcut' })
    setLocalQwenDockOpen(true)
    expect(getLocalQwenDockOpen()).toBe(true)
    setLocalQwenPreferences({ placement: 'designer-tab' })
    expect(getLocalQwenDockOpen()).toBe(false)
  })

  it('is never saved', () => {
    setLocalQwenPreferences({ enabled: true })
    setLocalQwenDockOpen(true)
    expect(localStorage.getItem(LOCAL_QWEN_STORAGE_KEY)).not.toContain('open')
  })
})

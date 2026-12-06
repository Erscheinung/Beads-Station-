import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
const mock = vi.hoisted(() => ({ invoke: vi.fn() }))
vi.mock('@tauri-apps/api/core', () => ({ invoke: mock.invoke }))
import {
  __resetPaneUsageForTest, applyFileUsage, applyStatuslineUsage, getPaneUsage, limitsText, notePaneAgent,
  needsStatuslineInstall, parseUsageReport, refreshPaneUsage, statusbarUsage, subscribePaneUsage, usageChipText, usageTooltip, type PaneUsage,
} from './paneUsage'

const ID = '2c975569-13c1-43b2-8e7a-f88d6138d7d8'
const NOW = 1_763_640_000 // unix seconds

function usage(partial: Partial<PaneUsage>): PaneUsage {
  return { provider: 'claude', sessionId: ID, contextPercent: null, contextTokens: null, contextWindow: null, tokens: null, subagents: 0, subagentTokens: null, fiveHour: null, weekly: null, limitsAt: null, reported: false, startedAt: 0, updatedAt: 0, ...partial }
}

beforeEach(() => { __resetPaneUsageForTest(); mock.invoke.mockReset(); mock.invoke.mockResolvedValue(null) })
afterEach(() => { __resetPaneUsageForTest() })

describe('OSC 7770 usage reports', () => {
  it('reads the wrapper\'s flat payload', () => {
    const report = parseUsageReport(`usage;claude;{"session_id":"${ID}","context_window_size":200000,"five_hour":{"used_percentage":81.5,"resets_at":1763650800},"seven_day":{"used_percentage":69,"resets_at":1764000000},"used_percentage":42}`)
    expect(report).toEqual({
      provider: 'claude', sessionId: ID, contextPercent: 42, contextWindow: 200000,
      fiveHour: { usedPercent: 81.5, windowMinutes: 300, resetsAt: 1763650800 },
      weekly: { usedPercent: 69, windowMinutes: 10080, resetsAt: 1764000000 },
    })
  })

  it('reads Claude\'s own nested shape, base64, ISO and millisecond reset times', () => {
    const json = JSON.stringify({ session_id: ID, cwd: '~/Projekte/café', context_window: { used_percentage: 7, context_window_size: 1_000_000 }, rate_limits: { five_hour: { used_percentage: 12, resets_at: '2025-11-20T14:20:00Z' }, seven_day: { used_percentage: 3, resets_at: 1764000000000 } } })
    const base64 = btoa(String.fromCharCode(...new TextEncoder().encode(json)))
    const report = parseUsageReport(`usage;claude;${base64}`)!
    expect(report.contextPercent).toBe(7)
    expect(report.contextWindow).toBe(1_000_000)
    expect(report.fiveHour?.resetsAt).toBe(Math.round(Date.parse('2025-11-20T14:20:00Z') / 1000))
    expect(report.weekly?.resetsAt).toBe(1764000000)
  })

  it('keeps unknown fields unknown and rejects anything that is not a report', () => {
    expect(parseUsageReport(`usage;claude;{"session_id":"${ID}"}`)).toEqual({ provider: 'claude', sessionId: ID, contextPercent: null, contextWindow: null, fiveHour: null, weekly: null })
    expect(parseUsageReport('usage;claude;{"session_id":"../../x","used_percentage":"lots","five_hour":{"used_percentage":5}}')).toEqual({ provider: 'claude', sessionId: null, contextPercent: null, contextWindow: null, fiveHour: null, weekly: null })
    expect(parseUsageReport('usage;claude;{"five_hour":null,"seven_day":"x","used_percentage":140}')?.contextPercent).toBe(100)
    expect(parseUsageReport('usage;codex;{}')).toBeNull()
    expect(parseUsageReport('usage;gemini;[1]')).toBeNull()
    expect(parseUsageReport('session;claude;' + ID)).toBeNull()
    expect(parseUsageReport('usage;claude;')).toBeNull()
    expect(parseUsageReport('usage;claude;[1,2]')).toBeNull()
    expect(parseUsageReport('usage;claude;%%%')).toBeNull()
  })
})

describe('the pane usage store', () => {
  it('merges the status line and the session file, and starts over for a new session', async () => {
    const seen = vi.fn()
    const stop = subscribePaneUsage(seen)
    applyStatuslineUsage('p', { provider: 'claude', sessionId: ID, contextPercent: 42, contextWindow: 200000, fiveHour: { usedPercent: 80, windowMinutes: 300, resetsAt: NOW + 3600 }, weekly: null })
    applyFileUsage('p', { provider: 'claude', sessionId: ID, usage: { input: 10, output: 20, cacheRead: 30, cacheCreate: 0 }, subagents: 2, subagentUsage: { input: 1, output: 2, cacheRead: 3, cacheCreate: 0 }, contextTokens: 84000, contextWindow: null, limits: null })
    expect(getPaneUsage('p')).toMatchObject({ contextPercent: 42, contextTokens: 84000, contextWindow: 200000, subagents: 2, tokens: { output: 20 } })
    expect(seen).toHaveBeenCalled()
    // /clear: a new id. Totals belong to the old session; account limits do not.
    notePaneAgent('p', 'claude', '0123abcd-0123-4abc-8def-0123456789ab')
    expect(getPaneUsage('p')).toMatchObject({ contextPercent: null, tokens: null, subagents: 0, fiveHour: { usedPercent: 80 } })
    // A file reading for the old session is not applied to the new one.
    applyFileUsage('p', { provider: 'claude', sessionId: ID, usage: { input: 1, output: 1, cacheRead: 1, cacheCreate: 1 }, subagents: 0, subagentUsage: null, contextTokens: 5, contextWindow: null, limits: null })
    expect(getPaneUsage('p')?.tokens).toBeNull()
    notePaneAgent('p', null)
    expect(getPaneUsage('p')).toBeNull()
    stop()
  })

  it('reads the session file by provider and id (and cwd for codex/gemini), and not more often than needed', async () => {
    // Claude without an id skips file read; Codex without an id still reads by cwd / account limits.
    notePaneAgent('p-claude', 'claude', null)
    refreshPaneUsage('p-claude')
    expect(mock.invoke).not.toHaveBeenCalled()

    notePaneAgent('p', 'codex', ID)
    mock.invoke.mockResolvedValue({ provider: 'codex', sessionId: ID, usage: null, subagents: 0, subagentUsage: null, contextTokens: 96000, contextWindow: 475000, limits: { primary: { usedPercent: 81, windowMinutes: 300, resetsAt: NOW + 60 }, secondary: null, observedAt: '2026-11-20T09:00:00Z' } })
    refreshPaneUsage('p', '/repo')
    expect(mock.invoke).toHaveBeenCalledWith('session_usage', { provider: 'codex', sessionId: ID, cwd: '/repo' })
    await vi.waitFor(() => expect(getPaneUsage('p')?.contextTokens).toBe(96000))
    expect(getPaneUsage('p')?.limitsAt).toBe(Date.parse('2026-11-20T09:00:00Z'))
    refreshPaneUsage('p', '/repo')
    expect(mock.invoke).toHaveBeenCalledTimes(1)
    refreshPaneUsage('p', '/repo', true)
    expect(mock.invoke).toHaveBeenCalledTimes(2)
  })

  it('shares account-wide limits across splits of the same provider while keeping context per-pane', () => {
    applyStatuslineUsage('split-a', parseUsageReport(`usage;claude;{"session_id":"${ID}","used_percentage":25,"five_hour":{"used_percentage":64,"resets_at":${NOW + 300}},"seven_day":{"used_percentage":40,"resets_at":${NOW + 86400}}}`)!)
    notePaneAgent('split-b', 'claude', '0123abcd-0123-4abc-8def-0123456789ab')
    expect(getPaneUsage('split-b')?.fiveHour?.usedPercent).toBe(64)
    expect(getPaneUsage('split-b')?.weekly?.usedPercent).toBe(40)
    expect(getPaneUsage('split-b')?.contextPercent).toBeNull()
    // Different provider split does not inherit Claude's limits.
    notePaneAgent('split-c', 'codex', null)
    expect(getPaneUsage('split-c')?.fiveHour).toBeNull()
  })
})

describe('chip text', () => {
  it('shows context use, its size and subagents', () => {
    expect(usageChipText(usage({ contextPercent: 42, contextTokens: 180_000, subagents: 2 }))).toBe('Claude · ctx 42% · 180k (+2 subagents)')
    expect(usageChipText(usage({ contextPercent: 7 }))).toBe('Claude · ctx 7%')
    expect(usageChipText(usage({ provider: 'codex', contextTokens: 96_000, contextWindow: 475_000 }))).toBe('Codex · ctx 20% · 96k')
    expect(usageChipText(usage({ provider: 'gemini', contextTokens: 2410, subagents: 1 }))).toBe('Gemini · 2.4k (+1 subagent)')
    expect(usageChipText(usage({ tokens: { input: 1200, output: 3400, cacheRead: 9_000_000, cacheCreate: 300 } }))).toBe('Claude · 1.5k in · 3.4k out')
  })

  it('is hidden when nothing is known, and never shows 0 for unknown', () => {
    expect(usageChipText(null)).toBeNull()
    expect(usageChipText(usage({}))).toBeNull()
    expect(usageChipText(usage({ subagents: 3 }))).toBeNull()
    const tip = usageTooltip(usage({ contextPercent: 42 }), NOW)
    expect(tip).toContain('Context: (42%)')
    expect(tip).not.toMatch(/\b0 /)
  })

  it('lists tokens and limits in the tooltip', () => {
    const tip = usageTooltip(usage({
      contextTokens: 84_000, contextWindow: 200_000, tokens: { input: 10, output: 2000, cacheRead: 1_500_000, cacheCreate: 800 },
      subagents: 1, subagentTokens: { input: 5, output: 70, cacheRead: 0, cacheCreate: 0 },
      fiveHour: { usedPercent: 81, windowMinutes: 300, resetsAt: NOW + 3600 }, limitsAt: NOW * 1000,
    }), NOW)
    expect(tip).toContain('Context: 84k tokens of 200k (42%)')
    expect(tip).toContain('This session: 810 in · 1.5M cached · 2.0k out')
    expect(tip).toContain('1 subagent: 5 in · 0 cached · 70 out')
    expect(tip).toMatch(/Limits: 5h 81% · resets \d\d:\d\d/)
  })
})

describe('status bar limits', () => {
  it('shows both windows and the sooner reset', () => {
    const text = limitsText(usage({ fiveHour: { usedPercent: 81.4, windowMinutes: 300, resetsAt: NOW + 3600 }, weekly: { usedPercent: 69, windowMinutes: 10080, resetsAt: NOW + 86400 }, limitsAt: NOW * 1000 }), NOW)
    const at = new Date((NOW + 3600) * 1000)
    expect(text).toEqual({ text: `5h 81% · wk 69% · resets ${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`, stale: false })
  })

  it('marks a passed reset and an old reading as stale, and shows nothing when unknown', () => {
    expect(limitsText(usage({ fiveHour: { usedPercent: 90, windowMinutes: 300, resetsAt: NOW - 10 }, weekly: { usedPercent: 50, windowMinutes: 10080, resetsAt: NOW + 999 } }), NOW)?.text).toMatch(/^5h reset since last reading · wk 50% · resets/)
    expect(limitsText(usage({ fiveHour: { usedPercent: 90, windowMinutes: 300, resetsAt: NOW - 10 } }), NOW)).toEqual({ text: '5h reset since last reading', stale: true })
    expect(limitsText(usage({ weekly: { usedPercent: 50, windowMinutes: 10080, resetsAt: NOW + 999 }, limitsAt: (NOW - 3600) * 1000 }), NOW)?.stale).toBe(true)
    expect(limitsText(usage({}), NOW)).toBeNull()
    expect(limitsText(null, NOW)).toBeNull()
  })
})

describe('stale limit readings (Code-r5t.2)', () => {
  const five = (used: number, resetsAt = NOW + 3 * 3600) => ({ usedPercent: used, windowMinutes: 300, resetsAt })
  const hhmm = (ms: number) => { const d = new Date(ms); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` }

  it('dims a 20-minute-old reading and shows when it was read', () => {
    const t0 = NOW * 1000
    const r = limitsText(usage({ fiveHour: five(77), limitsAt: t0 }), NOW + 20 * 60)!
    expect(r.stale).toBe(true)
    expect(r.text).toContain('5h 77%')
    expect(r.text).toContain(`as of ${hhmm(t0)}`)
    expect(limitsText(usage({ fiveHour: five(77), limitsAt: t0 }), NOW + 60)).toMatchObject({ stale: false })
    expect(limitsText(usage({ fiveHour: five(77), limitsAt: t0 }), NOW + 60)!.text).not.toContain('as of')
  })

  it('a newer reading from another pane wins, an older file reading does not replace it', () => {
    vi.useFakeTimers(); vi.setSystemTime(NOW * 1000)
    try {
      const report = (used: number) => ({ provider: 'claude' as const, sessionId: null, contextPercent: 41, contextWindow: null, fiveHour: five(used), weekly: null })
      notePaneAgent('a', 'claude'); notePaneAgent('b', 'claude')
      applyStatuslineUsage('a', report(77))
      vi.setSystemTime((NOW + 1200) * 1000)
      applyStatuslineUsage('b', report(92))
      expect(getPaneUsage('a')?.fiveHour?.usedPercent).toBe(92)
      expect(getPaneUsage('a')?.limitsAt).toBe((NOW + 1200) * 1000)
      // A file reading observed earlier than the pane's own must be ignored.
      applyFileUsage('a', { provider: 'claude', sessionId: null, usage: null, subagents: 0, subagentUsage: null, contextTokens: null, contextWindow: null,
        limits: { primary: five(50), secondary: null, observedAt: new Date(NOW * 1000).toISOString() } })
      expect(getPaneUsage('a')?.fiveHour?.usedPercent).toBe(92)
    } finally { vi.useRealTimers() }
  })

  it('a window past its reset is not shown as a percentage', () => {
    const r = limitsText(usage({ fiveHour: five(77, NOW + 600), limitsAt: NOW * 1000 }), NOW + 1200)!
    expect(r.text).toContain('5h reset since last reading')
    expect(r.text).not.toContain('77%')
    expect(r.stale).toBe(true)
  })

  it('the same treatment applies to Codex and Gemini', () => {
    for (const provider of ['codex', 'gemini'] as const) {
      const r = statusbarUsage(usage({ provider, fiveHour: five(40), limitsAt: NOW * 1000 }), NOW + 1200)!
      expect(r.stale).toBe(true)
      expect(r.text).toContain('as of')
    }
  })
})

describe('Antigravity (agy) status line reports', () => {
  // The shape agy pipes to its status line command, trimmed; the email field is what must never be kept.
  const AGY = {
    session_id: 'eb7a61fa-6f92-4890-a942-c9145407252c', email: 'someone@example.test', cwd: '~/work/sample',
    context_window: { total_input_tokens: 182000, context_window_size: 1048576, used_percentage: 17.4 },
    quota: {
      '3p-5h': { remaining_fraction: 1, reset_time: '1970-01-01T00:00:00Z', reset_in_seconds: 0 },
      'gemini-5h': { remaining_fraction: 1, reset_time: '2026-11-30T13:28:23Z', reset_in_seconds: 17999 },
      'gemini-weekly': { remaining_fraction: 0.67196494, reset_time: '2026-12-03T17:28:30Z', reset_in_seconds: 291606 },
    },
  }

  it('maps the gemini buckets to the 5-hour and weekly windows and keeps no account data', () => {
    const report = parseUsageReport(`usage;gemini;${JSON.stringify(AGY)}`)!
    expect(report).toEqual({
      provider: 'gemini', sessionId: AGY.session_id, contextPercent: 17.4, contextWindow: 1048576,
      fiveHour: { usedPercent: 0, windowMinutes: 300, resetsAt: Math.round(Date.parse('2026-11-30T13:28:23Z') / 1000) },
      weekly: { usedPercent: expect.closeTo(32.803506, 5), windowMinutes: 10080, resetsAt: Math.round(Date.parse('2026-12-03T17:28:30Z') / 1000) },
    })
    expect(JSON.stringify(report)).not.toContain('example.test')
    expect(JSON.stringify(report)).not.toContain('~/work')
  })

  it('ignores a bucket reset at the epoch, reads the wrapper\'s flat shape, and stays defensive', () => {
    const flat = parseUsageReport(`usage;gemini;{"session_id":"${ID}","used_percentage":5,"gemini-5h":{"remaining_fraction":0.25,"reset_time":"2026-11-30T13:28:23Z"},"gemini-weekly":{"remaining_fraction":1,"reset_time":"1970-01-01T00:00:00Z"}}`)!
    expect(flat.fiveHour?.usedPercent).toBe(75)
    expect(flat.weekly).toBeNull()
    expect(flat.contextPercent).toBe(5)
    // Before the first turn there is no id and no usage: unknown stays unknown.
    expect(parseUsageReport('usage;gemini;{"session_id":"","context_window":{"used_percentage":null},"quota":{}}')).toEqual({ provider: 'gemini', sessionId: null, contextPercent: null, contextWindow: null, fiveHour: null, weekly: null })
    expect(parseUsageReport('usage;gemini;{"quota":{"gemini-5h":{"remaining_fraction":"x","reset_time":"later"},"gemini-weekly":5}}')?.fiveHour).toBeNull()
    expect(parseUsageReport('usage;gemini;{"quota":{"gemini-5h":{"remaining_fraction":7,"reset_time":"2026-11-30T13:28:23Z"}}}')?.fiveHour?.usedPercent).toBe(0)
  })

  it('applies to a gemini pane without touching Claude panes', () => {
    applyStatuslineUsage('claudePane', { provider: 'claude', sessionId: ID, contextPercent: 42, contextWindow: 200000, fiveHour: null, weekly: null })
    applyStatuslineUsage('agyPane', parseUsageReport(`usage;gemini;${JSON.stringify(AGY)}`)!)
    expect(getPaneUsage('agyPane')).toMatchObject({ provider: 'gemini', sessionId: AGY.session_id, contextPercent: 17.4, reported: true })
    expect(getPaneUsage('claudePane')).toMatchObject({ provider: 'claude', contextPercent: 42 })
  })
})

describe('status bar text per provider', () => {
  const five = { usedPercent: 81.4, windowMinutes: 300, resetsAt: NOW + 3600 }
  const week = { usedPercent: 69, windowMinutes: 10080, resetsAt: NOW + 86400 }
  const clockAt = (seconds: number) => { const at = new Date(seconds * 1000); return `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}` }

  it('shows context, both limits and the reset for each provider', () => {
    for (const provider of ['claude', 'codex', 'gemini'] as const) {
      expect(statusbarUsage(usage({ provider, contextPercent: 42, fiveHour: five, weekly: week, limitsAt: NOW * 1000 }), NOW))
        .toEqual({ text: `ctx 42% · 5h 81% · wk 69% · resets ${clockAt(NOW + 3600)}`, stale: false, hasLimits: true })
    }
  })

  it('shows what is known when limits are not: context from the status line or the session file', () => {
    expect(statusbarUsage(usage({ contextPercent: 42 }), NOW)).toEqual({ text: 'ctx 42%', stale: false, hasLimits: false })
    // Context size from tokens and the window, as the pane chip computes it.
    expect(statusbarUsage(usage({ provider: 'codex', contextTokens: 96_000, contextWindow: 480_000 }), NOW)?.text).toBe('ctx 20%')
    // No window known: the token count itself.
    expect(statusbarUsage(usage({ contextTokens: 84_000 }), NOW)?.text).toBe('84k ctx')
    expect(statusbarUsage(usage({ tokens: { input: 1200, output: 3400, cacheRead: 9, cacheCreate: 300 } }), NOW)?.text).toBe('1.5k in · 3.4k out')
    // Limits alone, and nothing at all.
    expect(statusbarUsage(usage({ provider: 'gemini', fiveHour: five }), NOW)?.text).toMatch(/^5h 81% · resets \d\d:\d\d$/)
    expect(statusbarUsage(usage({}), NOW)).toBeNull()
    expect(statusbarUsage(null, NOW)).toBeNull()
  })

  it('marks old readings stale and never shows 0 for unknown', () => {
    expect(statusbarUsage(usage({ contextPercent: 3, fiveHour: five, limitsAt: (NOW - 3600) * 1000 }), NOW)?.stale).toBe(true)
    expect(statusbarUsage(usage({ subagents: 2 }), NOW)).toBeNull()
  })
})

describe('offering the Beads status line', () => {
  const both = { claude: false, gemini: false }
  it('is offered only to a Claude or Antigravity pane that has run a while without a report', () => {
    const since = 1_000_000
    expect(needsStatuslineInstall(usage({ startedAt: since }), both, since + 5_000)).toBe(false)
    expect(needsStatuslineInstall(usage({ startedAt: since }), both, since + 30_000)).toBe(true)
    expect(needsStatuslineInstall(usage({ provider: 'gemini', startedAt: since }), both, since + 30_000)).toBe(true)
    // Reported, installed for that provider, or Codex (which needs nothing): no offer.
    expect(needsStatuslineInstall(usage({ startedAt: since, reported: true }), both, since + 30_000)).toBe(false)
    expect(needsStatuslineInstall(usage({ startedAt: since }), { claude: true, gemini: false }, since + 30_000)).toBe(false)
    expect(needsStatuslineInstall(usage({ provider: 'gemini', startedAt: since }), { claude: true, gemini: false }, since + 30_000)).toBe(true)
    expect(needsStatuslineInstall(usage({ provider: 'codex', startedAt: since }), both, since + 30_000)).toBe(false)
    expect(needsStatuslineInstall(null, both, since)).toBe(false)
  })
})

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./claudeStatus', () => ({ getClaudeStatus: () => 'idle', subscribeClaudeStatus: () => () => {} }))
vi.mock('../lib/systemNotifications', () => ({ sendSystemNotification: vi.fn() }))
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => ({ setBadgeCount: vi.fn(async () => {}) }) }))
const ipc = vi.hoisted(() => ({ invoke: vi.fn() }))
vi.mock('@tauri-apps/api/core', () => ({ invoke: ipc.invoke }))

import { resetNotificationPreferences, setNotificationPreferences, getNotificationPreferences } from './notificationPreferences'
import { __resetPaneNotificationsForTest, getPaneNotifications, notifyPane, setWorkspaceNameLookup } from './paneNotifications'
import { __resetPhoneRemindersForTest, installPhoneReminders, setPhoneReminders } from './phoneReminders'
import { __setAwayForTest } from './presence'
import { setSkin } from './skin'
import { activeTabRoot, focusPane, leavesOf, setActiveProject, setPaneAgentCli, splitActive } from './termPanes'

const created = () => ipc.invoke.mock.calls.filter(([cmd]) => cmd === 'reminders_create').map(([, args]) => args.title)
const completed = () => ipc.invoke.mock.calls.filter(([cmd]) => cmd === 'reminders_complete').flatMap(([, args]) => args.ids)

let run = 0
/** Two Codex panes side by side; the second is the one on screen. */
function twoCodexPanes(): [string, string] {
  const id = `phone-ws-${++run}`
  setActiveProject(id, `/repo/${id}`)
  splitActive('v')
  const [first, second] = leavesOf(activeTabRoot()).map(leaf => leaf.paneId)
  setPaneAgentCli(first, 'codex')
  setPaneAgentCli(second, 'codex')
  return [first, second]
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel')
  vi.spyOn(document, 'hasFocus').mockReturnValue(true)
  localStorage.clear()
  let next = 0
  ipc.invoke.mockReset().mockImplementation(async (cmd: string) => cmd === 'reminders_create' ? `x-apple-reminder://${++next}` : null)
  __setAwayForTest(false)
  resetNotificationPreferences()
  __resetPaneNotificationsForTest()
  __resetPhoneRemindersForTest()
  setWorkspaceNameLookup(() => 'sample-project')
  setSkin('terminal')
  ipc.invoke.mockClear()
  installPhoneReminders()
})
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

describe('Apple Reminders alerts', () => {
  it('does nothing while off, even when away', async () => {
    const [first] = twoCodexPanes()
    __setAwayForTest(true)
    notifyPane(first, 'osc', 'Approval requested')
    await vi.advanceTimersByTimeAsync(600_000)
    expect(ipc.invoke).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('alerts once for a pane that waits while away, and completes it when the pane is opened', async () => {
    const [first] = twoCodexPanes()
    setNotificationPreferences({ phoneReminders: true })
    notifyPane(first, 'osc', 'Approval requested: rm -rf build')
    await vi.advanceTimersByTimeAsync(600_000)
    expect(created()).toEqual([])
    __setAwayForTest(true)
    await vi.advanceTimersByTimeAsync(1)
    expect(created()).toEqual(['sample-project: Codex needs you'])
    notifyPane(first, 'osc', 'Approval requested again')
    await vi.advanceTimersByTimeAsync(600_000)
    expect(created()).toHaveLength(1)
    __setAwayForTest(false)
    expect(completed()).toEqual([])
    focusPane(first)
    expect(completed()).toEqual(['x-apple-reminder://1'])
  })

  it('catches a pane that asked while it was on screen and nobody was there', async () => {
    const [, second] = twoCodexPanes()
    setNotificationPreferences({ phoneReminders: true })
    notifyPane(second, 'osc', 'Approval requested')
    expect(getPaneNotifications().size).toBe(0)
    __setAwayForTest(true)
    await vi.advanceTimersByTimeAsync(80_000)
    expect(created()).toEqual(['sample-project: Codex needs you'])
    // Back at the Mac with that pane on screen: seen to.
    __setAwayForTest(false)
    expect(completed()).toEqual(['x-apple-reminder://1'])
  })

  it('forgets an on-screen question once a key is pressed', async () => {
    const [, second] = twoCodexPanes()
    setNotificationPreferences({ phoneReminders: true })
    notifyPane(second, 'osc', 'Approval requested')
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'y' }))
    __setAwayForTest(true)
    await vi.advanceTimersByTimeAsync(600_000)
    expect(created()).toEqual([])
  })

  it('leaves Claude to Remote Control while that is on', async () => {
    const [first] = twoCodexPanes()
    setPaneAgentCli(first, 'claude')
    setNotificationPreferences({ phoneReminders: true, phoneClaude: true })
    __setAwayForTest(true)
    notifyPane(first, 'osc', 'Claude needs your permission')
    await vi.advanceTimersByTimeAsync(600_000)
    expect(created()).toEqual([])
    setNotificationPreferences({ phoneClaude: false })
    await vi.advanceTimersByTimeAsync(1)
    expect(created()).toEqual(['sample-project: Claude needs you'])
  })

  it('does not ask a broken Reminders again for the same wait, and tidies up when switched off', async () => {
    const [first, second] = twoCodexPanes()
    setNotificationPreferences({ phoneReminders: true })
    __setAwayForTest(true)
    ipc.invoke.mockRejectedValueOnce({ denied: true, message: 'no' })
    notifyPane(first, 'bell')
    await vi.advanceTimersByTimeAsync(600_000)
    expect(created()).toHaveLength(1)
    notifyPane(second, 'bell')
    await vi.advanceTimersByTimeAsync(80_000)
    expect(created()).toHaveLength(2)
    setNotificationPreferences({ phoneReminders: false })
    expect(completed()).toEqual(['x-apple-reminder://1'])
  })

  it('stays off when macOS refuses', async () => {
    ipc.invoke.mockRejectedValueOnce({ denied: true, message: 'no' })
    await setPhoneReminders(true)
    expect(getNotificationPreferences().phoneReminders).toBe(false)
    await setPhoneReminders(true)
    expect(getNotificationPreferences().phoneReminders).toBe(true)
  })
})

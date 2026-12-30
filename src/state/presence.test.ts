import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const ipc = vi.hoisted(() => ({ invoke: vi.fn(), handler: null as null | ((event: { payload: { away: boolean } }) => void), stop: vi.fn() }))
vi.mock('@tauri-apps/api/core', () => ({ invoke: ipc.invoke }))
vi.mock('../lib/listenerRegistry', () => ({ safeListen: vi.fn(async (_channel: string, handler: typeof ipc.handler) => { ipc.handler = handler; return ipc.stop }) }))

import { resetNotificationPreferences, setNotificationPreferences } from './notificationPreferences'
import { __resetPresenceForTest, installPresence, isAway, subscribePresence } from './presence'

const flush = () => new Promise(resolve => setTimeout(resolve, 0))

beforeEach(() => {
  vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel')
  resetNotificationPreferences()
  __resetPresenceForTest()
  ipc.invoke.mockReset().mockResolvedValue({ supported: true, away: false })
  ipc.stop.mockClear()
  ipc.handler = null
})
afterEach(() => { resetNotificationPreferences(); vi.restoreAllMocks() })

describe('away state', () => {
  it('asks the backend for nothing while both switches are off', async () => {
    installPresence()
    setNotificationPreferences({ phoneIdleMinutes: 9, dockBadge: false })
    await flush()
    expect(ipc.invoke).not.toHaveBeenCalled()
    expect(ipc.handler).toBeNull()
  })

  it('watches while either switch is on, and keeps the marker file for Claude only', async () => {
    installPresence()
    setNotificationPreferences({ phoneReminders: true })
    expect(ipc.invoke).toHaveBeenLastCalledWith('presence_configure', { watching: true, marker: false, keepPage: true, idleMinutes: 5 })
    setNotificationPreferences({ phoneClaude: true, phoneReminders: false, phoneIdleMinutes: 10 })
    expect(ipc.invoke).toHaveBeenLastCalledWith('presence_configure', { watching: true, marker: true, keepPage: false, idleMinutes: 10 })
    // An unrelated setting is not a reason to call again.
    setNotificationPreferences({ dockBadge: false })
    expect(ipc.invoke).toHaveBeenCalledTimes(2)
  })

  it('follows the backend, and is never away once the switches are off', async () => {
    const seen: boolean[] = []
    subscribePresence(() => seen.push(isAway()))
    installPresence()
    setNotificationPreferences({ phoneClaude: true })
    await flush()
    ipc.handler!({ payload: { away: true } })
    expect(isAway()).toBe(true)
    setNotificationPreferences({ phoneClaude: false })
    expect(isAway()).toBe(false)
    expect(ipc.invoke).toHaveBeenLastCalledWith('presence_configure', expect.objectContaining({ watching: false }))
    ipc.handler!({ payload: { away: true } })
    await flush()
    expect(isAway()).toBe(false)
    expect(ipc.stop).toHaveBeenCalled()
    expect(seen).toEqual([true, false])
  })

  it('does nothing outside macOS', () => {
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue('Win32')
    installPresence()
    setNotificationPreferences({ phoneClaude: true })
    expect(ipc.invoke).not.toHaveBeenCalled()
  })
})

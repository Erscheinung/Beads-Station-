import { test, expect, seedConfirmed, emit, emitUntil } from './helpers'
import type { Page } from '@playwright/test'

// 0.2.9: the Phone settings, the Away chip, and what reaches the backend.
// Chromium with mock IPC: no real lock screen, Claude Code, Reminders or iPhone.

const PHONE_COMMANDS = ['presence_configure', 'remote_control_probe', 'reminders_prepare', 'reminders_create', 'reminders_complete']
const calls = (page: Page, cmd: string) => page.evaluate(name => (window as any).__bsInvokeLog.filter((e: any) => e.cmd === name).map((e: any) => e.args), cmd)

async function open(page: Page, platform = 'MacIntel', preferences: Record<string, unknown> = {}) {
  await page.addInitScript(([name, saved]) => {
    Object.defineProperty(navigator, 'platform', { get: () => name })
    if (localStorage.getItem('beads-station.notification-preferences') === null) localStorage.setItem('beads-station.notification-preferences', JSON.stringify(saved))
  }, [platform, preferences] as const)
  await seedConfirmed(page)
  await page.goto('/')
  await expect(page.locator('[data-terminal-phase="running"]')).toHaveCount(1)
}
async function openNotifications(page: Page) {
  await page.getByTitle('Open settings', { exact: true }).click()
  await page.getByRole('button', { name: 'Notifications', exact: true }).click()
}
const claude = (page: Page) => page.getByLabel('Claude on my phone', { exact: true })
const reminders = (page: Page) => page.getByLabel('Apple Reminders alerts', { exact: true })

test('with both switches off nothing is asked, and no chip shows', async ({ page }) => {
  await open(page)
  await openNotifications(page)
  await expect(claude(page)).not.toBeChecked()
  await expect(reminders(page)).not.toBeChecked()
  await emit(page, 'presence:changed', { supported: true, away: true })
  for (const cmd of PHONE_COMMANDS) expect(await calls(page, cmd)).toEqual([])
  await expect(page.getByTestId('topbar-away')).toHaveCount(0)
  expect((await calls(page, 'pty_spawn'))[0].phonePresence).toBe(false)
})

test('Claude on my phone checks Claude Code, shows the steps and starts Claude with the flag', async ({ page }) => {
  await open(page)
  await openNotifications(page)
  await claude(page).check()
  await expect(page.getByTestId('remote-control-status')).toHaveAttribute('data-status', 'ready')
  await expect(page.getByText('Push when actions required')).toBeVisible()
  expect(await calls(page, 'presence_configure')).toEqual([{ watching: true, marker: true, keepPage: false, idleMinutes: 5 }])
  expect(await calls(page, 'reminders_prepare')).toEqual([])
  await page.getByRole('button', { name: 'Close settings' }).click()
  // The launcher in this harness opens the chat panel, so ask the module for the line it would type.
  const line = await page.evaluate(async () => (await import('/src/components/TopBar.tsx' as string)).launcherCommand('claude'))
  expect(line).toMatch(/^claude --remote-control --settings /)
  await page.getByRole('button', { name: 'Split right', exact: true }).click()
  await expect.poll(async () => (await calls(page, 'pty_spawn')).length).toBe(2)
  expect((await calls(page, 'pty_spawn'))[1].phonePresence).toBe(true)
})

test('an old Claude Code is explained and started normally', async ({ page }) => {
  await page.addInitScript(() => { (window as any).__bsMockOverride = { remote_control_probe: { verdict: 'too-old', version: '2.0.9', expansion: null } } })
  await open(page)
  await openNotifications(page)
  await claude(page).check()
  await expect(page.getByTestId('remote-control-status')).toContainText('too old')
  expect(await page.evaluate(async () => (await import('/src/components/TopBar.tsx' as string)).launcherCommand('claude'))).not.toContain('remote-control')
})

test('the Away chip opens the Phone settings and goes when the user is back', async ({ page }) => {
  await open(page, 'MacIntel', { phoneClaude: true })
  const chip = page.getByTestId('topbar-away')
  await emitUntil(page, [['presence:changed', { supported: true, away: true }]], () => expect(chip).toHaveText(/Away/, { timeout: 500 }))
  await chip.click()
  await expect(page.getByTestId('phone-settings')).toBeInViewport()
  await page.getByRole('button', { name: 'Close settings' }).click()
  await emit(page, 'presence:changed', { supported: true, away: false })
  await expect(chip).toHaveCount(0)
})

test('Reminders: refused, then allowed, then a test alert, search, changed rows and reset', async ({ page }) => {
  await open(page)
  await openNotifications(page)
  await page.evaluate(() => { (window as any).__bsMockOverride = { reminders_prepare: () => { throw { denied: true, message: 'no' } } } })
  await reminders(page).click()
  await expect(page.getByText('macOS did not allow Beads Station to use Reminders.')).toBeVisible()
  await expect(reminders(page)).not.toBeChecked()
  await page.evaluate(() => { (window as any).__bsMockOverride = {} })
  await reminders(page).click()
  await expect(reminders(page)).toBeChecked()
  await page.getByRole('button', { name: 'Send a test alert' }).click()
  await expect(page.getByText(/iCloud can take a minute/)).toBeVisible()
  expect((await calls(page, 'reminders_create'))[0].title).toBe('Beads Station: test alert')

  await page.getByLabel('Wait before a reminder', { exact: true }).selectOption('300')
  await page.getByTestId('settings-changed-only').click()
  await expect(page.locator('.bs-settings__row:visible')).toHaveCount(2)
  await page.getByTestId('settings-changed-only').click()

  await page.getByLabel('Search settings', { exact: true }).fill('icloud')
  await expect(reminders(page)).toBeVisible()
  await expect(claude(page)).toHaveCount(0)
  await page.getByLabel('Search settings', { exact: true }).fill('')
  await page.getByRole('button', { name: /^Reset/ }).first().click()
  await expect(reminders(page)).not.toBeChecked()
  expect((await calls(page, 'presence_configure')).at(-1)).toMatchObject({ watching: false })
})

test('Windows and Linux: no Reminders and no away detection', async ({ page }) => {
  await open(page, 'Win32')
  await openNotifications(page)
  await claude(page).check()
  await expect(reminders(page)).toHaveCount(0)
  await expect(page.getByLabel('Minutes before I count as away')).toHaveCount(0)
  expect(await calls(page, 'presence_configure')).toEqual([])
})

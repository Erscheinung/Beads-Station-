import { test, expect, seedConfirmed } from './helpers'

// Code-d2o.4 — right-click a launcher for its configuration; the explorer is
// read-only and shows masked text. Whole-window zoom steps the interface scale.

test.beforeEach(async ({ page }) => {
  await seedConfirmed(page)
  await page.goto('/')
  await expect(page.locator('[data-terminal-phase="running"]')).toHaveCount(1)
})

test('right-clicking a launcher opens its configuration, read-only, and starts nothing', async ({ page }) => {
  const spawned = () => page.evaluate(() => (window as any).__bsInvokeLog.filter((entry: any) => entry.cmd === 'pty_spawn' || entry.cmd === 'pty_write').length)
  const before = await spawned()
  await page.getByRole('button', { name: 'Start Claude chat', exact: true }).click({ button: 'right' })
  const menu = page.getByTestId('launcher-menu')
  await expect(menu).toBeVisible()
  await menu.getByRole('menuitem', { name: 'Claude configuration…' }).click()
  const dialog = page.getByTestId('agent-config')
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'settings.json' })).toHaveAttribute('aria-current', 'true')
  await expect(dialog.getByText('This workspace')).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'deploy' })).toBeVisible()
  await expect(dialog.getByTestId('agent-config-text')).toContainText('"model": "opus"')
  await expect(dialog.getByText('1 secret value hidden')).toBeVisible()
  await dialog.getByRole('button', { name: 'deploy' }).click()
  await expect.poll(() => page.evaluate(() => (window as any).__bsInvokeLog.filter((entry: any) => entry.cmd === 'agent_config_read').slice(-1)[0]?.args?.rel)).toBe('.claude/skills/deploy/SKILL.md')
  await dialog.getByRole('tab', { name: 'Codex' }).click()
  await expect(dialog.getByText('No configuration found')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  expect(await spawned()).toBe(before)
})

test('Command+Shift+= zooms the whole window and Command+Shift+0 resets it', async ({ page }) => {
  const scale = () => page.evaluate(() => JSON.parse(localStorage.getItem('beads-station.ui-customization.v1') || '{}').interfaceScale ?? 100)
  await page.locator('body').click()
  await page.keyboard.press('Meta+Shift+Equal')
  await expect.poll(scale).toBe(105)
  await page.keyboard.press('Meta+Shift+0')
  await expect.poll(scale).toBe(100)
})

test('Command+Shift+Y opens Search all sessions from the Terminal', async ({ page }) => {
  await page.locator('body').click()
  await page.keyboard.press('Meta+Shift+KeyY')
  await expect(page.getByTestId('session-search')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('session-search')).toHaveCount(0)
})

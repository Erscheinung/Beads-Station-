import { test, expect, seedConfirmed } from './helpers'

// Code-d2o.4, Code-h5p.11 — right-click a launcher for its configuration: common
// settings as controls, files with masked secrets, and editing where it is safe. Whole-window zoom steps the interface scale.

test.beforeEach(async ({ page }) => {
  await seedConfirmed(page)
  await page.goto('/')
  await expect(page.locator('[data-terminal-phase="running"]')).toHaveCount(1)
})

test('right-clicking a launcher opens its configuration and starts nothing', async ({ page }) => {
  const spawned = () => page.evaluate(() => (window as any).__bsInvokeLog.filter((entry: any) => entry.cmd === 'pty_spawn' || entry.cmd === 'pty_write').length)
  const before = await spawned()
  await page.getByRole('button', { name: 'Start Claude chat', exact: true }).click({ button: 'right' })
  const menu = page.getByTestId('launcher-menu')
  await expect(menu).toBeVisible()
  await menu.getByRole('menuitem', { name: 'Claude configuration…' }).click()
  const dialog = page.getByTestId('agent-config')
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Quick settings' })).toHaveAttribute('aria-current', 'true')
  await dialog.getByRole('button', { name: 'settings.json' }).click()
  await expect(dialog.getByText('This workspace')).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'deploy' })).toBeVisible()
  await expect(dialog.getByTestId('agent-config-text')).toContainText('"model": "opus"')
  await expect(dialog.getByText('1 secret value hidden')).toBeVisible()
  // A file with a hidden value cannot be saved from here.
  await expect(dialog.getByRole('button', { name: 'Edit', exact: true })).toHaveCount(0)
  await dialog.getByRole('button', { name: 'deploy' }).click()
  await expect.poll(() => page.evaluate(() => (window as any).__bsInvokeLog.filter((entry: any) => entry.cmd === 'agent_config_read').slice(-1)[0]?.args?.rel)).toBe('.claude/skills/deploy/SKILL.md')
  await dialog.getByRole('tab', { name: 'Codex' }).click()
  await expect(dialog.getByText('No configuration found')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  expect(await spawned()).toBe(before)
})

test('a quick setting writes one key, and an instruction file can be edited without losing work', async ({ page }) => {
  const last = (cmd: string) => page.evaluate(name => (window as any).__bsInvokeLog.filter((entry: any) => entry.cmd === name).slice(-1)[0]?.args, cmd)
  await page.getByRole('button', { name: 'Start Claude chat', exact: true }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Claude configuration…' }).click()
  const dialog = page.getByTestId('agent-config')
  await expect(dialog.getByLabel('Model')).toHaveValue('opus')
  await dialog.getByRole('button', { name: 'This workspace' }).click()
  await dialog.getByLabel('Before it acts').selectOption('plan')
  await expect(dialog.getByRole('status')).toContainText('Before it acts saved')
  expect(await last('agent_config_set')).toMatchObject({ provider: 'claude', root: 'project', key: 'permissions.defaultMode', value: 'plan' })

  await dialog.getByRole('button', { name: 'CLAUDE.md' }).click()
  await dialog.getByRole('button', { name: 'Edit', exact: true }).click()
  const editor = dialog.getByLabel(/^Edit /)
  await editor.fill('# House rules\n\nAsk first.\n')
  // Escape does not throw typed text away.
  await page.keyboard.press('Escape')
  await expect(editor).toBeVisible()
  await page.keyboard.press('Meta+s')
  await expect(dialog.getByRole('status')).toContainText('Saved')
  expect(await last('agent_config_save')).toMatchObject({ root: 'project', rel: 'CLAUDE.md', revision: 'r1', text: '# House rules\n\nAsk first.\n' })

  // A mode that is already set stays visible even though it is not offered.
  await dialog.getByRole('tab', { name: 'Codex' }).click()
  await dialog.getByRole('button', { name: 'Quick settings' }).click()
  await expect(dialog.getByLabel('It can change')).toHaveValue('danger-full-access')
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

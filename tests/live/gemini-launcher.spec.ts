import { test, expect, seedConfirmed } from './helpers'

// Code-d2o.1: the Gemini launcher asks the user's shell whether its command
// exists before typing it. The mock IPC stands in for command_probe; the real
// shell lookup is a Rust test and a hands-on check.

const probe = (page: any, answer: unknown) => page.evaluate((value: unknown) => {
  (window as any).__bsMockOverride = { ...(window as any).__bsMockOverride, command_probe: value }
}, answer)

const calls = (page: any, cmd: string) => page.evaluate((name: string) => (window as any).__bsInvokeLog.filter((e: any) => e.cmd === name), cmd)

test.beforeEach(async ({ page }) => {
  await seedConfirmed(page)
  await page.goto('/')
  await expect(page.locator('[data-terminal-phase="running"]')).toHaveCount(1)
})

test('a missing gemini command shows what exists instead of typing it, and "Use this" starts it', async ({ page }) => {
  await probe(page, { word: 'gemini', found: false, expansion: null, alternatives: [{ command: 'agy', expansion: null }, { command: 'google', expansion: 'agy --dangerously-skip-permissions' }] })
  await page.getByRole('button', { name: 'Start Gemini chat', exact: true }).click()
  const popover = page.getByTestId('launcher-problem')
  await expect(popover).toContainText('gemini')
  await expect(popover).toContainText('google')
  await expect(popover.getByRole('button', { name: 'Set command…' })).toBeVisible()
  // Nothing was typed into a new pane.
  await expect(page.locator('[data-terminal-pane]')).toHaveCount(1)

  // Picking the alias saves it as the Gemini command and starts it.
  await probe(page, { word: 'google', found: true, expansion: 'agy --dangerously-skip-permissions', alternatives: [] })
  await popover.getByRole('listitem').filter({ hasText: 'google' }).getByRole('button', { name: 'Use this' }).click()
  await expect(popover).toHaveCount(0)
  await expect(page.locator('[data-terminal-pane]')).toHaveCount(2)
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('beads-station.session-preferences') ?? '{}').geminiCommand)
  expect(saved).toBe('google')
  // An Antigravity alias gets the app's status line settings.
  // The new shell prints its prompt; only then is the command typed (Enter is left out of the check).
  // A shell waits a moment for its pane's size before it starts.
  await expect.poll(async () => (await calls(page, 'pty_spawn')).length).toBe(2)
  const spawn = (await calls(page, 'pty_spawn'))[1]
  await expect(async () => {
    await page.evaluate(([key]) => (window as any).__bsMockEmit(`pty_data:${key}`, { id: 1, data: '$ ' }), [spawn.args.eventKey])
    const writes = (await calls(page, 'pty_write')).map((entry: any) => String(entry.args.data))
    expect(writes.join('')).toContain('google --settings /tmp/beads-station/agent-hooks/gemini-settings.json')
  }).toPass({ timeout: 10_000 })
})

test('a command the shell knows starts without a popover', async ({ page }) => {
  await probe(page, { word: 'gemini', found: true, expansion: null, alternatives: [] })
  await page.getByRole('button', { name: 'Start Gemini chat', exact: true }).click()
  await expect(page.locator('[data-terminal-pane]')).toHaveCount(2)
  await expect(page.getByTestId('launcher-problem')).toHaveCount(0)
})

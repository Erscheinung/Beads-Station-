import { test, expect, seedConfirmed } from './helpers'

// Escape is the editor's key. A usage card left open by the pointer must not take it.
test('a hover card never swallows a key, and a quick click leaves no card behind', async ({ page }) => {
  await seedConfirmed(page)
  await page.addInitScript(() => localStorage.setItem('beads-station.session-preferences', JSON.stringify({ chatSurface: 'terminal' })))
  await page.goto('/')
  await expect(page.locator('[data-terminal-phase="running"]')).toHaveCount(1)
  const written = () => page.evaluate(() => (window as any).__bsInvokeLog.filter((entry: any) => entry.cmd === 'pty_write').map((entry: any) => entry.args.data).join(''))
  const claude = page.getByRole('button', { name: 'Start Claude chat', exact: true })

  await page.locator('.xterm-helper-textarea').first().focus()
  await claude.hover()
  await expect(page.getByTestId('usage-card')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('usage-card')).toHaveCount(0)
  expect(await written()).toContain('\x1b')

  // Pointer reaches the icon and clicks at once; it stays there afterwards.
  await page.mouse.move(400, 500)
  await claude.click()
  await page.waitForTimeout(500)
  await expect(page.getByTestId('usage-card')).toHaveCount(0)
})

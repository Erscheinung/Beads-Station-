import { test, expect, seedConfirmed } from './helpers'

// The leader must never read what is typed into an editor.
test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await seedConfirmed(page)
  await page.addInitScript(() => localStorage.setItem('beads-station.session-preferences', '{}'))
  await page.goto('/')
  await expect(page.locator('[data-terminal-phase="running"]')).toHaveCount(1)
})
const typed = (page: import('@playwright/test').Page) => page.evaluate(() => (window as any).__bsInvokeLog.filter((e: any) => e.cmd === 'pty_write').map((e: any) => e.args.data).join(''))
const menu = (page: import('@playwright/test').Page) => page.getByRole('dialog', { name: 'Leader key menu' })

test('a click into a terminal closes an open leader menu, and the letters go to the shell', async ({ page }) => {
  await page.keyboard.press('Meta+p')
  await expect(menu(page)).toBeVisible()
  await page.locator('.xterm-screen').first().click()
  await expect(menu(page)).toHaveCount(0)
  await page.keyboard.type('ac')
  expect(await typed(page)).toBe('ac')
  await expect(page.locator('[data-terminal-phase="running"]')).toHaveCount(1)
})

test('a shortcut closes the leader menu and a key mode, and still works', async ({ page }) => {
  await page.keyboard.press('Meta+p')
  await page.keyboard.press('Meta+k')
  await expect(page.locator('.bs-palette [cmdk-input]')).toBeVisible()
  await expect(menu(page)).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Split right', exact: true }).click()
  for (const keys of [['w', 'r'], ['f']]) {
    await page.keyboard.press('Meta+p')
    for (const key of keys) await page.keyboard.press(key)
    await page.keyboard.press('Meta+k')
    await expect(page.locator('.bs-palette [cmdk-input]')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.locator('.bs-palette [cmdk-input]')).toHaveCount(0)
  }
})

test('pane letters and the board work when asked for from the Designer', async ({ page }) => {
  await page.getByRole('button', { name: 'Split right', exact: true }).click()
  await expect(page.locator('[data-terminal-phase="running"]')).toHaveCount(2)
  await page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name: 'Desk', exact: true }).click()
  await expect(page.getByTestId('designer-desk')).toBeVisible()
  await page.keyboard.press('Meta+p')
  await page.keyboard.press('f')
  await expect(page.locator('.bs-keymode__pane')).toHaveCount(2)
  await page.keyboard.press('Escape')
  await page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name: 'Desk', exact: true }).click()
  await page.keyboard.press('Meta+p')
  await page.keyboard.press('g')
  await page.keyboard.press('b')
  await expect(page.locator('.bs-board-root').first()).toBeVisible()
  // And the explorer is shown before it gets the keyboard.
  await page.getByLabel('Beads view', { exact: true }).selectOption('terminal-only')
  await page.keyboard.press('Meta+p')
  await page.keyboard.press('g')
  await page.keyboard.press('e')
  await expect(page.locator('aside').first()).toBeVisible()
})

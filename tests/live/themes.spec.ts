import { test, expect, seedConfirmed } from './helpers'

test.beforeEach(async ({ page }) => {
  await seedConfirmed(page)
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Start Claude chat', exact: true })).toBeVisible()
})

test('a fresh install shows Fahrenheit in the terminal and One Light in the Designer', async ({ page }) => {
  // Wide enough that every view has its own button; narrow-030.spec.ts covers the menu.
  await page.setViewportSize({ width: 1440, height: 800 })
  await expect.poll(() => page.evaluate(() => (window as any).__bsThemePaletteId)).toBe('fahrenheit')
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--bs-bg').trim())).toBe('#000000')
  await page.getByRole('button', { name: 'Designer', exact: true }).click()
  await expect.poll(() => page.evaluate(() => (window as any).__bsThemePaletteId)).toBe('one-light')
})

test('browse all themes loads the catalogue on demand, previews live and keeps the pick after reload', async ({ page }) => {
  const catalogueRequests: string[] = []
  page.on('request', request => { if (/catalogue-.*\.js|catalogue\.json/.test(request.url())) catalogueRequests.push(request.url()) })
  await page.keyboard.press('Meta+,')
  await page.getByRole('button', { name: 'Appearance', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Dark themes' })).toBeVisible()
  expect(catalogueRequests).toHaveLength(0)
  await page.getByRole('button', { name: 'Browse all themes...', exact: true }).click()
  await page.getByLabel('Search all themes').fill('Dracula+ High Contrast')
  await page.getByRole('region', { name: 'All themes' }).getByRole('button', { name: /Dracula\+ High Contrast/ }).click()
  // Clicking a card only previews: the page recolours, the saved choice does not change yet.
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--bs-bg').trim())).toBe('#14141a')
  expect(await page.evaluate(() => (window as any).__bsThemePaletteId)).toBe('fahrenheit')
  await page.getByRole('button', { name: 'Use this theme', exact: true }).click()
  await expect.poll(() => page.evaluate(() => (window as any).__bsThemePaletteId)).toBe('ghostty:Dracula+ High Contrast')
  expect(catalogueRequests.length).toBeGreaterThan(0)
  await page.reload()
  await expect.poll(() => page.evaluate(() => (window as any).__bsThemePaletteId)).toBe('ghostty:Dracula+ High Contrast')
})

test('a pane can have its own theme that the app theme does not override', async ({ page }) => {
  await page.getByRole('button', { name: 'More', exact: true }).click()
  await page.getByRole('menuitem', { name: /pane.*theme/i }).click()
  await page.getByRole('dialog', { name: 'Pane theme' }).getByRole('button', { name: /catppuccin latte/i }).click()
  const pane = page.locator('[data-pane-theme="catppuccin-latte"]')
  await expect(pane).toHaveCount(1)
  await expect(pane).toHaveCSS('background-color', 'rgb(239, 241, 245)')
  await page.keyboard.press('Meta+,')
  await page.getByRole('button', { name: 'Appearance', exact: true }).click()
  await page.getByRole('button', { name: 'nord', exact: false }).first().click()
  await page.getByRole('button', { name: 'Close settings' }).click()
  await expect(page.locator('[data-pane-theme="catppuccin-latte"]')).toHaveCSS('background-color', 'rgb(239, 241, 245)')
  await page.getByRole('button', { name: 'More', exact: true }).click()
  await page.getByRole('menuitem', { name: /pane.*theme/i }).click()
  await page.getByRole('button', { name: 'Follow app theme', exact: true }).click()
  await expect(page.locator('[data-pane-theme]')).toHaveCount(0)
})

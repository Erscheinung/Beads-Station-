import { test, expect, seedConfirmed } from './helpers'
import type { Page } from '@playwright/test'

// Code-3fv.5: Command+click on an image path in terminal output opens the Peek overlay.

const calls = (page: Page, cmd: string) => page.evaluate(name => (window as any).__bsInvokeLog.filter((e: any) => e.cmd === name), cmd)

test.beforeEach(async ({ page }) => {
  await seedConfirmed(page)
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Start Claude chat', exact: true })).toBeVisible()
  await expect(page.locator('[data-terminal-phase="running"]')).toHaveCount(1)
})

async function print(page: Page, text: string) {
  const spawn = (await calls(page, 'pty_spawn'))[0]
  await page.evaluate(([key, data]) => (window as any).__bsMockEmit(`pty_data:${key}`, { id: 1, data }), [spawn.args.eventKey, text] as const)
}

test('Cmd+click on an image path peeks it over the pane; Escape returns to the terminal', async ({ page }) => {
  await print(page, 'saved shots/demo.png ok\r\n')
  await expect(page.locator('.xterm-rows').first()).toContainText('shots/demo.png')
  const row = page.locator('.xterm-rows > div', { hasText: 'shots/demo.png' }).first()
  const box = (await row.boundingBox())!
  // "saved " is 6 cells; aim at the middle of the path.
  const cell = box.width / 80
  await page.mouse.move(box.x + cell * 12, box.y + box.height / 2)
  await page.keyboard.down('Meta')
  await page.mouse.click(box.x + cell * 12, box.y + box.height / 2)
  await page.keyboard.up('Meta')

  const peek = page.getByTestId('media-peek')
  await expect(peek).toBeVisible()
  await expect(page.getByTestId('media-peek-image')).toBeVisible()
  await expect(peek).toContainText('demo.png')
  const allowed = await calls(page, 'media_peek_allow')
  expect(allowed.at(-1).args.path).toMatch(/^\/.*\/shots\/demo\.png$/)
  // The overlay sits over the pane, not the whole window.
  const pane = (await page.locator('[data-terminal-pane]').first().boundingBox())!
  const over = (await peek.boundingBox())!
  expect(over.width).toBeLessThanOrEqual(pane.width + 1)

  await page.getByRole('button', { name: 'Quick Look' }).click()
  const opened = await calls(page, 'media_open')
  expect(opened.at(-1).args).toMatchObject({ action: 'quicklook' })
  expect(opened.at(-1).args.path).toMatch(/shots\/demo\.png$/)

  await page.keyboard.press('Escape')
  await expect(peek).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => document.activeElement?.classList.contains('xterm-helper-textarea'))).toBe(true)
})

async function peekDemo(page: Page) {
  await print(page, 'saved shots/demo.png ok\r\n')
  const row = page.locator('.xterm-rows > div', { hasText: 'shots/demo.png' }).first()
  await expect(row).toBeVisible()
  const box = (await row.boundingBox())!
  const cell = box.width / 80
  await page.keyboard.down('Meta')
  await page.mouse.click(box.x + cell * 12, box.y + box.height / 2)
  await page.keyboard.up('Meta')
  await expect(page.getByTestId('media-peek')).toBeVisible()
}

test('0.2.7: arrow keys step through other media in the folder', async ({ page }) => {
  await peekDemo(page)
  const peek = page.getByTestId('media-peek')
  await expect(peek).toContainText('2 of 3')
  await page.keyboard.press('ArrowRight')
  await expect(peek).toContainText('z-after.png')
  await expect(peek).toContainText('3 of 3')
  await page.keyboard.press('ArrowRight')
  await expect(peek).toContainText('a-before.png')
  await page.getByRole('button', { name: 'Previous file' }).click()
  await expect(peek).toContainText('z-after.png')
})

test('0.2.7: compare with the last commit shows a swipe between both versions', async ({ page }) => {
  await peekDemo(page)
  await page.getByRole('button', { name: 'Compare with last commit' }).click()
  const compare = page.getByTestId('media-peek-compare')
  await expect(compare).toBeVisible()
  await expect(page.getByTestId('media-peek-head')).toHaveCSS('clip-path', /inset\(0px 50% 0px 0px\)|inset\(0 50% 0 0\)/)
  await page.getByLabel('Compare position').fill('20')
  await expect(page.getByTestId('media-peek-head')).toHaveCSS('clip-path', /80%/)
  // An untracked sibling says so instead of pretending.
  await page.getByRole('button', { name: 'Compare with last commit' }).click()
  await page.keyboard.press('ArrowLeft')
  await page.getByRole('button', { name: 'Compare with last commit' }).click()
  await expect(page.locator('.bs-peek-compare-note')).toContainText('not in the last commit')
})

test('0.2.7: off macOS there is no Quick Look and the buttons say what they do', async ({ page }) => {
  await page.evaluate(() => { (window as any).__bsPlatform = 'linux' })
  await peekDemo(page)
  await expect(page.getByRole('button', { name: 'Quick Look' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Open folder' })).toBeVisible()
  await page.getByRole('button', { name: 'Open', exact: true }).click()
  const opened = await calls(page, 'media_open')
  expect(opened.at(-1).args).toMatchObject({ action: 'preview' })
})

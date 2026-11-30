import { test, expect, boot } from './helpers'

// Code-470 — a web page beside the terminal. The page is a sandboxed iframe;
// sites that refuse framing go to a separate window.

test.beforeEach(async ({ page }) => { await boot(page) })

test('a browser pane loads a typed address in a sandboxed frame and keeps the shell running', async ({ page }) => {
  const spawned = () => page.evaluate(() => (window as any).__bsInvokeLog.filter((entry: any) => entry.cmd === 'pty_spawn').length)
  const before = await spawned()
  await page.getByRole('button', { name: 'Browser', exact: true }).click()
  const pane = page.locator('[data-browser-pane]')
  await expect(pane).toBeVisible()
  await expect(pane.locator('iframe')).toHaveCount(0)

  await pane.getByLabel('Address').fill('not a url with spaces')
  await pane.getByRole('button', { name: 'Go', exact: true }).click()
  await expect(pane.getByRole('alert')).toContainText('Enter a web address')

  await pane.getByLabel('Address').fill('localhost:1422/vite.svg')
  await pane.getByLabel('Address').press('Enter')
  const frame = pane.locator('iframe')
  await expect(frame).toHaveAttribute('src', 'http://localhost:1422/vite.svg')
  // The framed page can never navigate the app window itself.
  expect(await frame.getAttribute('sandbox')).not.toContain('allow-top-navigation')
  // Opening a browser pane starts no shell and stops none.
  expect(await spawned()).toBe(before)
  await expect(page.locator('[data-terminal-pane]')).toHaveCount(1)

  await pane.getByRole('button', { name: 'Window', exact: true }).click()
  await expect.poll(() => page.evaluate(() => (window as any).__bsInvokeLog.find((entry: any) => entry.cmd === 'browser_open_window')?.args?.url)).toBe('http://localhost:1422/vite.svg')
})

test('a local address with nothing listening says so instead of showing a blank frame', async ({ page }) => {
  await page.getByRole('button', { name: 'Browser', exact: true }).click()
  const pane = page.locator('[data-browser-pane]')
  await pane.getByLabel('Address').fill('localhost:9')
  await pane.getByLabel('Address').press('Enter')
  await expect(pane.getByRole('status')).toContainText('Nothing is answering at localhost:9')
  await expect(pane.locator('iframe')).toHaveCount(0)
  // The harness page is plain http itself, so the "blocked http" hint does not apply here.
  await pane.getByLabel('Address').fill('localhost:1422/vite.svg')
  await pane.getByLabel('Address').press('Enter')
  await expect(pane.locator('iframe')).toHaveCount(1)
  await expect(pane.getByTestId('browser-http-note')).toHaveCount(0)
})

// Code-d2o.3 — with a native view available, the pane keeps a hole and the
// backend view follows it; it hides while the palette covers the pane.
test('a native view follows its pane and hides under the palette', async ({ page }) => {
  await page.evaluate(() => { (window as any).__bsMockOverride = { ...(window as any).__bsMockOverride, browser_view_open: null } })
  const calls = (cmd: string) => page.evaluate(c => (window as any).__bsInvokeLog.filter((entry: any) => entry.cmd === c).map((entry: any) => entry.args), cmd)
  await page.getByRole('button', { name: 'Browser', exact: true }).click()
  const pane = page.locator('[data-browser-pane]')
  await pane.getByLabel('Address').fill('github.com')
  await pane.getByLabel('Address').press('Enter')
  await expect(pane.getByTestId('browser-native-hole')).toBeVisible()
  await expect(pane.locator('iframe')).toHaveCount(0)
  const [open] = await calls('browser_view_open')
  expect(open.url).toMatch(/^https:\/\/github\.com\/?$/)
  const hole = await pane.getByTestId('browser-native-hole').boundingBox()
  expect(open.bounds.width).toBeGreaterThan(50)
  expect(Math.abs(open.bounds.x - Math.round(hole!.x))).toBeLessThanOrEqual(1)
  await expect(pane.getByRole('button', { name: 'Back' })).toBeVisible()

  await page.keyboard.press('Meta+k')
  await expect.poll(async () => (await calls('browser_view_visible')).slice(-1)[0]?.visible).toBe(false)
  await page.keyboard.press('Escape')
  await expect.poll(async () => (await calls('browser_view_visible')).slice(-1)[0]?.visible).toBe(true)
})

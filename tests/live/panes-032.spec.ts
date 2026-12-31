import { test, expect, seedConfirmed } from './helpers'

test('the pane you type in has a line all the way round, over its content', async ({ page }) => {
  await seedConfirmed(page)
  await page.addInitScript(() => localStorage.setItem('beads-station.charm-preferences', JSON.stringify({ reduceAll: true })))
  await page.goto('/')
  await expect(page.locator('[data-terminal-phase="running"]')).toHaveCount(1)
  await expect(page.getByTestId('pane-ring')).toHaveCount(0)
  await page.getByRole('button', { name: 'Split right', exact: true }).click()
  const panes = page.locator('[data-pane-id]')
  await expect(panes).toHaveCount(2)
  const box = (await panes.nth(1).boundingBox())!
  // The pixels at the top, right and bottom edges of the second pane, with and without the keyboard in it.
  const edges = async () => Promise.all([
    { x: box.x + box.width / 2, y: box.y, width: 20, height: 1 },
    { x: box.x + box.width - 1, y: box.y + box.height / 2, width: 1, height: 20 },
    { x: box.x + box.width / 2, y: box.y + box.height - 1, width: 20, height: 1 },
  ].map(async clip => (await page.screenshot({ clip })).toString('base64')))
  await panes.nth(1).click()
  await expect(page.getByTestId('pane-ring')).toHaveCount(1)
  const on = await edges()
  await panes.nth(0).click()
  const off = await edges()
  on.forEach((edge, i) => expect(edge, ['top', 'right', 'bottom'][i]).not.toBe(off[i]))
  // It never takes a click from the terminal under it.
  expect(await page.evaluate(({ x, y }) => (document.elementFromPoint(x, y) as HTMLElement)?.className, { x: 5 + (await panes.nth(0).boundingBox())!.x, y: box.y + 40 })).not.toContain('bs-pane-ring')
})

test('a new shell is born with the size of its pane, not 80 by 24', async ({ page }) => {
  await seedConfirmed(page)
  await page.goto('/')
  await expect(page.locator('[data-terminal-phase="running"]')).toHaveCount(1)
  for (const name of ['Split right', 'Split down']) await page.getByRole('button', { name, exact: true }).click()
  await expect(page.locator('[data-terminal-phase="running"]')).toHaveCount(3)
  const panes = await page.evaluate(() => {
    const log = (window as any).__bsInvokeLog as { cmd: string; args: { cols: number; rows: number } }[]
    return log.filter(entry => entry.cmd === 'pty_spawn').map(entry => entry.args)
  })
  expect(panes).toHaveLength(3)
  for (const { cols, rows } of panes) expect([cols, rows]).not.toEqual([80, 24])
  // The last one is a quarter of the area and says so.
  expect(panes[2].cols).toBeLessThan(panes[0].cols * 0.6)
  expect(panes[2].rows).toBeLessThan(panes[0].rows * 0.6)
})

test('an agent opens where it can be read: beside, then below, then in its own tab', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  await seedConfirmed(page)
  await page.addInitScript(() => localStorage.setItem('beads-station.session-preferences', '{}'))
  await page.goto('/')
  await expect(page.locator('[data-terminal-phase="running"]')).toHaveCount(1)
  for (let i = 0; i < 4; i++) {
    await page.locator('.bs-topbar__launcher--claude').click()
    await expect.poll(() => page.evaluate(() => (window as any).__bsInvokeLog.filter((e: any) => e.cmd === 'pty_spawn').length)).toBe(i + 2)
  }
  await expect(page.locator('[data-terminal-tab]')).not.toHaveCount(0)
  const sizes = await page.evaluate(() => (window as any).__bsInvokeLog.filter((e: any) => e.cmd === 'pty_spawn').map((e: any) => e.args.cols))
  for (const cols of sizes) expect(cols).toBeGreaterThan(45)
})

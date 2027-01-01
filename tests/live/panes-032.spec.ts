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

async function openSaved(page: import('@playwright/test').Page, leaf: object, alive: string[] = []) {
  await seedConfirmed(page)
  await page.addInitScript(({ leaf, alive }) => {
    ;(window as any).__bsMockOverride = { pty_persisted: alive }
    localStorage.setItem('beads-station.session-preferences', JSON.stringify({ keepTerminalsRunning: alive.length > 0 }))
    localStorage.setItem('beads-station.termPanes', JSON.stringify({ v: 2, projects: { 'proj-a': { tabs: [{ id: 'tab900', activePaneId: 'pane901', root: {
      kind: 'leaf', paneId: 'pane901', ptyId: null, cwd: '/tmp/sample-project',
      savedScreen: { lines: ['$ npm test', 'Tests  12 passed', '$', '', ''], cols: 80, rows: 24, buffer: 'normal', cursorX: 0, cursorY: 0, capturedAt: Date.now() - 3_600_000 }, ...leaf } }], activeTabId: 'tab900' } } }))
  }, { leaf, alive })
  await page.goto('/')
  await expect(page.locator('[data-terminal-phase="running"]')).toHaveCount(1)
}
const screenText = (page: import('@playwright/test').Page) => page.locator('.xterm-rows').first().innerText()
const typed = (page: import('@playwright/test').Page) => page.evaluate(() => (window as any).__bsInvokeLog.filter((entry: any) => entry.cmd === 'pty_write').length)

test('a restarted shell shows what was on screen before, above its new prompt', async ({ page }) => {
  await openSaved(page, {})
  await expect.poll(() => screenText(page)).toContain('Tests  12 passed')
  expect(await screenText(page)).toContain('new shell below')
  // It is a picture of the past: none of it is typed into the new shell.
  expect(await typed(page)).toBe(0)
})

test('the saved screen stays away from full-screen programs and shells that never stopped', async ({ page }) => {
  await openSaved(page, { savedScreen: { lines: ['~', '~ nvim'], cols: 80, rows: 24, buffer: 'alternate', cursorX: 0, cursorY: 0, capturedAt: Date.now() } })
  await page.waitForTimeout(400)
  expect(await screenText(page)).not.toContain('nvim')
  const kept = await page.context().newPage()
  await openSaved(kept, { hostKey: 'kept-shell-0001' }, ['kept-shell-0001'])
  await kept.waitForTimeout(400)
  expect(await screenText(kept)).not.toContain('12 passed')
})

for (const [width, height] of [[1000, 640], [820, 600]]) test(`no control is cut off in a ${width}x${height} window`, async ({ page }) => {
  await page.setViewportSize({ width, height })
  await seedConfirmed(page)
  await page.goto('/')
  await expect(page.locator('[data-terminal-phase="running"]')).toHaveCount(1)
  await page.getByRole('button', { name: 'Split right', exact: true }).click()
  for (const name of ['Split right', 'Split down', 'Unsplit to tabs', 'Zoom pane', 'Browser', 'More', 'Close pane']) await expect(page.locator('.bs-pane-actions').getByRole('button', { name, exact: true })).toBeInViewport({ ratio: 1 })
  // Everything in the top bar keeps its own width, and what it says fits inside it.
  const cut = await page.locator('.bs-topbar').evaluate(bar => [...bar.querySelectorAll<HTMLElement>('button, select')].filter(item => {
    const box = item.getBoundingClientRect()
    if (!box.width) return false
    return box.right > innerWidth || box.width < 18 || (item.tagName === 'BUTTON' && item.scrollWidth > item.clientWidth + 1)
  }).map(item => item.getAttribute('aria-label') ?? item.textContent))
  expect(cut).toEqual([])
})

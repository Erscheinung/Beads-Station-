import { test, expect, seedConfirmed, emitUntil, invokeLog, type Page } from './helpers'

async function open(page: Page, reduceAll = false) {
  await seedConfirmed(page)
  await page.addInitScript(off => {
    localStorage.setItem('beads-station.charm-preferences', JSON.stringify({ cat: false, idle: false, mascot: false, reduceAll: off }))
  }, reduceAll)
  await page.goto('/')
  await expect(page.locator('[data-terminal-phase="running"]')).toHaveCount(1)
}

async function choose(page: Page, key: string) {
  await page.evaluate(() => window.dispatchEvent(new Event('charm:games')))
  await expect(page.getByRole('dialog', { name: 'Cat games' })).toBeVisible()
  await page.keyboard.press(key)
  await expect(page.getByTestId('charm-game')).toBeVisible()
  await expect.poll(() => page.evaluate(() => (window as any).__bsGame?.running)).toBe(true)
}

test('Cat Run captures a jump, scores, and gives the keyboard back to the same shell', async ({ page }) => {
  await open(page)
  const shell = page.locator('.xterm-helper-textarea').first()
  await shell.focus()
  const writes = async () => (await invokeLog(page)).filter(call => call.cmd === 'pty_write').length
  const before = await writes()
  await choose(page, '1')
  await page.keyboard.down('Space')
  const result = await page.evaluate(() => {
    const game = (window as any).__bsGame
    const score = game.score
    game.step(36)
    return { name: game.name, gained: game.score - score }
  })
  await page.keyboard.up('Space')
  expect(result.name).toBe('Cat Run')
  expect(result.gained).toBeGreaterThan(0)
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('charm-game')).toHaveCount(0)
  await expect(shell).toBeFocused()
  expect(await page.evaluate(() => '__bsGame' in window)).toBe(false)
  expect(await writes()).toBe(before)
})

test('a waiting pane pauses play and offers resume or a jump to its tab', async ({ page }) => {
  await open(page)
  await page.getByRole('button', { name: 'Split right', exact: true }).click()
  await expect(page.locator('[data-terminal-phase="running"]')).toHaveCount(2)
  await page.getByRole('button', { name: 'Unsplit to tabs', exact: true }).click()
  const tabs = page.locator('[data-terminal-tab]')
  await expect(tabs).toHaveCount(2)
  const spawn = (await invokeLog(page)).find(e => e.cmd === 'pty_spawn')!
  await choose(page, '1')
  const pause = () => emitUntil(page, [[`pty_data:${spawn.args!.eventKey}`, {
    id: 1, data: '\u001b]777;notify;Claude Code;Waiting for your input\u0007',
  }]], async () => {
    await expect(page.getByText('Claude in tab 2 needs you. Enter to go there, Space to keep playing.')).toBeVisible({ timeout: 500 })
  })
  await pause()
  expect(await page.evaluate(() => {
    const game = (window as any).__bsGame
    const score = game.score
    game.step(90)
    return !game.running && score === game.score
  })).toBe(true)
  await page.keyboard.press('Space')
  await expect.poll(() => page.evaluate(() => (window as any).__bsGame.running)).toBe(true)
  await pause()
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('charm-game')).toHaveCount(0)
  await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true')
})

test('Bead Catch can be played and closed with the mouse under reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await open(page)
  await page.evaluate(() => window.dispatchEvent(new Event('charm:games')))
  await page.getByRole('button', { name: /Bead Catch/ }).click()
  const canvas = page.getByTestId('charm-game')
  await canvas.click({ position: { x: 300, y: 180 } })
  await canvas.click({ position: { x: 440, y: 200 } })
  await page.evaluate(() => (window as any).__bsGame.step(600))
  await expect(page.getByText('11 left')).toBeVisible()
  await page.getByRole('button', { name: 'Esc to stop' }).click()
  await expect(canvas).toHaveCount(0)
})

test('a requested scene dismisses on input', async ({ page }) => {
  await open(page)
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('charm:scene', { detail: 'bonsai' })))
  await expect(page.getByTestId('charm-idle')).toHaveAttribute('data-scene', 'bonsai')
  await page.keyboard.press('Shift')
  await expect(page.getByTestId('charm-idle')).toHaveCount(0)
})

test('the master switch blocks both events', async ({ page }) => {
  await open(page, true)
  await page.evaluate(() => {
    window.dispatchEvent(new Event('charm:games'))
    window.dispatchEvent(new Event('charm:scene'))
  })
  await expect(page.getByRole('dialog', { name: 'Cat games' })).toHaveCount(0)
  await expect(page.getByTestId('charm-idle')).toHaveCount(0)
})

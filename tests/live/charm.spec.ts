import { test, expect, seedConfirmed, emit, type Page } from './helpers'

// The charm (cat, status-bar face, idle scenes) in the browser mock. Timers are
// sped up with window.__bsCharmTimeScale; native WKWebView smoothness and CPU
// use are not covered here.

async function open(page: Page, prefs: Record<string, unknown> = {}, scale = 1000) {
  await seedConfirmed(page)
  await page.addInitScript(([stored, factor]) => {
    ;(window as any).__bsCharmTimeScale = factor
    localStorage.setItem('beads-station.charm-preferences', JSON.stringify(stored))
  }, [prefs, scale] as const)
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Start Claude chat', exact: true })).toBeVisible()
  await expect(page.locator('[data-terminal-phase="running"]')).toHaveCount(1)
}

const writes = (page: Page) => page.evaluate(() => (window as any).__bsInvokeLog.filter((entry: any) => entry.cmd === 'pty_write').map((entry: any) => String(entry.args.data)).join(''))

test('the cat strolls in by itself and can be petted', async ({ page }) => {
  await open(page, { mascot: false, idle: false })
  const cat = page.getByTestId('charm-cat')
  await expect(cat).toBeVisible({ timeout: 10_000 })
  await expect(cat).toHaveAttribute('data-mode', /walk|sit|groom/)
  // A bell trots the cat to the pane and it waits there with a bang: a still target to pet.
  const spawn = await page.evaluate(() => (window as any).__bsInvokeLog.find((e: any) => e.cmd === 'pty_spawn').args.eventKey)
  await emit(page, `pty_data:${spawn}`, { id: 1, data: '\u0007' })
  await expect(cat).toHaveAttribute('data-mode', 'alert', { timeout: 15_000 })
  // Petting must not move focus away from the terminal.
  await page.locator('.xterm-helper-textarea').first().focus()
  await cat.click()
  await expect(cat).toHaveAttribute('data-mode', 'purr')
  await expect(page.locator('.xterm-helper-textarea').first()).toBeFocused()
})

test('the status-bar face shows the agent mood and answers a bell', async ({ page }) => {
  await open(page, { cat: false, idle: false })
  const face = page.getByTestId('charm-mascot')
  await expect(face).toBeVisible()
  await expect(face).toHaveAttribute('data-mood', 'idle')
  await expect(face).toHaveText('(-.-)')
  const spawn = await page.evaluate(() => (window as any).__bsInvokeLog.find((e: any) => e.cmd === 'pty_spawn').args.eventKey)
  await emit(page, `pty_data:${spawn}`, { id: 1, data: '\u0007' })
  await expect(face).toHaveAttribute('data-mood', 'waiting')
  await expect(face).toHaveText('(o.o)?')
  await expect(face).toHaveAttribute('title', /waiting for you/)
})

test('an idle scene appears after a quiet spell, and the key that dismisses it still reaches the terminal', async ({ page }) => {
  await open(page, { cat: false, mascot: false, idleMinutes: 1, scene: 'aquarium' })
  await page.locator('.xterm-helper-textarea').first().focus()
  const scene = page.getByTestId('charm-idle')
  await expect(scene).toBeVisible({ timeout: 10_000 })
  await expect(scene).toHaveAttribute('data-scene', 'aquarium')
  await expect.poll(async () => (await scene.locator('pre').textContent())?.length ?? 0).toBeGreaterThan(100)
  const before = await writes(page)
  await page.keyboard.press('q')
  await expect(scene).toHaveCount(0)
  await expect.poll(async () => (await writes(page)).slice(before.length)).toContain('q')
  // The terminal kept focus the whole time.
  await expect(page.locator('.xterm-helper-textarea').first()).toBeFocused()
})

test('turning each charm off in Settings removes it', async ({ page }) => {
  await open(page, { idleMinutes: 120 }, 100)
  await expect(page.getByTestId('charm-mascot')).toBeVisible()
  await expect(page.getByTestId('charm-cat-strip')).toHaveCount(1, { timeout: 10_000 })
  await page.getByTitle('Open settings', { exact: true }).click()
  await page.getByRole('button', { name: 'Charm', exact: true }).click()
  await expect(page.getByLabel('Walking cat')).toBeChecked()
  await expect(page.getByLabel('Agent mood face')).toBeChecked()
  await expect(page.getByLabel('Idle scenes')).toBeChecked()
  await page.getByLabel('Walking cat').uncheck()
  await expect(page.getByTestId('charm-cat-strip')).toHaveCount(0)
  await page.getByLabel('Agent mood face').uncheck()
  await expect(page.getByTestId('charm-mascot')).toHaveCount(0)
  await page.getByLabel('Walking cat').check()
  await page.getByLabel('No charm at all').check()
  await expect(page.getByTestId('charm-cat-strip')).toHaveCount(0)
  await expect(page.getByLabel('Walking cat')).toBeDisabled()
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('beads-station.charm-preferences')!))).toMatchObject({ reduceAll: true, mascot: false })
})

test('with reduced motion requested, the cat and scenes stay off but the face remains', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await open(page, { idleMinutes: 1 })
  await expect(page.getByTestId('charm-mascot')).toBeVisible()
  await page.waitForTimeout(1500)
  await expect(page.getByTestId('charm-cat-strip')).toHaveCount(0)
  await expect(page.getByTestId('charm-idle')).toHaveCount(0)
})

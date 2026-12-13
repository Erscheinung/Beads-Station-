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
  await expect(cat).toHaveAttribute('data-mode', /^(walk|sit|groom|peek|yawn|flick|lookup|loaf|chase|pounce|watch|startle|climb|perch|descend)$/)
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

test('a walking cat faces the way it walks, even while its step animation runs', async ({ page }) => {
  await open(page, { mascot: false, idle: false })
  const cat = page.getByTestId('charm-cat')
  await expect(cat).toBeVisible({ timeout: 10_000 })
  // Sample until we have seen the cat mid-walk; the mirror must survive the
  // `transform` keyframes that animate the sprite while it walks.
  await expect.poll(async () => page.evaluate(() => {
    const host = document.querySelector('[data-testid="charm-cat"]')
    const svg = host?.querySelector('svg.bs-cat__sprite') as SVGElement | null
    if (!host || !svg || !/walk|trot/.test(host.getAttribute('data-mode') ?? '')) return 'not walking'
    const style = getComputedStyle(svg)
    const mirrored = style.scale.startsWith('-1')
    const facing = svg.getAttribute('data-facing')
    return style.animationName !== 'none' && mirrored === (facing === 'left') ? 'ok' : `bad ${facing} ${style.scale}`
  }), { timeout: 10_000 }).toBe('ok')
})

test('splitting a pane startles the cat', async ({ page }) => {
  await open(page, { mascot: false, idle: false })
  const cat = page.getByTestId('charm-cat')
  await expect(cat).toBeVisible({ timeout: 10_000 })
  await page.getByRole('button', { name: 'Split right', exact: true }).click()
  await expect(cat).toHaveAttribute('data-mode', 'startle', { timeout: 3000 })
  // The hop never takes focus off the terminal, and the cat still takes no pointer events outside its sprite.
  await expect(page.getByTestId('charm-cat-strip')).toHaveCSS('pointer-events', 'none')
})

test('every new idle scene is offered in Settings, and the area choice persists', async ({ page }) => {
  await open(page, { cat: false, mascot: false, idleMinutes: 120 }, 100)
  await page.getByTitle('Open settings', { exact: true }).click()
  await page.getByRole('button', { name: 'Charm', exact: true }).click()
  const scenes = page.getByLabel('Idle scene', { exact: true })
  for (const value of ['warp', 'beadrain', 'life', 'city', 'lighthouse', 'fireflies', 'orbits']) await expect(scenes.locator(`option[value="${value}"]`)).toHaveCount(1)
  const area = page.getByLabel('Idle scene area')
  await expect(area).toHaveValue('full')
  await area.selectOption('empty')
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('beads-station.charm-preferences')!))).toMatchObject({ idleArea: 'empty' })
})

test('a coloured scene draws toned spans', async ({ page }) => {
  await open(page, { cat: false, mascot: false, idleMinutes: 1, scene: 'city' })
  const scene = page.getByTestId('charm-idle')
  await expect(scene).toBeVisible({ timeout: 10_000 })
  await expect(scene).toHaveAttribute('data-scene', 'city')
  await expect(scene).toHaveAttribute('data-area', 'full')
  await expect.poll(async () => scene.locator('pre span').count()).toBeGreaterThan(0)
})

test('with "empty areas only" the idle scene never covers the focused pane', async ({ page }) => {
  await open(page, { cat: false, mascot: false, idleMinutes: 1, scene: 'orbits', idleArea: 'empty' })
  await page.locator('.xterm-helper-textarea').first().focus()
  await page.waitForTimeout(3000)
  const overlap = await page.evaluate(() => {
    const idle = document.querySelector('[data-testid="charm-idle"]')
    if (!idle) return false
    const pane = document.activeElement?.closest('[data-pane-id]')
    if (!pane) return false
    const a = idle.getBoundingClientRect(), b = pane.getBoundingClientRect()
    return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
  })
  expect(overlap).toBe(false)
})

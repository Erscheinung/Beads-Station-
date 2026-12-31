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

const spawnKeys = (page: Page) => page.evaluate(() => (window as any).__bsInvokeLog.filter((e: any) => e.cmd === 'pty_spawn').map((e: any) => String(e.args.eventKey)))

test('0.2.7: a pane that finishes in a split gets the cat on its top edge, and a click on the cat goes there', async ({ page }) => {
  await open(page, { mascot: false, idle: false })
  const cat = page.getByTestId('charm-cat')
  await expect(cat).toBeVisible({ timeout: 10_000 })
  await page.getByRole('button', { name: 'Split right', exact: true }).click()
  await expect(page.locator('[data-terminal-phase="running"]')).toHaveCount(2)
  const [first] = await spawnKeys(page)
  // The first pane is no longer the active one: its bell is "over there".
  await emit(page, `pty_data:${first}`, { id: 1, data: '\u0007' })
  await expect(cat).toHaveAttribute('data-mode', 'nudge', { timeout: 15_000 })
  const firstPane = page.locator('[data-pane-id]').first()
  const [paneBox, catBox] = await Promise.all([firstPane.boundingBox(), cat.boundingBox()])
  // At the pane's top edge, inside its width, and never over a toolbar button.
  expect(Math.abs(catBox!.y + catBox!.height - paneBox!.y)).toBeLessThan(44)
  for (const button of await page.locator('.bs-terminal-region button').all()) {
    const box = await button.boundingBox()
    if (box) expect.soft(box.x < catBox!.x + catBox!.width && box.x + box.width > catBox!.x && box.y < catBox!.y + catBox!.height && box.y + box.height > catBox!.y, `the cat covers "${await button.innerText()}" at ${JSON.stringify(box)}, cat ${JSON.stringify(catBox)}`).toBe(false)
  }
  expect(catBox!.x).toBeGreaterThan(paneBox!.x)
  expect(catBox!.x).toBeLessThan(paneBox!.x + paneBox!.width)
  await expect(cat).toHaveAttribute('title', /Click the cat to go there/)
  await cat.click()
  await expect(cat).toHaveAttribute('data-mode', /^(purr|leap|sit)$/)
})

test('0.2.7: a failed command (OSC 133) flattens the cat\'s ears; a successful one does not', async ({ page }) => {
  await open(page, { mascot: false, idle: false })
  const cat = page.getByTestId('charm-cat')
  await expect(cat).toBeVisible({ timeout: 10_000 })
  const [key] = await spawnKeys(page)
  // Wait for a resting cat so the reaction is not lost mid-stroll.
  await expect(cat).toHaveAttribute('data-mode', /^(sit|groom|yawn|flick|lookup|loaf|chase|pounce|watch|walk)$/, { timeout: 15_000 })
  await emit(page, `pty_data:${key}`, { id: 1, data: '\u001b]133;C\u0007ok\r\n\u001b]133;D;0\u0007' })
  await page.waitForTimeout(200)
  await expect(cat).not.toHaveAttribute('data-mode', 'oops')
  await emit(page, `pty_data:${key}`, { id: 1, data: '\u001b]133;C\u0007boom\r\n\u001b]133;D;2\u0007' })
  await expect(cat).toHaveAttribute('data-mode', 'oops', { timeout: 3000 })
})

test('0.2.7: right-click on the cat offers a nap, and a napping cat leaves', async ({ page }) => {
  await open(page, { mascot: false, idle: false })
  const cat = page.getByTestId('charm-cat')
  await expect(cat).toBeVisible({ timeout: 10_000 })
  // It may still be off the edge, or peeking with only its ears out: click once its middle can be hit.
  const middle = () => cat.evaluate(node => {
    const box = node.getBoundingClientRect()
    const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
    return node.contains(document.elementFromPoint(at.x, at.y)) ? at : null
  })
  await expect.poll(middle, { timeout: 15_000 }).not.toBeNull()
  const at = (await middle())!
  await page.mouse.click(at.x, at.y, { button: 'right' })
  const menu = page.getByTestId('charm-cat-menu')
  await expect(menu.getByRole('menuitem', { name: 'Show waiting panes' })).toBeVisible()
  await menu.getByRole('menuitem', { name: 'Nap for an hour' }).click()
  await expect(cat).toHaveCount(0, { timeout: 5000 })
})

test('0.2.7: a pane that finishes in another terminal tab gets the cat sitting on that tab', async ({ page }) => {
  await open(page, { mascot: false, idle: false })
  const cat = page.getByTestId('charm-cat')
  await expect(cat).toBeVisible({ timeout: 10_000 })
  await page.getByRole('button', { name: 'Split right', exact: true }).click()
  await page.getByRole('button', { name: 'Unsplit to tabs', exact: true }).click()
  const tabs = page.locator('[data-terminal-tab]')
  await expect(tabs).toHaveCount(2)
  // After unsplitting, the new pane's tab is selected; the first shell sits in the other tab.
  const hiddenTab = tabs.and(page.locator('[aria-selected="false"]')).first()
  await expect(hiddenTab).toHaveCount(1)
  const [bellKey] = await spawnKeys(page)
  await emit(page, `pty_data:${bellKey}`, { id: 1, data: '\u0007' })
  await expect(cat).toHaveAttribute('data-mode', 'nudge', { timeout: 15_000 })
  const [tabBox, catBox] = await Promise.all([hiddenTab.boundingBox(), cat.boundingBox()])
  expect(catBox!.x + catBox!.width / 2).toBeGreaterThan(tabBox!.x)
  expect(catBox!.x).toBeLessThan(tabBox!.x + tabBox!.width)
  // On the tab, or just under it when its neighbours leave no room.
  expect(Math.abs(catBox!.y + catBox!.height - (tabBox!.y + tabBox!.height))).toBeLessThan(44)
  // Going to that tab yourself is thanks enough: the cat purrs and hops down.
  await hiddenTab.click()
  await expect(cat).not.toHaveAttribute('data-mode', 'nudge', { timeout: 5000 })
})

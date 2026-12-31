import { readFileSync } from 'node:fs'
import { test, expect, emit, seedConfirmed } from './helpers'

// Generates the README and release screenshots from a neutral sample project.
// Off by default: run with BS_SHOTS=docs/images/releases/vX.Y.Z npx playwright test readme-shots.
const out = process.env.BS_SHOTS
test.skip(!out, 'set BS_SHOTS to an output folder')

function bead(id: string, title: string, status: string, extra: Record<string, unknown> = {}, links: [string, string][] = []) {
  return {
    id, title, status, priority: 2, description: null, issue_type: 'task', assignee: null,
    created_at: '2026-10-20T09:00:00Z', updated_at: '2026-10-28T09:00:00Z', closed_at: status === 'closed' ? '2026-10-30T09:00:00Z' : null,
    dependency_count: 0, dependent_count: 0, comment_count: 0, labels: null, parent: null,
    dependencies: links.map(([to, type]) => ({ issue_id: id, depends_on_id: to, type })),
    ...extra,
  }
}
const epicA = 'site-1', epicB = 'site-2'
const child = (to: string): [string, string] => [to, 'parent-child']
const all = [
  bead(epicA, 'Launch the new pricing page', 'open', { issue_type: 'epic', priority: 1 }),
  bead('site-1.1', 'Write the plan comparison copy', 'closed', {}, [child(epicA)]),
  bead('site-1.2', 'Design the plan cards', 'in_progress', { priority: 1, description: 'Three plans side by side, with the recommended plan highlighted.' }, [child(epicA)]),
  bead('site-1.3', 'Build the responsive pricing table', 'open', {}, [child(epicA), ['site-1.1', 'blocks']]),
  bead('site-1.4', 'Add the annual billing toggle', 'open', {}, [child(epicA), ['site-1.3', 'blocks']]),
  bead('site-1.5', 'Check contrast and screen reader order', 'open', {}, [child(epicA), ['site-1.3', 'blocks']]),
  bead(epicB, 'Refresh the onboarding flow', 'open', { issue_type: 'epic', priority: 2 }),
  bead('site-2.1', 'Map the first-run steps', 'open', { priority: 1, description: 'List each step a new visitor sees and where they drop off.' }, [child(epicB)]),
  bead('site-2.2', 'Draft the welcome checklist', 'open', {}, [child(epicB), ['site-2.1', 'blocks']]),
  bead('site-3', 'Fix the footer link colour on dark backgrounds', 'open', { priority: 3 }),
  bead('site-4', 'Compress the hero image', 'open', { priority: 3, description: 'It is 2.4 MB today.' }),
]
const ready = all.filter(item => ['site-1.3', 'site-2.1', 'site-3', 'site-4'].includes(item.id))

test('capture the Designer', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.addInitScript(({ all, ready }) => {
    localStorage.setItem('beads-station.themePaletteId', 'fahrenheit')
    localStorage.setItem('beads-station.workspaces.v2', JSON.stringify({ openIds: ['proj-a'], activeId: 'proj-a' }))
    ;(window as any).__bsMockOverride = { bd_snapshot: { ready, all, no_db: false } }
  }, { all, ready })
  await page.goto('/?ui=designer')
  await page.waitForFunction(() => (window as any).__bsMockReady === true)
  await expect(page.locator('.du-card').first()).toBeVisible()
  await page.screenshot({ path: `${out}/designer-requests.png` })
  await page.getByRole('button', { name: 'Bead map', exact: true }).click()
  await page.locator('[data-bs-bead-node="site-1.3"]').click()
  await expect(page.getByTestId('bead-inspector')).toBeVisible()
  await page.mouse.move(5, 5)
  await page.waitForTimeout(200)
  await page.screenshot({ path: `${out}/designer-bead-map.png` })
})

test('capture the terminal workspace and About', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.addInitScript(() => {
    localStorage.setItem('beads-station.themePaletteId', 'fahrenheit')
    localStorage.setItem('beads-station.workspaces.v2', JSON.stringify({ openIds: ['proj-a', 'proj-b'], activeId: 'proj-a' }))
    localStorage.setItem('beads-station.lastConfirmed.proj-a', new Date().toISOString().slice(0, 10))
  })
  await page.goto('/')
  await page.waitForFunction(() => (window as any).__bsMockReady === true)
  await page.getByRole('button', { name: 'Split right', exact: true }).click()
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${out}/terminal-splits.png` })
  await page.keyboard.press('Meta+,')
  await page.getByRole('button', { name: 'About', exact: true }).click()
  await page.getByTestId('app-version').waitFor()
  await page.screenshot({ path: `${out}/about.png` })
})

test('capture the Fahrenheit theme', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.addInitScript(({ all, ready }) => {
    localStorage.setItem('beads-station.workspaces.v2', JSON.stringify({ openIds: ['proj-a', 'proj-b'], activeId: 'proj-a' }))
    localStorage.setItem('beads-station.lastConfirmed.proj-a', new Date().toISOString().slice(0, 10))
    localStorage.setItem('beads-station.themePaletteId', 'fahrenheit')
    ;(window as any).__bsMockOverride = { bd_snapshot: { ready, all, no_db: false } }
  }, { all, ready })
  await page.goto('/')
  await page.waitForFunction(() => (window as any).__bsMockReady === true)
  await page.getByLabel('Beads view').selectOption('board')
  await expect(page.getByText('Design the plan cards').first()).toBeVisible()
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${out}/developer-fahrenheit.png` })
  await page.getByRole('button', { name: 'Open workspace', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Open workspace' })).toBeVisible()
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${out}/workspace-picker-fahrenheit.png` })
})

// v0.2.0 Designer Desk and terminal shots, Fahrenheit theme, sample project only.
const deskSessions = [
  { id: 'aaaa1111-0000-4000-8000-000000000001', provider: 'claude', title: 'Build the responsive pricing table', firstPrompt: 'Work on ticket site-1.3: Build the responsive pricing table. Read it with bd show first.', modifiedMs: Date.now() - 3 * 3_600_000, bytes: 4200 },
  { id: 'bbbb2222-0000-4000-8000-000000000002', provider: 'codex', title: 'Compress the hero image', firstPrompt: 'Compress the hero image', modifiedMs: Date.now() - 2 * 86_400_000, bytes: 900 },
  { id: 'cccc3333-0000-4000-8000-000000000003', provider: 'claude', title: 'Draft the welcome checklist', firstPrompt: 'Draft the welcome checklist for the onboarding flow', modifiedMs: Date.now() - 5 * 86_400_000, bytes: 1800 },
]
const deskTranscript = {
  id: deskSessions[0].id, provider: 'claude', truncated: false,
  usage: { input: 120, output: 2400, cacheRead: 1_500_000, cacheCreate: 800 },
  turns: [
    { role: 'user', at: null, blocks: [{ kind: 'text', text: 'Build the responsive pricing table so the three plans stack on narrow screens.' }], files: [], thinking: 0 },
    { role: 'assistant', at: null, thinking: 2, files: ['src/PricingTable.tsx', 'src/pricing.css'], blocks: [
      { kind: 'text', text: 'I built the **pricing table** as a grid. Below 640px the plans stack, and the recommended plan stays first.\n\n- Added `PricingTable.tsx` with three plan cards\n- Moved the breakpoint rules into `pricing.css`' },
      { kind: 'tool', name: 'Edit', summary: 'src/PricingTable.tsx', result: 'updated' },
    ] },
    { role: 'user', at: null, blocks: [{ kind: 'text', text: 'Good. Keep the highlight colour on the recommended plan.' }], files: [], thinking: 0 },
    { role: 'assistant', at: null, thinking: 0, files: [], blocks: [{ kind: 'text', text: 'Done. The recommended plan keeps its **accent border** at every width.' }] },
  ],
}

async function openDesk(page: import('@playwright/test').Page) {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.addInitScript(({ all, ready, sessions, transcript }) => {
    localStorage.setItem('beads-station.workspaces.v2', JSON.stringify({ openIds: ['proj-a'], activeId: 'proj-a' }))
    localStorage.setItem('beads-station.themePaletteId', 'fahrenheit')
    ;(window as any).__bsMockOverride = { bd_snapshot: { ready, all, no_db: false }, transcripts_list: sessions, transcript_read: transcript }
  }, { all, ready, sessions: deskSessions, transcript: deskTranscript })
  await page.goto('/?ui=designer')
  await page.waitForFunction(() => (window as any).__bsMockReady === true)
}

test('capture Designer History', async ({ page }) => {
  await openDesk(page)
  await page.getByRole('button', { name: 'History', exact: true }).click()
  await page.getByRole('button', { name: /Build the responsive pricing table/ }).first().click()
  await expect(page.getByTestId('designer-history').locator('[data-role="assistant"]').first()).toBeVisible()
  await expect(page.getByTestId('history-meter')).toBeVisible()
  await page.mouse.move(5, 5)
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${out}/designer-history.png` })
})

test('capture Designer Shelf', async ({ page }) => {
  await openDesk(page)
  await page.getByRole('button', { name: 'Pinned', exact: true }).click()
  const shelf = page.getByTestId('designer-shelf')
  for (const text of ['Keep the plan cards to three, with the middle one highlighted.', '~/Documents/notes/Pricing-brief.md', '~/Desktop/sample-project/src/PricingTable.tsx']) {
    await shelf.getByLabel('Add something to pin').fill(text)
    await shelf.getByRole('button', { name: 'Pin it', exact: true }).click()
  }
  await page.mouse.move(5, 5)
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${out}/designer-shelf.png` })
})

test('capture a ticket with its sessions', async ({ page }) => {
  await openDesk(page)
  await page.getByRole('button', { name: 'Bead map', exact: true }).click()
  await page.locator('[data-bs-bead-node="site-1.3"]').dblclick()
  await expect(page.getByTestId('ticket-sessions')).toContainText('Sessions on this ticket')
  await page.mouse.move(5, 5)
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${out}/designer-ticket-sessions.png` })
})

test('capture Restore split', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.addInitScript(({ all, ready }) => {
    localStorage.setItem('beads-station.workspaces.v2', JSON.stringify({ openIds: ['proj-a', 'proj-b'], activeId: 'proj-a' }))
    localStorage.setItem('beads-station.lastConfirmed.proj-a', new Date().toISOString().slice(0, 10))
    localStorage.setItem('beads-station.themePaletteId', 'fahrenheit')
    ;(window as any).__bsMockOverride = { bd_snapshot: { ready, all, no_db: false } }
  }, { all, ready })
  await page.goto('/')
  await page.waitForFunction(() => (window as any).__bsMockReady === true)
  await page.getByRole('button', { name: 'Split right', exact: true }).click()
  await page.getByRole('button', { name: 'Unsplit to tabs', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Restore split layout', exact: true })).toBeEnabled()
  await page.mouse.move(5, 5)
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${out}/terminal-restore-split.png` })
})

// v0.2.1: Agents, Timeline and Session views.
for (const [view, file] of [['Agents', 'designer-agents'], ['Timeline', 'designer-timeline'], ['Session', 'designer-session']] as const) {
  test(`capture Designer ${view}`, async ({ page }) => {
    await openDesk(page)
    await page.getByRole('button', { name: view, exact: true }).click()
    await page.mouse.move(5, 5)
    await page.waitForTimeout(500)
    await page.screenshot({ path: `${out}/${file}.png` })
  })
}

// v0.2.2: the usage chip with the status bar limits, and the find bar.
test('capture usage chip and find bar', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.addInitScript(() => localStorage.setItem('beads-station.themePaletteId', 'fahrenheit'))
  await seedConfirmed(page)
  await page.goto('/')
  await expect(page.locator('[data-terminal-phase="running"]')).toHaveCount(1)
  const calls = await page.evaluate(() => (window as any).__bsInvokeLog.filter((e: any) => e.cmd === 'pty_spawn'))
  const key = calls[0].args.eventKey
  const resets = Math.floor(Date.now() / 1000) + 2 * 3600
  const report = `\u001b]7770;usage;claude;${JSON.stringify({ session_id: '2c975569-13c1-43b2-8e7a-f88d6138d7d8', context_window_size: 200000, five_hour: { used_percentage: 30, resets_at: resets }, used_percentage: 42 })}\u0007`
  await emit(page, `pty_data:${key}`, { id: 1, data: `build finished\r\nneedle in the first line\r\nplain line\r\nsecond needle here\r\n${report}` })
  await expect(page.getByTestId('session-usage')).toBeVisible()
  await page.mouse.move(5, 5)
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${out}/usage-chip.png` })
  await page.locator('[data-terminal-pane] .xterm-helper-textarea').first().focus()
  await page.keyboard.press('Meta+f')
  await page.getByTestId('find-input').fill('needle')
  await expect(page.getByTestId('find-count')).toHaveText('1 / 2')
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${out}/find-bar.png` })
})

// v0.2.6: headless agent view, Peek, idle scene, the cat, searchable Settings, quick capture.
async function fahrenheitTerminal(page: import('@playwright/test').Page, charm: Record<string, unknown> = { cat: false, idle: false }, scale = 1) {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.addInitScript(([prefs, factor]) => {
    localStorage.setItem('beads-station.themePaletteId', 'fahrenheit')
    localStorage.setItem('beads-station.charm-preferences', JSON.stringify(prefs))
    ;(window as any).__bsCharmTimeScale = factor
  }, [charm, scale] as const)
  await seedConfirmed(page)
}

test('capture the headless agent view', async ({ page }) => {
  await fahrenheitTerminal(page)
  await page.addInitScript(() => {
    const w = window as any
    w.__hwFeed = { events: [] as unknown[], released: 0, alive: true }
    w.__bsMockOverride = { ...(w.__bsMockOverride ?? {}), headless_agent_tail: (args: { offset: number }) => ({ alive: w.__hwFeed.alive, offset: w.__hwFeed.released, events: w.__hwFeed.events.slice(args.offset, w.__hwFeed.released), logPath: null }) }
  })
  await page.goto('/')
  await page.waitForFunction(() => (window as any).__bsMockReady === true)
  await page.evaluate(() => (window as any).__bsHeadlessNote('shots-pane', [{ pid: 777, provider: 'claude', cwd: '/mock/proj-a', commandSummary: 'claude -p', logPath: null, sessionId: null, startedAtMs: Date.now() - 94_000, commandLine: 'claude -p make the pricing table responsive --output-format stream-json' }]))
  const tool = (toolId: string, label: string, input: object, text: string) => ({ kind: 'tool', label, toolId, text, input: JSON.stringify(input, null, 2) })
  const done = (toolId: string, text = 'ok') => ({ kind: 'tool_result', toolId, text })
  const events = [
    { kind: 'text', label: 'Claude', text: 'I will look at how the pricing table is laid out first.' },
    tool('a', 'Read', { file_path: 'src/pricing/Table.tsx' }, 'src/pricing/Table.tsx'), done('a'),
    tool('b', 'Read', { file_path: 'src/pricing/table.css' }, 'src/pricing/table.css'), done('b'),
    tool('c', 'Grep', { pattern: 'grid-template-columns' }, 'grid-template-columns'), done('c'),
    { kind: 'thinking', label: 'Thinking', text: 'Three fixed columns overflow below 720 px; stack them and keep the recommended plan first.' },
    tool('d', 'Edit', { file_path: 'src/pricing/table.css', old_string: 'a', new_string: 'b' }, 'src/pricing/table.css'), done('d'),
    tool('e', 'Edit', { file_path: 'src/pricing/Table.tsx', old_string: 'a', new_string: 'b' }, 'src/pricing/Table.tsx'), done('e'),
    tool('f', 'Bash', { command: 'npm test -- pricing' }, 'npm test -- pricing'),
  ]
  await page.evaluate(evs => { const feed = (window as any).__hwFeed; feed.events.push(...evs); feed.released = feed.events.length }, events)
  const card = page.getByTestId('headless-viewer-floating')
  await expect(card.getByTestId('headless-now')).toContainText('Running')
  await page.mouse.move(5, 5)
  await page.waitForTimeout(400)
  await page.screenshot({ path: `${out}/headless-view.png` })
})

test('capture Peek over a pane', async ({ page }) => {
  await fahrenheitTerminal(page)
  await page.addInitScript(() => {
    const w = window as any
    w.__bsMockOverride = { ...(w.__bsMockOverride ?? {}), media_peek_allow: (args: { path: string }) => ({ path: `/mock/proj-a/${args.path}`, bytes: 231742, kind: 'image', src: '/app-icon.svg' }) }
  })
  await page.addInitScript(() => localStorage.setItem('beads-station.themePaletteId', 'velvet-rope'))
  await page.goto('/')
  await expect(page.locator('[data-terminal-phase="running"]')).toHaveCount(1)
  const spawn = await page.evaluate(() => (window as any).__bsInvokeLog.find((e: any) => e.cmd === 'pty_spawn').args.eventKey)
  await emit(page, `pty_data:${spawn}`, { id: 1, data: '$ npm run icon\r\nrendered design/icon/app-icon.png\r\n' })
  const row = page.locator('.xterm-rows > div', { hasText: 'app-icon.png' }).first()
  const box = (await row.boundingBox())!
  const cell = box.width / 80
  await page.keyboard.down('Meta')
  await page.mouse.click(box.x + cell * 20, box.y + box.height / 2)
  await page.keyboard.up('Meta')
  await expect(page.getByTestId('media-peek')).toBeVisible()
  await page.mouse.move(5, 5)
  await page.waitForTimeout(400)
  await page.screenshot({ path: `${out}/peek.png` })
})

for (const scene of ['city', 'lighthouse', 'orbits'] as const) {
  test(`capture the ${scene} idle scene`, async ({ page }) => {
    await fahrenheitTerminal(page, { cat: false, mascot: false, idleMinutes: 1, scene }, 1000)
    await page.goto('/')
    await expect(page.locator('[data-terminal-phase="running"]')).toHaveCount(1)
    await page.locator('.xterm-helper-textarea').first().focus()
    await expect(page.getByTestId('charm-idle')).toBeVisible({ timeout: 15_000 })
    await page.waitForTimeout(2500)
    await page.screenshot({ path: `${out}/idle-${scene}.png` })
  })
}

test('capture the cat on a split', async ({ page }) => {
  await fahrenheitTerminal(page, { mascot: true, idle: false, cat: true }, 1000)
  await page.goto('/')
  await expect(page.locator('[data-terminal-phase="running"]')).toHaveCount(1)
  await page.getByRole('button', { name: 'Split right', exact: true }).click()
  const cat = page.getByTestId('charm-cat')
  await expect(cat).toBeVisible({ timeout: 15_000 })
  // Let it settle somewhere visible on screen before the picture.
  await expect.poll(async () => cat.evaluate(el => { const r = el.getBoundingClientRect(); return r.left > 40 && r.right < window.innerWidth - 40 }), { timeout: 15_000 }).toBe(true)
  await page.screenshot({ path: `${out}/cat.png`, clip: { x: 0, y: 700, width: 1440, height: 200 } })
})

test('capture Settings search and quick capture', async ({ page }) => {
  await fahrenheitTerminal(page)
  await page.goto('/')
  await expect(page.locator('[data-terminal-phase="running"]')).toHaveCount(1)
  await page.keyboard.press('Meta+,')
  await page.getByLabel('Search settings', { exact: true }).fill('cat')
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${out}/settings-search.png` })
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Meta+Shift+N')
  const modal = page.getByTestId('new-request-modal')
  await expect(modal).toBeVisible()
  await modal.getByPlaceholder('What outcome do you need?').fill('Make the pricing table readable on phones')
  await page.waitForTimeout(200)
  await page.screenshot({ path: `${out}/quick-capture.png` })
})

// v0.2.7: the cat nudging a tab and a split, Needs you, Peek compare, templates, Settings changed only, History changes.
const spawnKeys027 = (page: import('@playwright/test').Page) => page.evaluate(() => (window as any).__bsInvokeLog.filter((e: any) => e.cmd === 'pty_spawn').map((e: any) => String(e.args.eventKey)))

test('capture the cat nudging a split and a tab', async ({ page }) => {
  await fahrenheitTerminal(page, { mascot: true, idle: false, cat: true }, 1000)
  await page.goto('/')
  await expect(page.locator('[data-terminal-phase="running"]')).toHaveCount(1)
  const cat = page.getByTestId('charm-cat')
  await expect(cat).toBeVisible({ timeout: 15_000 })
  await page.getByRole('button', { name: 'Split right', exact: true }).click()
  await expect(page.locator('[data-terminal-phase="running"]')).toHaveCount(2)
  const [first] = await spawnKeys027(page)
  await emit(page, `pty_data:${first}`, { id: 1, data: '$ npm test\r\n\r\n  42 passed\r\n\u0007' })
  await expect(cat).toHaveAttribute('data-mode', 'nudge', { timeout: 15_000 })
  await page.mouse.move(5, 5)
  await page.waitForTimeout(400)
  await page.screenshot({ path: `${out}/cat-nudge-split.png`, clip: { x: 0, y: 0, width: 1440, height: 320 } })
})

test('capture the cat nudging a terminal tab', async ({ page }) => {
  await fahrenheitTerminal(page, { mascot: true, idle: false, cat: true }, 1000)
  await page.goto('/')
  await expect(page.locator('[data-terminal-phase="running"]')).toHaveCount(1)
  const cat = page.getByTestId('charm-cat')
  await expect(cat).toBeVisible({ timeout: 15_000 })
  await page.getByRole('button', { name: 'Split right', exact: true }).click()
  await expect(page.locator('[data-terminal-phase="running"]')).toHaveCount(2)
  await page.getByRole('button', { name: 'Unsplit to tabs', exact: true }).click()
  const tabs = page.locator('[data-terminal-tab]')
  await expect(tabs).toHaveCount(2)
  const [bellKey] = await spawnKeys027(page)
  await emit(page, `pty_data:${bellKey}`, { id: 1, data: '\u001b]777;notify;Claude Code;Waiting for your input\u0007' })
  await expect(cat).toHaveAttribute('data-mode', 'nudge', { timeout: 15_000 })
  await page.mouse.move(5, 5)
  await page.waitForTimeout(400)
  await page.screenshot({ path: `${out}/cat-nudge-tab.png`, clip: { x: 0, y: 0, width: 1440, height: 220 } })
})

test('capture Needs you in the top bar and Cmd+K', async ({ page }) => {
  await fahrenheitTerminal(page)
  await page.goto('/')
  await expect(page.locator('[data-terminal-phase="running"]')).toHaveCount(1)
  await page.getByRole('button', { name: 'Split right', exact: true }).click()
  await expect.poll(async () => (await spawnKeys027(page)).length).toBe(2)
  const [first] = await spawnKeys027(page)
  await emit(page, `pty_data:${first}`, { id: 1, data: '\u001b]777;notify;Claude Code;Waiting for your input\u0007' })
  const chip = page.getByTestId('topbar-needs-you')
  await expect(chip).toHaveText(/2/)
  await chip.click()
  await expect(page.getByRole('menuitem', { name: /Waiting for your input/ })).toBeVisible()
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${out}/needs-you.png`, clip: { x: 0, y: 0, width: 1440, height: 420 } })
  await page.keyboard.press('Escape')
  await page.keyboard.press('Meta+k')
  await expect(page.getByText('Needs you', { exact: true }).first()).toBeVisible()
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${out}/command-palette-needs-you.png` })
})

test('capture Peek compare with the last commit', async ({ page }) => {
  await fahrenheitTerminal(page)
  // "Last commit" is the icon with a blue cursor instead of the amber one: a visible difference to swipe across.
  const icon = readFileSync('public/app-icon.svg', 'utf8')
  const older = 'data:image/svg+xml;base64,' + Buffer.from(icon.replace(/#ff9e64|#ffc777/gi, '#7aa2f7')).toString('base64')
  await page.addInitScript(head => {
    const w = window as any
    w.__bsMockOverride = {
      ...(w.__bsMockOverride ?? {}),
      media_peek_allow: (args: { path: string }) => ({ path: args.path, bytes: 1688, kind: 'image', src: '/app-icon.svg' }),
      media_head_version: (args: { path: string }) => ({ unchanged: false, info: { path: args.path + '.head', bytes: 1688, kind: 'image', src: head } }),
    }
  }, older)
  await page.goto('/')
  await expect(page.locator('[data-terminal-phase="running"]')).toHaveCount(1)
  const [key] = await spawnKeys027(page)
  await emit(page, `pty_data:${key}`, { id: 1, data: 'design/icon/app-icon.png\r\n' })
  const row = page.locator('.xterm-rows > div', { hasText: 'app-icon.png' }).first()
  await expect(row).toBeVisible()
  const box = (await row.boundingBox())!
  const cell = box.width / 80
  await page.keyboard.down('Meta')
  await page.mouse.click(box.x + cell * 3, box.y + box.height / 2)
  await page.keyboard.up('Meta')
  await expect(page.getByTestId('media-peek')).toBeVisible()
  await page.getByRole('button', { name: 'Compare with last commit' }).click()
  await expect(page.getByTestId('media-peek-compare')).toBeVisible()
  await page.getByLabel('Compare position').fill('70')
  await page.mouse.move(5, 5)
  await page.waitForTimeout(400)
  await page.screenshot({ path: `${out}/peek-compare.png` })
})

test('capture the Designer additions', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.addInitScript(({ all, ready }) => {
    localStorage.setItem('beads-station.themePaletteId', 'fahrenheit')
    localStorage.setItem('beads-station.workspaces.v2', JSON.stringify({ openIds: ['proj-a'], activeId: 'proj-a' }))
    ;(window as any).__bsMockOverride = { bd_snapshot: { ready, all, no_db: false } }
  }, { all, ready })
  await page.goto('/?ui=designer')
  await page.waitForFunction(() => (window as any).__bsMockReady === true)
  await expect(page.locator('.du-card').first()).toBeVisible()
  await page.getByRole('button', { name: 'New request', exact: true }).click()
  const modal = page.getByTestId('new-request-modal')
  await modal.getByRole('button', { name: 'Bug', exact: true }).click()
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${out}/request-templates.png` })
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'History', exact: true }).click()
  const changes = page.getByTestId('history-changes').getByRole('button').first()
  await expect(changes).toHaveText(/1 commit/)
  await changes.click()
  await page.getByRole('button', { name: /abcdef0 Tighten the header spacing/ }).click()
  await expect(page.getByTestId('history-changes')).toContainText('gap: 8px')
  await page.mouse.move(5, 5)
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${out}/history-changes.png` })
})

test('capture Settings changed only', async ({ page }) => {
  await fahrenheitTerminal(page)
  await page.goto('/')
  await expect(page.locator('[data-terminal-phase="running"]')).toHaveCount(1)
  await page.keyboard.press('Meta+,')
  const toggle = page.getByTestId('settings-changed-only')
  await expect(toggle).toBeVisible()
  await toggle.click()
  await page.locator('nav').getByRole('button', { name: 'Charm', exact: true }).click()
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${out}/settings-changed-only.png` })
})

// v0.2.9: the Phone settings and the Away chip. No real phone, lock screen or
// Reminders is involved: the harness answers for them.
async function phoneShots(page: import('@playwright/test').Page) {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'platform', { get: () => 'MacIntel' })
    localStorage.setItem('beads-station.notification-preferences', JSON.stringify({ phoneClaude: true, phoneReminders: true }))
  })
  await fahrenheitTerminal(page)
  await page.addInitScript(({ all, ready }) => {
    localStorage.setItem('beads-station.workspaces.v2', JSON.stringify({ openIds: ['proj-a'], activeId: 'proj-a' }))
    ;(window as any).__bsMockOverride = { ...(window as any).__bsMockOverride, bd_snapshot: { ready, all, no_db: false } }
  }, { all, ready })
  await page.goto('/')
  await expect(page.locator('[data-terminal-phase="running"]')).toHaveCount(1)
}

test('capture the Phone settings', async ({ page }) => {
  await phoneShots(page)
  await page.keyboard.press('Meta+,')
  await page.getByLabel('Search settings', { exact: true }).fill('phone')
  await expect(page.getByTestId('remote-control-status')).toHaveAttribute('data-status', 'ready')
  await page.mouse.move(5, 5)
  await page.waitForTimeout(300)
  const dialog = page.getByRole('dialog', { name: 'Settings' })
  await dialog.screenshot({ path: `${out}/phone-claude.png` })
  await page.getByText('Count me as away after').scrollIntoViewIfNeeded()
  await dialog.screenshot({ path: `${out}/phone-reminders.png` })
})

test('capture the Away chip', async ({ page }) => {
  await phoneShots(page)
  const [first] = await spawnKeys027(page)
  await page.getByRole('button', { name: 'Split right', exact: true }).click()
  await expect(page.locator('[data-terminal-phase="running"]')).toHaveCount(2)
  await emit(page, `pty_data:${first}`, { id: 1, data: '$ npm test\r\n\r\n  42 passed\r\n\u001b]777;notify;Codex;Needs your input\u0007' })
  await expect(async () => {
    await emit(page, 'presence:changed', { supported: true, away: true })
    await expect(page.getByTestId('topbar-away')).toBeVisible({ timeout: 500 })
  }).toPass()
  await page.mouse.move(5, 5)
  await page.waitForTimeout(400)
  await page.screenshot({ path: `${out}/away-chip.png`, clip: { x: 0, y: 0, width: 1440, height: 420 } })
})

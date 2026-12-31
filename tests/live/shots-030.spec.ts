import { test, expect, seedConfirmed, emitUntil, invokeLog } from './helpers'

// Looks at the 0.3.0 surfaces in several themes. Off unless BS_LOOK is a folder.
const out = process.env.BS_LOOK
test.skip(!out, 'set BS_LOOK to an output folder')
const themes = (process.env.BS_THEMES ?? 'velvet-rope,seal-paper').split(',')

const tool = (toolId: string, label: string, input: object, text: string) => ({ kind: 'tool', label, toolId, text, input: JSON.stringify(input, null, 2) })
const result = (toolId: string, text = 'ok', extra: object = {}) => ({ kind: 'tool_result', toolId, text, ...extra })
const events = [
  { kind: 'text', label: 'Reply', text: 'I will start with the login test and the session store.' },
  tool('t1', 'Read', { file_path: 'src/login.ts' }, 'src/login.ts'), result('t1'),
  tool('t2', 'Grep', { pattern: 'retry' }, 'retry'), result('t2'),
  { kind: 'thinking', label: 'Thinking', text: 'The retry loop never resets its counter, so the second login fails.' },
  tool('t4', 'Edit', { file_path: 'src/login.ts', old_string: 'let tries = 0\nwhile (tries < 3) {\n  await login()\n}', new_string: 'let tries = 0\nwhile (tries < 3) {\n  tries += 1\n  if (await login()) break\n}' }, 'src/login.ts'), result('t4'),
  tool('t6', 'Bash', { command: 'npm test -- login' }, 'npm test -- login'), result('t6', 'FAIL login.test.ts\n  expected 2 calls, received 3', { isError: true }),
  { kind: 'text', label: 'Reply', text: 'The counter was never increased, so a failed login **retried forever**.\n\n- `login.ts` now counts each try and stops after a success\n- One test still expects the old number of calls' },
  tool('t7', 'Bash', { command: 'npm test -- login --update' }, 'npm test -- login --update'),
]

for (const theme of themes) {
  test(`look at ${theme}`, async ({ page }) => {
    test.setTimeout(60_000)
    await page.setViewportSize({ width: 1440, height: 900 })
    await seedConfirmed(page)
    await page.addInitScript(({ theme, events }) => {
      localStorage.setItem('beads-station.themePaletteId', theme)
      localStorage.setItem('beads-station.session-preferences', '{}')
      const now = Math.floor(Date.now() / 1000)
      const w = (used: number, windowMinutes: number, left: number) => ({ usedPercent: used, windowMinutes, resetsAt: now + left * 60 })
      localStorage.setItem('beads-station.account-limits.v1', JSON.stringify({ claude: { fiveHour: w(58, 300, 190), weekly: w(31, 10080, 6000), limitsAt: Date.now() - 180_000 }, gemini: { fiveHour: w(92, 300, 40), weekly: w(22, 10080, 7000), limitsAt: Date.now() - 7_200_000 } }))
      ;(window as any).__bsMockOverride = { headless_agent_tail: (args: { offset: number }) => ({ alive: true, offset: events.length, events: events.slice(args.offset), logPath: null }) }
    }, { theme, events })
    await page.goto('/')
    await page.waitForFunction(() => (window as any).__bsMockReady === true)
    await page.getByRole('button', { name: 'Split right', exact: true }).click()
    await page.waitForTimeout(400)
    const shot = (name: string) => page.screenshot({ path: `${out}/${theme}-${name}.png` })
    await page.keyboard.press('Meta+p')
    await page.waitForTimeout(300)
    await shot('leader')
    await page.keyboard.press('w')
    await page.waitForTimeout(100)
    await shot('leader-panes')
    await page.keyboard.press('Escape')
    await page.keyboard.press('Meta+p')
    await page.keyboard.press('f')
    await page.waitForTimeout(100)
    await shot('pane-hints')
    await page.keyboard.press('Escape')
    await page.locator('.xterm-screen').first().click({ button: 'right', position: { x: 160, y: 90 } })
    await expect(page.getByRole('menu', { name: 'Pane actions' })).toBeVisible()
    await page.keyboard.press('ArrowDown')
    await shot('pane-menu')
    await page.keyboard.press('Escape')
    await page.locator('.bs-topbar__launcher--claude').hover()
    await expect(page.getByTestId('usage-card')).toBeVisible()
    await page.waitForTimeout(200)
    await shot('usage')
    await page.keyboard.press('Escape')
    await page.evaluate(() => (window as any).__bsHeadlessNote('spec-pane', [{ pid: 777, provider: 'claude', cwd: '/mock/proj-a', commandSummary: 'claude -p', logPath: null, sessionId: null, startedAtMs: Date.now() - 95_000, commandLine: 'claude -p "Fix the flaky login test and explain what was wrong" --output-format stream-json' }]))
    const card = page.getByTestId('headless-viewer-floating')
    await expect(card).toBeVisible()
    await page.waitForTimeout(1800)
    await shot('headless-summary')
    await card.getByRole('button', { name: 'Changes' }).click()
    await page.waitForTimeout(150)
    await shot('headless-changes')
    await card.getByRole('button', { name: 'Activity' }).click()
    await page.waitForTimeout(150)
    await shot('headless-activity')
  })
}

for (const theme of themes) {
  test(`look at history in ${theme}`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await seedConfirmed(page)
    const iso = (min: number) => new Date(Date.now() - min * 60_000).toISOString()
    const id = 'aaaa1111-0000-4000-8000-000000000001'
    const transcript = { id, provider: 'claude', truncated: false, usage: { input: 1200, output: 24_000, cacheRead: 1_500_000, cacheCreate: 80_000 }, turns: [
      { role: 'user', at: iso(1500), blocks: [{ kind: 'text', text: 'Build the responsive pricing table so the three plans stack on narrow screens.' }], files: [], thinking: 0 },
      { role: 'assistant', at: iso(1495), thinking: 2, files: ['src/PricingTable.tsx', 'src/pricing.css'], blocks: [
        { kind: 'tool', name: 'Read', summary: 'src/PricingTable.tsx', result: 'ok' }, { kind: 'tool', name: 'Edit', summary: 'src/PricingTable.tsx', result: 'updated' },
        { kind: 'text', text: 'I built the **pricing table** as a grid. Below 640px the plans stack, and the recommended plan stays first.\n\n- Added `PricingTable.tsx` with three plan cards\n- Moved the breakpoint rules into `pricing.css`\n\n```css\n@media (max-width: 640px) {\n  .plans { grid-template-columns: 1fr; }\n}\n```' }] },
      { role: 'user', at: iso(50), blocks: [{ kind: 'text', text: 'Good. Keep the highlight colour on the recommended plan.' }], files: [], thinking: 0 },
      { role: 'assistant', at: iso(48), thinking: 0, files: [], blocks: [{ kind: 'text', text: 'Done. The recommended plan keeps its **accent border** at every width.' }] },
    ] }
    const list = ['Build the responsive pricing table', 'Compress the hero image', 'Draft the welcome checklist'].map((title, i) => ({ id: i ? `bbbb${i}222-0000-4000-8000-000000000002` : id, provider: 'claude', title, firstPrompt: title, modifiedMs: Date.now() - (i * 26 + 1) * 3_600_000, bytes: 4200 }))
    await page.addInitScript(({ theme, transcript, list }) => {
      localStorage.setItem('beads-station.themePaletteId', theme)
      localStorage.setItem('beads-station.session-preferences', '{}')
      localStorage.setItem('beads-station.termPanes', JSON.stringify({ v: 2, projects: { 'proj-a': { tabs: [{ id: 'tab900', activePaneId: 'pane901', root: { kind: 'leaf', paneId: 'pane901', ptyId: 3, cwd: '/tmp/sample-project', agentCli: 'claude', agentSessionId: transcript.id,
        savedScreen: { lines: ['> old screen'], cols: 80, rows: 24, buffer: 'alternate', cursorX: 0, cursorY: 0, capturedAt: Date.now() - 3_600_000 } } }], activeTabId: 'tab900', insert: false } } }))
      ;(window as any).__bsMockOverride = { transcript_read: transcript, transcripts_list: list }
    }, { theme, transcript, list })
    await page.goto('/')
    await page.waitForFunction(() => (window as any).__bsMockReady === true)
    await expect(page.getByTestId('restored-conversation')).toContainText('accent border')
    await page.getByRole('button', { name: 'Other conversations' }).click()
    await page.waitForTimeout(200)
    await page.screenshot({ path: `${out}/${theme}-restored.png` })
  })
}

for (const theme of themes) {
  test(`look at the Desk in ${theme}`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await seedConfirmed(page)
    await page.addInitScript(theme => {
      localStorage.setItem('beads-station.themePaletteId', theme)
      const at = (h: number) => Date.now() - h * 3_600_000
      ;(window as any).__bsMockOverride = { transcripts_list: [
        { id: 'aaaa1111-0000-4000-8000-000000000001', provider: 'claude', title: 'Build the responsive pricing table', firstPrompt: 'Build the responsive pricing table so the three plans stack on narrow screens.', modifiedMs: at(1), bytes: 4200 },
        { id: 'bbbb2222-0000-4000-8000-000000000002', provider: 'codex', title: 'Compress the hero image', firstPrompt: 'Compress the hero image and keep it sharp on retina screens.', modifiedMs: at(5), bytes: 900 },
        { id: 'cccc3333-0000-4000-8000-000000000003', provider: 'claude', title: 'Draft the welcome checklist', firstPrompt: 'Draft the welcome checklist (Code-aaa) for people who open the app for the first time.', modifiedMs: at(27), bytes: 1200 },
      ] }
    }, theme)
    await page.goto('/?ui=designer')
    await expect(page.getByTestId('designer-desk')).toBeVisible()
    await page.waitForTimeout(500)
    await page.screenshot({ path: `${out}/${theme}-desk.png` })
    await page.getByTestId('designer-desk').getByRole('button', { name: /src\/app.ts/ }).click()
    await page.waitForTimeout(400)
    await page.screenshot({ path: `${out}/${theme}-desk-diff.png` })
  })
}

for (const theme of themes) {
  test(`look at the first board in ${theme}`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await seedConfirmed(page)
    await page.addInitScript(theme => {
      localStorage.setItem('beads-station.themePaletteId', theme)
      const note = (path: string, line: number, kind: string, text: string) => ({ path, line, kind, text })
      ;(window as any).__bsMockOverride = { bd_snapshot: { ready: [], all: [], no_db: true }, code_notes: [
        note('src/receipt.ts', 41, 'FIXME', 'totals round twice when a discount is applied'), note('src/checkout.ts', 84, 'TODO', 'tell the customer when a saved card has expired'),
        note('src/photos.ts', 12, 'TODO', 'compress uploads before they are stored'), note('src/mail.ts', 7, 'TODO', 'send the welcome email in their language') ] }
    }, theme)
    await page.goto('/')
    await expect(page.locator('[data-terminal-phase="running"]')).toHaveCount(1)
    await page.getByLabel('Beads view', { exact: true }).selectOption('board')
    await page.waitForTimeout(400)
    await page.screenshot({ path: `${out}/${theme}-board-first.png` })
    await page.getByRole('button', { name: 'Give to Claude' }).nth(1).click()
    await page.waitForTimeout(500)
    await page.screenshot({ path: `${out}/${theme}-board-first-running.png` })
    await page.setViewportSize({ width: 760, height: 900 })
    await page.waitForTimeout(300)
    await page.screenshot({ path: `${out}/${theme}-board-first-narrow.png` })
  })
}

for (const theme of themes) {
  test(`look at the board in ${theme}`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await seedConfirmed(page)
    await page.addInitScript(theme => {
      localStorage.setItem('beads-station.themePaletteId', theme)
      const ago = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString()
      const issue = (id: string, title: string, status: string, priority: number, extra = {}) => ({ id, title, status, priority, issue_type: 'task', created_at: ago(300), updated_at: ago(3), labels: [], dependencies: [], ...extra })
      const child = (id: string, parent: string) => ({ issue_id: id, depends_on_id: parent, type: 'parent-child' })
      const blocks = (id: string, on: string) => ({ issue_id: id, depends_on_id: on, type: 'blocks' })
      const all = [
        issue('Shop-1', 'Checkout redesign', 'open', 1, { issue_type: 'epic' }),
        issue('Shop-2', 'Onboarding for new accounts', 'open', 2, { issue_type: 'epic' }),
        issue('Shop-1.1', 'Address form remembers the last country', 'closed', 2, { closed_at: ago(5), dependencies: [child('Shop-1.1', 'Shop-1')] }),
        issue('Shop-1.2', 'Card details stay on one line', 'in_progress', 1, { assignee: 'sam', updated_at: ago(1), dependencies: [child('Shop-1.2', 'Shop-1')] }),
        issue('Shop-1.3', 'Show delivery dates before payment', 'open', 1, { dependencies: [child('Shop-1.3', 'Shop-1'), blocks('Shop-1.3', 'Shop-1.2')] }),
        issue('Shop-1.4', 'Pay with a saved card', 'open', 0, { issue_type: 'feature', description: 'Returning customers type their card again on every order.\n\n- Offer the **last card used** first\n- Say so when it has expired\n- Keep “Use another card” one click away', dependencies: [child('Shop-1.4', 'Shop-1')] }),
        issue('Shop-1.5', 'Order summary collapses on phones', 'open', 2, { dependencies: [child('Shop-1.5', 'Shop-1'), blocks('Shop-1.5', 'Shop-1.4')] }),
        issue('Shop-2.1', 'Welcome checklist', 'in_progress', 2, { assignee: 'sam', updated_at: ago(200), dependencies: [child('Shop-2.1', 'Shop-2')] }),
        issue('Shop-2.2', 'Import contacts from a file', 'open', 3, { dependencies: [child('Shop-2.2', 'Shop-2')] }),
        issue('Shop-3', 'Prices round differently on the receipt', 'open', 0, { issue_type: 'bug' }),
        issue('Shop-4', 'Compress product photos', 'closed', 3, { closed_at: ago(30) }),
      ]
      ;(window as any).__bsMockOverride = { bd_snapshot: { ready: all.filter(i => ['Shop-1.4', 'Shop-2.2', 'Shop-3'].includes(i.id)), all, no_db: false } }
    }, theme)
    await page.goto('/')
    await page.waitForFunction(() => (window as any).__bsMockReady === true)
    await page.waitForTimeout(500)
    await page.screenshot({ path: `${out}/${theme}-explorer.png` })
    await page.getByLabel('Beads view', { exact: true }).selectOption('board')
    await page.waitForTimeout(600)
    await page.screenshot({ path: `${out}/${theme}-board.png` })
    await page.getByTitle('Fullscreen: Cmd/Ctrl+Shift+Enter', { exact: true }).click()
    await page.waitForTimeout(300)
    await page.screenshot({ path: `${out}/${theme}-board-full.png` })
    await page.getByRole('button', { name: 'Epic', exact: true }).click()
    await page.waitForTimeout(300)
    await page.screenshot({ path: `${out}/${theme}-board-epic.png` })
    await page.getByRole('button', { name: 'Status', exact: true }).click()
    await page.getByRole('button', { name: 'Give Shop-3 to Claude' }).first().click()
    await page.getByTitle(/ullscreen/).first().click()
    await page.waitForTimeout(300)
    await page.locator('[data-card-id="Shop-1.4"] .bs-card-title').click()
    await page.waitForTimeout(600)
    await page.screenshot({ path: `${out}/${theme}-board-reading.png` })
  })
}

for (const theme of themes) {
  test(`look at the games in ${theme}`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await seedConfirmed(page)
    await page.addInitScript(theme => {
      localStorage.setItem('beads-station.themePaletteId', theme)
      localStorage.setItem('beads-station.charm-preferences', JSON.stringify({ cat: true, idle: false, mascot: false }))
    }, theme)
    await page.goto('/')
    await expect(page.locator('[data-terminal-phase="running"]')).toHaveCount(1)
    await page.getByRole('button', { name: 'Split right', exact: true }).click()
    await expect(page.locator('[data-terminal-phase="running"]')).toHaveCount(2)
    const spawns = (await invokeLog(page)).filter(e => e.cmd === 'pty_spawn')
    const left = ['$ npm test', '', ' RUN  v3.2.4 ~/sample-project', '', ' \u001b[32mok\u001b[0m src/cart/total.test.ts (12 tests) 41ms', ' \u001b[32mok\u001b[0m src/cart/shipping.test.ts (8 tests) 22ms', ' \u001b[31mFAIL\u001b[0m src/cart/receipt.test.ts > rounds the total', '   \u001b[31mError: expected 12.35 to be 12.34\u001b[0m', '     at receipt.test.ts:18:22', '', ' Test Files  1 failed | 2 passed (3)', '      Tests  1 failed | 20 passed (21)', '', '$ git log --oneline -5', 'a1c9f02 Stack the pricing plans on narrow screens', '88be310 Keep the highlight colour on the recommended plan', '5dd0e71 Compress the hero image', '19fa6b4 Add the welcome checklist', '', '$ ']
    const right = ['$ ls', 'README.md   docs   package.json   public   src   tests', '', '$ cat src/cart/receipt.ts', "import { total } from './total'", '', 'export function receipt(cart) {', '  const sum = total(cart)', '  return {', '    lines: cart.items.map(item => item.name),', '    total: sum.toFixed(2),', '  }', '}', '', '$ ']
    for (const [i, text] of [left, right].entries()) await emitUntil(page, [[`pty_data:${spawns[i].args!.eventKey}`, { id: i + 1, data: text.join('\r\n') }]], async () => { await page.waitForTimeout(150) })
    await page.waitForTimeout(400)
    for (const [key, name] of [['1', 'run'], ['2', 'catch']]) {
      await page.evaluate(() => window.dispatchEvent(new Event('charm:games')))
      await expect(page.getByRole('dialog', { name: 'Cat games' })).toBeVisible()
      if (key === '1') await page.screenshot({ path: `${out}/${theme}-games.png` })
      await page.keyboard.press(key)
      await expect.poll(() => page.evaluate(() => (window as any).__bsGame?.running)).toBe(true)
      if (key === '1') { for (let i = 0; i < 5; i++) { await page.keyboard.press('Space'); await page.waitForTimeout(260) } await page.keyboard.press('Space') }
      else { await page.mouse.click(500, 300); await page.waitForTimeout(900) }
      await page.screenshot({ path: `${out}/${theme}-game-${name}.png` })
      await page.keyboard.press('Escape')
    }
  })
}

for (const theme of themes) {
  test(`look at agent settings in ${theme}`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await seedConfirmed(page)
    await page.addInitScript(theme => localStorage.setItem('beads-station.themePaletteId', theme), theme)
    await page.goto('/')
    await expect(page.locator('[data-terminal-phase="running"]')).toHaveCount(1)
    await page.getByRole('button', { name: 'Start Claude chat', exact: true }).click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Claude configuration…' }).click()
    await expect(page.getByLabel('Model')).toHaveValue('opus')
    await page.waitForTimeout(300)
    await page.screenshot({ path: `${out}/${theme}-agent-settings.png` })
  })
}

// The picture at the top of the README: tickets, two busy panes, the cat on the split.
const claudePane = [
  '\u001b[1m> \u001b[0mBuild the responsive pricing table so the plans stack on narrow screens.', '',
  '\u001b[32m*\u001b[0m I will read the current table first.', '',
  '\u001b[32m*\u001b[0m \u001b[1mRead\u001b[0m(src/PricingTable.tsx)', '  \u001b[2m84 lines\u001b[0m',
  '\u001b[32m*\u001b[0m \u001b[1mEdit\u001b[0m(src/pricing.css)', '  \u001b[2mAdded 6 lines, removed 2\u001b[0m',
  '    \u001b[31m- .plans { grid-template-columns: repeat(3, 1fr); }\u001b[0m',
  '    \u001b[32m+ .plans { grid-template-columns: repeat(auto-fit,\u001b[0m', '    \u001b[32m+   minmax(220px, 1fr)); }\u001b[0m', '',
  '\u001b[32m*\u001b[0m \u001b[1mBash\u001b[0m(npm test -- pricing)', '  \u001b[32m14 passed\u001b[0m in 1.2s', '',
  'The plans stack below 640px and the recommended', 'plan stays first.', '', '\u001b[1m> \u001b[0m']
const shellPane = [
  '\u001b[36m~/sample-project\u001b[0m \u001b[35mmain\u001b[0m $ git log --oneline -6',
  '\u001b[33ma1c9f02\u001b[0m Stack the pricing plans on narrow screens', '\u001b[33m88be310\u001b[0m Keep the highlight on the recommended plan',
  '\u001b[33m5dd0e71\u001b[0m Compress the hero image', '\u001b[33m19fa6b4\u001b[0m Add the welcome checklist', '\u001b[33m7c02d1e\u001b[0m Round receipt totals once', '\u001b[33me04b9aa\u001b[0m Remember the last country', '',
  '\u001b[36m~/sample-project\u001b[0m \u001b[35mmain\u001b[0m $ npm run build',
  '\u001b[32mok\u001b[0m 214 modules in \u001b[1m1.4s\u001b[0m', '  dist/index.html      0.8 kB', '  dist/assets/app.js  84.2 kB', '',
  '\u001b[36m~/sample-project\u001b[0m \u001b[35mmain\u001b[0m $ ']
for (const theme of themes) {
  test(`look at the workspace in ${theme}`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await seedConfirmed(page)
    await page.addInitScript(theme => {
      localStorage.setItem('beads-station.themePaletteId', theme)
      localStorage.setItem('beads-station.charm-preferences', JSON.stringify({ cat: true, idle: false, mascot: true }))
      ;(window as any).__bsCharmTimeScale = 200
      const issue = (id: string, title: string, status: string, priority: number, extra = {}) => ({ id, title, status, priority, issue_type: 'task', created_at: '2026-12-20T09:00:00Z', updated_at: new Date().toISOString(), labels: [], dependencies: [], ...extra })
      const child = (id: string, parent: string) => ({ issue_id: id, depends_on_id: parent, type: 'parent-child' })
      const all = [
        issue('Shop-1', 'Launch the pricing page', 'open', 1, { issue_type: 'epic' }), issue('Shop-2', 'First-run checklist', 'open', 2, { issue_type: 'epic' }),
        issue('Shop-1.1', 'Write the plan copy', 'closed', 2, { dependencies: [child('Shop-1.1', 'Shop-1')] }),
        issue('Shop-1.2', 'Stack plans on phones', 'in_progress', 0, { dependencies: [child('Shop-1.2', 'Shop-1')] }),
        issue('Shop-1.3', 'Annual billing toggle', 'open', 1, { dependencies: [child('Shop-1.3', 'Shop-1')] }),
        issue('Shop-2.1', 'Map the first steps', 'closed', 2, { dependencies: [child('Shop-2.1', 'Shop-2')] }),
        issue('Shop-2.2', 'Import contacts', 'open', 2, { dependencies: [child('Shop-2.2', 'Shop-2')] }),
        issue('Shop-3', 'Receipt rounds twice', 'open', 1, { issue_type: 'bug' }),
      ]
      ;(window as any).__bsMockOverride = { bd_snapshot: { ready: all.filter(i => i.status === 'open' && i.issue_type !== 'epic'), all, no_db: false } }
    }, theme)
    await page.goto('/')
    await expect(page.locator('[data-terminal-phase="running"]')).toHaveCount(1)
    await page.getByRole('button', { name: 'Split right', exact: true }).click()
    await expect(page.locator('[data-terminal-phase="running"]')).toHaveCount(2)
    const spawns = (await invokeLog(page)).filter(e => e.cmd === 'pty_spawn')
    for (const [i, text] of [claudePane, shellPane].entries()) await emitUntil(page, [[`pty_data:${spawns[i].args!.eventKey}`, { id: i + 1, data: text.join('\r\n') }]], async () => { await page.waitForTimeout(150) })
    await page.mouse.move(700, 700)
    await page.waitForTimeout(1500)
    await page.screenshot({ path: `${out}/${theme}-workspace.png` })
    await page.keyboard.press('Meta+p')
    await page.waitForTimeout(300)
    await page.screenshot({ path: `${out}/${theme}-workspace-leader.png` })
    await page.keyboard.press('Escape')
    await page.locator('.xterm-screen').first().click({ button: 'right', position: { x: 160, y: 90 } })
    await page.waitForTimeout(200)
    await page.screenshot({ path: `${out}/${theme}-workspace-menu.png` })
  })
}

for (const scene of ['city', 'lighthouse', 'crossing', 'jellyfish', 'rooftop', 'mycelium', 'terminal']) {
  test(`look at the ${scene} scene`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await seedConfirmed(page)
    await page.addInitScript(([theme, scene]) => {
      localStorage.setItem('beads-station.themePaletteId', theme)
      localStorage.setItem('beads-station.charm-preferences', JSON.stringify({ cat: false, mascot: false, idle: true, scene }))
    }, [themes[0], scene])
    await page.goto('/')
    await expect(page.locator('[data-terminal-phase="running"]')).toHaveCount(1)
    await page.evaluate(() => window.dispatchEvent(new Event('charm:scene')))
    await expect(page.getByTestId('charm-idle')).toBeVisible()
    await page.waitForTimeout(2500)
    await page.screenshot({ path: `${out}/scene-${scene}.png` })
  })
}

import { test, expect, seedConfirmed } from './helpers'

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

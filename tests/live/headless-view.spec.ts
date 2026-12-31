import { expect, test, type Page } from '@playwright/test'
import { seedConfirmed } from './helpers'

// The headless agent view: a live header whose phrase follows the newest event,
// tool calls folded into steps, a Result card at the end, and the pill stack in
// fullscreen terminal (where the status bar, and the dock in it, is hidden).
// Events are scripted through the mock IPC; no agent runs.

const tool = (toolId: string, label: string, input: object, text: string) => ({ kind: 'tool', label, toolId, text, input: JSON.stringify(input, null, 2) })
const result = (toolId: string, text = 'ok', extra: object = {}) => ({ kind: 'tool_result', toolId, text, ...extra })

async function boot(page: Page) {
  await seedConfirmed(page)
  await page.addInitScript(() => {
    const w = window as any
    w.__hwFeed = { events: [] as unknown[], released: 0, alive: true }
    w.__bsMockOverride = {
      ...(w.__bsMockOverride ?? {}),
      // Serve the scripted events by offset, so each is delivered exactly once.
      headless_agent_tail: (args: { offset: number }) => {
        const feed = w.__hwFeed
        return { alive: feed.alive, offset: feed.released, events: feed.events.slice(args.offset, feed.released), logPath: null }
      },
    }
  })
  await page.goto('/')
  await page.waitForFunction(() => (window as any).__bsMockReady === true)
  await expect(page.locator('#root')).toBeVisible()
}

async function release(page: Page, events: object[], alive = true) {
  await page.evaluate(([evs, isAlive]) => {
    const feed = (window as any).__hwFeed
    feed.events.push(...(evs as unknown[]))
    feed.released = feed.events.length
    feed.alive = isAlive as boolean
  }, [events, alive] as const)
}

async function startRun(page: Page, commandLine: string) {
  await page.evaluate((line) => {
    ;(window as any).__bsHeadlessNote('headless-spec-pane', [{
      pid: 777, provider: 'claude', cwd: '/mock/proj-a', commandSummary: 'claude -p', logPath: null, sessionId: null,
      startedAtMs: Date.now() - 5000, commandLine: line,
    }])
  }, commandLine)
}

test.describe('headless agent view', () => {
  test('header phrase follows events, steps group and expand, result card appears on finish', async ({ page }) => {
    await boot(page)
    await startRun(page, 'claude -p fix the flaky login test --output-format stream-json')
    const card = page.getByTestId('headless-viewer-floating')
    await expect(card).toBeVisible()
    await expect(card).toContainText('fix the flaky login test')
    await expect(card.getByTestId('headless-status')).toContainText(/Live · \d+s/)
    await expect(card.getByTestId('headless-now')).toContainText('Waiting for its first event')

    await release(page, [tool('t1', 'Read', { file_path: 'src/login.ts' }, 'src/login.ts')])
    await expect(card.getByTestId('headless-now')).toContainText('Reading src/login.ts')

    await release(page, [result('t1'), tool('t2', 'Read', { file_path: 'src/session.ts' }, 'src/session.ts'), result('t2'), tool('t3', 'Grep', { pattern: 'retry' }, 'retry'), result('t3')])
    await card.getByRole('button', { name: 'Activity' }).click()
    const group = card.getByTestId('headless-group')
    await expect(group).toHaveCount(1)
    await expect(group).toContainText('Explored 2 files, 1 search')
    // Collapsed: its calls are not in the DOM until opened.
    await expect(group.locator('.bs-hw-toolrow')).toHaveCount(0)
    await group.locator('.bs-hw-grouphead').click()
    await expect(group.locator('.bs-hw-toolrow')).toHaveCount(3)
    await group.locator('.bs-hw-grouphead').click()

    await release(page, [{ kind: 'thinking', label: 'Thinking', text: 'The retry loop never resets its counter, so the second login fails.' }])
    await expect(card.getByTestId('headless-now')).toContainText('Thinking')
    await expect(card.locator('.bs-hw-thinking-preview')).toContainText('retry loop')
    await expect(card.locator('.bs-hw-thinking-body')).toHaveCount(0)
    await card.locator('.bs-hw-thinking-preview').click()
    await expect(card.locator('.bs-hw-thinking-body')).toContainText('second login fails.')
    await card.getByRole('button', { name: 'Summary' }).click()

    await release(page, [
      tool('t4', 'Edit', { file_path: 'src/login.ts', old_string: 'a', new_string: 'b' }, 'src/login.ts'), result('t4'),
      tool('t5', 'Edit', { file_path: 'src/session.ts', old_string: 'a', new_string: 'b' }, 'src/session.ts'),
    ])
    await expect(card.getByTestId('headless-now')).toContainText('Editing 2 files')
    const summary = card.getByTestId('headless-summary')
    await expect(summary.locator('.bs-hw-filechip')).toHaveCount(2)
    await expect(summary).toContainText('in progress')
    await summary.getByRole('button', { name: /src\/login.ts/ }).click()
    await expect(card.getByTestId('headless-diff')).toHaveCount(2)
    await expect(card.locator('.bs-hw-changes')).toContainText('applied')
    await expect(card.locator('.bs-hw-changes')).toContainText('in progress')
    await card.getByRole('button', { name: 'Activity' }).click()
    await expect(card.getByTestId('headless-group')).toHaveCount(2)
    await expect(card.getByTestId('headless-timeline')).toContainText('5 tool calls')
    await expect(card.locator('[data-family=edit]')).toContainText('Editing 2 files')

    await release(page, [result('t5'), tool('t6', 'Bash', { command: 'npm test' }, 'npm test'), result('t6', 'FAIL login.test.ts', { isError: true })])
    await expect(card.locator('.bs-hw-toolwrap.is-failed')).toBeVisible()
    await expect(card.locator('[data-family=edit]')).toContainText('Edited 2 files')
    await card.getByRole('button', { name: 'Summary' }).click()
    await expect(summary).toContainText('FAIL login.test.ts')
    await expect(summary).toContainText('npm test')
    await expect(summary).toContainText('1 failed')

    await release(page, [{ kind: 'result', label: 'Result', text: 'Fixed the **retry counter** in two files.' }], false)
    const resultCard = card.getByTestId('headless-result')
    await expect(resultCard).toBeVisible()
    await expect(resultCard).toContainText('Completed ·')
    await expect(summary.locator('.bs-hw-reply')).toContainText('Fixed the')
    await expect(card.getByTestId('headless-now')).toHaveAttribute('data-state', 'success')
    await expect(card.getByTestId('headless-status')).toContainText('Completed')
    await expect(card.getByTestId('headless-status')).not.toContainText('Live')
  })

  test('a run that exits without a result is not shown as success', async ({ page }) => {
    await boot(page)
    await startRun(page, 'claude -p -')
    const card = page.getByTestId('headless-viewer-floating')
    await release(page, [tool('t1', 'Bash', { command: 'sleep 60' }, 'sleep 60')], false)
    await expect(card.getByTestId('headless-now')).toHaveAttribute('data-state', 'ended')
    await expect(card.getByTestId('headless-now')).toContainText('No final result was reported')
    await expect(card.getByTestId('headless-result')).toHaveCount(0)
    // The stdin prompt is not guessed: the command is shown instead.
    await expect(card.locator('.bs-hw-task--none')).toBeVisible()
  })

  test('fullscreen terminal shows the pill stack in the header band, clear of the terminal rows', async ({ page }) => {
    await boot(page)
    await startRun(page, 'claude -p audit the diff')
    const card = page.getByTestId('headless-viewer-floating')
    await release(page, [{ kind: 'result', label: 'Result', text: 'Done.' }], false)
    await expect(card.getByTestId('headless-result')).toBeVisible()
    await card.getByRole('button', { name: 'Hide' }).click()
    await expect(page.getByTestId('headless-pill')).toHaveCount(1)
    // Outside fullscreen the pill lives in the status bar.
    await expect(page.getByTestId('headless-corner-stack')).toHaveCount(0)

    await page.evaluate(() => window.dispatchEvent(new CustomEvent('terminal:focus-toggle')))
    await expect(page.locator('[data-terminal-app-focus="true"]')).toHaveCount(1)
    const stack = page.getByTestId('headless-corner-stack')
    await expect(stack).toBeVisible()
    await expect(stack.getByTestId('headless-pill')).toBeVisible()
    await page.waitForSelector('.xterm-screen')

    const stackBox = (await stack.boundingBox())!
    const screens = await page.locator('.xterm-screen').evaluateAll(els => els.map(e => { const r = e.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, w: r.width, h: r.height } }))
    const visibleScreens = screens.filter(s => s.w > 0 && s.h > 0)
    expect(visibleScreens.length).toBeGreaterThan(0)
    for (const s of visibleScreens) {
      const overlaps = stackBox.x < s.right && stackBox.x + stackBox.width > s.left && stackBox.y < s.bottom && stackBox.y + stackBox.height > s.top
      expect(overlaps, `stack ${JSON.stringify(stackBox)} vs xterm ${JSON.stringify(s)}`).toBe(false)
    }
    // And it sits in the top band, not over the bottom rows.
    expect(stackBox.y + stackBox.height).toBeLessThanOrEqual(Math.min(...visibleScreens.map(s => s.top)) + 1)

    // Clicking the pill reopens the overlay.
    await stack.getByTestId('headless-pill').click()
    await expect(page.getByTestId('headless-viewer-floating')).toBeVisible()
  })
})

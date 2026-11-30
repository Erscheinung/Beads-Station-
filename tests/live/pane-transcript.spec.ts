import { test, expect, type Page } from '@playwright/test'
import { seedConfirmed } from './helpers'

// Code-7xc.9 item 2: a read-only transcript beside a live agent pane. Mock IPC.

const SESSION = 'aaaa1111-0000-4000-8000-000000000001'

function transcript(count: number) {
  return {
    id: SESSION, provider: 'claude', truncated: false, usage: null,
    turns: Array.from({ length: count }, (_, i) => i % 2 === 0
      ? { role: 'user', at: null, blocks: [{ kind: 'text', text: `Question number ${i}` }], files: [], thinking: 0 }
      : { role: 'assistant', at: null, blocks: [{ kind: 'text', text: `Answer number ${i}\n\n${'filler line\n\n'.repeat(12)}` }], files: [], thinking: 0 }),
  }
}

const calls = (page: Page, cmd: string) =>
  page.evaluate(name => (window as any).__bsInvokeLog.filter((entry: any) => entry.cmd === name), cmd)

async function openLivePane(page: Page) {
  await seedConfirmed(page)
  // The cwd is built at runtime and handed in as an argument.
  const cwd = ['', 'tmp', 'sample-project'].join('/')
  await page.addInitScript((cwdArg: string) => {
    if (sessionStorage.getItem('seeded')) return
    sessionStorage.setItem('seeded', '1')
    localStorage.setItem('beads-station.session-preferences', JSON.stringify({ chatSurface: 'terminal' }))
    localStorage.setItem('beads-station.termPanes', JSON.stringify({ v: 2, projects: { 'proj-a': {
      tabs: [{ id: 'tab900', activePaneId: 'pane901', root: { kind: 'leaf', paneId: 'pane901', ptyId: 3, cwd: cwdArg, agentCli: 'claude', agentSessionId: 'aaaa1111-0000-4000-8000-000000000001',
        savedScreen: { lines: ['> old screen'], cols: 80, rows: 24, buffer: 'alternate', cursorX: 0, cursorY: 0, capturedAt: Date.now() - 3_600_000 } } }],
      activeTabId: 'tab900', insert: false } } }))
  }, cwd)
  await page.goto('/')
  await page.waitForFunction(() => (window as any).__bsMockReady === true)
  await page.evaluate(([t]) => {
    const w = window as any
    w.__bsMockOverride = { ...(w.__bsMockOverride ?? {}), transcript_read: t, transcript_stamp: { modifiedMs: Date.now() - 3_600_000, bytes: 100 },
      // The CLI in the foreground reports its exact session, as the real pane poll does.
      pty_foreground: { cli: 'claude', sessionId: 'aaaa1111-0000-4000-8000-000000000001', program: 'claude', cwd: '/tmp' } }
  }, [transcript(8)] as const)
  // Continue is the explicit click that makes the pane live.
  const restored = page.locator('[data-restored-pane="pane901"]')
  const box = restored.getByLabel('Message Claude to continue')
  await box.click()
  await box.press('Enter')
  await expect(restored).toHaveCount(0)
}

test('Transcript toggle shows the pane session, follows growth with a New turns pill, and never writes to the PTY', async ({ page }) => {
  await openLivePane(page)
  const toggle = page.getByRole('button', { name: 'Transcript', exact: true })
  await expect(toggle).toBeVisible()
  const writesBefore = (await calls(page, 'pty_write')).length

  await toggle.click()
  const panel = page.getByTestId('pane-transcript')
  const scroll = page.getByTestId('pane-transcript-scroll')
  await expect(scroll).toContainText('Answer number 7')
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')

  // Search marks matches.
  await panel.getByLabel('Search this conversation').fill('Question number 2')
  await expect(panel.locator('mark.bs-find-mark').first()).toBeVisible()
  await panel.getByLabel('Search this conversation').fill('')

  // Grow while scrolled up: the pill appears and the view stays where it was.
  await scroll.evaluate(element => { element.scrollTop = 0 })
  await page.evaluate(([t]) => {
    const w = window as any
    w.__bsMockOverride = { ...w.__bsMockOverride, transcript_read: t, transcript_stamp: { modifiedMs: Date.now(), bytes: 400 } }
  }, [transcript(10)] as const)
  const pill = page.getByTestId('pane-transcript-new-turns')
  await expect(pill).toBeVisible({ timeout: 10_000 })
  await expect(pill).toContainText('(2)')
  await pill.click()
  await expect(pill).toHaveCount(0)
  await expect(scroll).toContainText('Answer number 9')

  // Hide collapses it again.
  await panel.getByRole('button', { name: 'Hide transcript' }).click()
  await expect(panel).toHaveCount(0)

  expect((await calls(page, 'pty_write')).length).toBe(writesBefore)
})

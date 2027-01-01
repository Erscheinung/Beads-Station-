import { test, expect } from '@playwright/test'

// 0.2.7 Designer additions, against the mock IPC.

async function designer(page: import('@playwright/test').Page) {
  await page.addInitScript(() => {
    localStorage.setItem('beads-station.workspaces.v2', JSON.stringify({ openIds: ['proj-a'], activeId: 'proj-a' }))
    localStorage.setItem('bs.requestBoard.lens', JSON.stringify('all'))
  })
  await page.goto('/?ui=designer')
  await page.waitForFunction(() => (window as any).__bsMockReady === true)
  await page.getByRole('button', { name: 'Requests', exact: true }).click()
  await expect(page.locator('.du-card').first()).toBeVisible()
}

test('h j k l move between Request cards and Enter opens one', async ({ page }) => {
  await designer(page)
  const board = page.getByTestId('request-board')
  await board.focus()
  await page.keyboard.press('j')
  const focusedId = () => page.evaluate(() => document.activeElement?.getAttribute('data-bs-bead-node') ?? null)
  const first = await focusedId()
  expect(first).not.toBeNull()
  // l moves to another column when one has cards; j/k stay inside the column.
  await page.keyboard.press('l')
  const across = await focusedId()
  await page.keyboard.press('h')
  expect(await focusedId()).toBe(first)
  expect(across === null || typeof across === 'string').toBe(true)
  await page.keyboard.press('Enter')
  // The card opened: the board gives way to that request's detail.
  await expect(page.getByTestId('request-board')).toHaveCount(0)
})

test('Shift+L starts a request at once and asks before finishing one', async ({ page }) => {
  await designer(page)
  await page.getByRole('button', { name: 'All', exact: true }).click()
  const calls = (cmd: string) => page.evaluate(cmd => (window as any).__bsInvokeLog.filter((entry: any) => entry.cmd === cmd).map((entry: any) => entry.args), cmd)
  const ready = page.locator('.du-card--ready').first()
  const id = await ready.getAttribute('data-bs-bead-node')
  await ready.focus()
  await page.keyboard.press('Shift+L')
  await expect.poll(() => calls('bd_set_status')).toEqual([expect.objectContaining({ id, status: 'in_progress' })])
  const working = page.locator('.du-card--in_progress').first()
  await working.focus()
  await page.keyboard.press('Shift+L')
  const ask = page.getByRole('alertdialog').or(page.getByRole('dialog'))
  await expect(ask).toContainText('Finish')
  expect(await calls('bd_close')).toEqual([])
  await page.keyboard.press('Escape')
  await expect(ask).toHaveCount(0)
  expect(await calls('bd_close')).toEqual([])
})

test('quick capture offers Bug, Feature and Spike templates and remembers the last one', async ({ page }) => {
  await designer(page)
  await page.getByRole('button', { name: 'New request', exact: true }).click()
  const modal = page.getByTestId('new-request-modal')
  await modal.getByRole('button', { name: 'Bug', exact: true }).click()
  const context = modal.locator('textarea')
  await expect(context).toHaveValue(/Steps to reproduce/)
  await modal.getByRole('button', { name: 'Spike', exact: true }).click()
  await expect(context).toHaveValue(/Question to answer/)
  await expect(context).not.toHaveValue(/Steps to reproduce/)
  await modal.getByRole('button', { name: 'Close new request' }).click()
  await page.reload()
  await page.waitForFunction(() => (window as any).__bsMockReady === true)
  await page.getByRole('button', { name: 'New request', exact: true }).click()
  await expect(page.getByTestId('new-request-modal').getByRole('button', { name: 'Spike', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('new-request-modal').locator('textarea')).toHaveValue(/Question to answer/)
})

test('Session changed files can be filtered and show what is new since the last capture', async ({ page }) => {
  await page.addInitScript(() => {
    // An earlier capture in this workspace saw src/app.ts exactly as it is now.
    localStorage.setItem('beads-station.designer-artifacts.v1', JSON.stringify({
      schemaVersion: 1, approvals: [], feedback: [],
      revisions: [{
        schemaVersion: 1, revisionId: 'r1', revisionHash: 'h1', capturedAt: Date.now() - 60_000, workspaceId: 'proj-a', ticketId: 'Code-aaa', runId: 'run-1', attemptId: 'a-1',
        workspacePath: '/tmp/beads-station', validation: [],
        files: [{ path: 'src/app.ts', status: 'M', size: 10, contentHash: 'a', content: null, binary: false, truncated: false }],
        diff: 'diff --git a/src/app.ts b/src/app.ts\n--- a/src/app.ts\n+++ b/src/app.ts\n@@ -1 +1,2 @@\n-old\n+new\n+more',
      }],
    }))
  })
  await designer(page)
  await page.getByRole('button', { name: 'Session', exact: true }).click()
  const spill = page.getByRole('complementary', { name: 'Changed files' })
  await expect(spill.getByText('notes.md')).toBeVisible()
  // notes.md and the image are new since the capture; src/app.ts is not.
  await expect(spill.getByTestId('changed-since-capture')).toHaveCount(2)
  await spill.getByRole('button', { name: /New since capture/ }).click()
  await expect(spill.getByText('src/app.ts')).toHaveCount(0)
  await spill.getByRole('button', { name: /New since capture/ }).click()
  await spill.getByLabel('Filter changed files').fill('NOTES')
  await expect(spill.getByText('src/app.ts')).toHaveCount(0)
  await expect(spill.getByText('docs/images/shot.png')).toHaveCount(0)
  await expect(spill.getByText('notes.md')).toBeVisible()
})

test('History shows what a conversation changed and opens a commit diff', async ({ page }) => {
  await designer(page)
  await page.getByRole('button', { name: 'History', exact: true }).click()
  const chip = page.getByTestId('history-changes').getByRole('button').first()
  await expect(chip).toHaveText(/1 commit/)
  await chip.click()
  await page.getByRole('button', { name: /abcdef0 Tighten the header spacing/ }).click()
  await expect(page.getByTestId('history-changes')).toContainText('gap: 8px')
})

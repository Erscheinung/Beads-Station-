import { test, expect, seedConfirmed, emit } from './helpers'
import type { Page } from '@playwright/test'

// 0.2.7: what needs you shows in the Terminal top bar and at the top of Cmd+K.
// Mock IPC only; the packaged WKWebView pass is in HANDS-ON-0.2.7.md.

test.beforeEach(async ({ page }) => {
  await seedConfirmed(page)
  await page.goto('/')
  await expect(page.locator('[data-terminal-phase="running"]')).toHaveCount(1)
})

const spawns = (page: Page) => page.evaluate(() => (window as any).__bsInvokeLog.filter((e: any) => e.cmd === 'pty_spawn').map((e: any) => String(e.args.eventKey)))

async function waitingPane(page: Page) {
  await page.getByRole('button', { name: 'Split right', exact: true }).click()
  await expect.poll(async () => (await spawns(page)).length).toBe(2)
  const [first] = await spawns(page)
  await emit(page, `pty_data:${first}`, { id: 1, data: '\u001b]777;notify;Claude Code;Waiting for your input\u0007' })
}

// The mock backend reports one open human gate ("Gate: human"), so the count starts at 1.
test('the top bar counts what needs your eye, and its inbox jumps there', async ({ page }) => {
  const chip = page.getByTestId('topbar-needs-you')
  await expect(chip).toHaveText(/1/)
  await waitingPane(page)
  await expect(chip).toHaveText(/2/)
  await chip.click()
  const inbox = page.getByRole('dialog', { name: 'Needs you' })
  const row = inbox.getByRole('button', { name: /Waiting for your input/ })
  await expect(row).toBeVisible()
  // toBeVisible ignores clipping by an ancestor; check the row is really on top at its centre.
  const onTop = await row.evaluate(el => { const r = el.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!hit && el.contains(hit) })
  expect(onTop).toBe(true)
  await row.click()
  // Going there attends the pane, so only the gate is left.
  await expect(chip).toHaveText(/1/)
  // A gate opens the Designer.
  await chip.click()
  await inbox.getByRole('button', { name: /Gate: human/ }).click()
  await expect(page.locator('.bs-designer')).toBeVisible()
  await expect(chip).toHaveCount(0)
})

test('Cmd+K lists what needs you first, above commands', async ({ page }) => {
  await waitingPane(page)
  await page.keyboard.press('Meta+k')
  await expect(page.locator('[cmdk-group-heading]').first()).toHaveText('Needs you')
  // Typing words a command also matches ("Start Claude chat") still keeps the waiting pane first.
  await page.locator('.bs-palette [cmdk-input]').fill('Claude Code')
  await expect(page.locator('[cmdk-item]').first()).toContainText('Waiting for your input')
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('topbar-needs-you')).toHaveText(/1/)
})

test('a Request opens a plain shell split in its folder, labelled with the ticket id, and types nothing', async ({ page }) => {
  await page.goto('/?ui=designer')
  await page.waitForFunction(() => (window as any).__bsMockReady === true)
  await page.getByRole('button', { name: 'Bead map', exact: true }).click()
  const node = page.locator('[data-bs-bead-node][data-bs-bead-state="ready"]').first()
  const ticket = await node.getAttribute('data-bs-bead-node')
  await node.dblclick()
  await expect(page.getByTestId('designer-ticket-run')).toBeVisible()
  const before = await page.evaluate(() => (window as any).__bsInvokeLog.filter((e: any) => e.cmd === 'pty_write').length)
  await page.getByTestId('open-ticket-terminal').click()
  const label = page.getByTestId('pane-ticket')
  await expect(label).toBeVisible()
  if (ticket) await expect(label).toHaveText(ticket)
  // A shell only: nothing was typed into any terminal.
  await page.waitForTimeout(300)
  expect(await page.evaluate(() => (window as any).__bsInvokeLog.filter((e: any) => e.cmd === 'pty_write').length)).toBe(before)
})

import { test, expect, seedConfirmed, invokeLog, emit } from './helpers'
import type { Page } from '@playwright/test'

// The Board for someone who has never kept a ticket, and handing work to an agent.
const NOTES = [
  { path: 'src/pay.ts', line: 84, kind: 'FIXME', text: 'totals round twice' },
  { path: 'src/cart.ts', line: 12, kind: 'TODO', text: 'handle expired cards' },
]
const ticket = (id: string, title: string, over: object = {}) => ({ id, title, status: 'open', priority: 2, issue_type: 'task', description: null, assignee: null, created_at: '2026-09-01T00:00:00Z', updated_at: new Date().toISOString(), closed_at: null, labels: null, dependencies: [], ...over })

async function open(page: Page, snapshot: object) {
  await page.setViewportSize({ width: 1440, height: 1000 })
  await seedConfirmed(page)
  await page.addInitScript(override => { (window as any).__bsMockOverride = override }, { bd_snapshot: snapshot, code_notes: NOTES })
  await page.goto('/')
  await expect(page.locator('[data-terminal-phase="running"]')).toHaveCount(1)
  await page.getByLabel('Beads view', { exact: true }).selectOption('board')
  await expect(page.getByLabel('What should get done?', { exact: true })).toBeVisible()
}
const count = async (page: Page, cmd: string) => (await invokeLog(page)).filter(entry => entry.cmd === cmd).length
/** What was typed into the newest shell, once it has shown its prompt. */
async function typedIntoNewest(page: Page) {
  const spawns = (await invokeLog(page)).filter(entry => entry.cmd === 'pty_spawn')
  await emit(page, `pty_data:${(spawns.at(-1)!.args as any).eventKey}`, { id: spawns.length, data: '$ ' })
  await expect.poll(() => count(page, 'pty_write')).toBeGreaterThan(0)
  return (await invokeLog(page)).filter(entry => entry.cmd === 'pty_write').map(entry => (entry.args as any).data).join('')
}

test('a folder without tickets offers its notes, starts one on a click, and makes no list unasked', async ({ page }) => {
  await open(page, { ready: [], all: [], no_db: true })
  const notes = page.getByRole('region', { name: 'Notes left in the code' })
  await expect(notes.getByRole('listitem')).toHaveCount(2)
  await expect(page.getByRole('toolbar', { name: 'Board controls' })).toHaveCount(0)
  await expect(page.getByText('Nothing starts by itself')).toHaveCount(0)
  expect(await count(page, 'pty_spawn')).toBe(1)

  await notes.getByRole('button', { name: 'Give to Claude' }).first().dblclick()
  await expect(page.getByRole('region', { name: 'Agents' })).toContainText('totals round twice')
  await expect(notes.getByRole('listitem')).toHaveCount(1)
  await expect.poll(() => count(page, 'pty_spawn')).toBe(2)
  const typed = await typedIntoNewest(page)
  expect(typed).toContain('Look at src/pay.ts line 84.')
  expect(typed.match(/Look at/g)).toHaveLength(1)
  expect(await count(page, 'bd_create')).toBe(0)
  expect(await count(page, 'bd_initialize')).toBe(0)
})

test('the first save asks before it makes a folder, and a refused one keeps the words', async ({ page }) => {
  await open(page, { ready: [], all: [], no_db: true })
  const box = page.getByLabel('What should get done?', { exact: true })
  await box.fill('Write the welcome email')
  await box.press('Enter')
  const ask = page.getByRole('alertdialog', { name: 'Create a list in this folder?' })
  await expect(ask).toContainText('.beads')
  expect(await count(page, 'bd_initialize')).toBe(0)
  await ask.getByRole('button', { name: 'Cancel' }).click()
  await expect(box).toHaveValue('Write the welcome email')
  await box.press('Enter')
  await ask.getByRole('button', { name: 'Create and save' }).click()
  await expect.poll(async () => (await invokeLog(page)).filter(entry => ['bd_initialize', 'bd_create'].includes(entry.cmd)).map(entry => entry.cmd)).toEqual(['bd_initialize', 'bd_create'])
  await expect(box).toHaveValue('')
  expect(await count(page, 'pty_spawn')).toBe(1)
})

test('a ticket goes to an agent once, the card leads back to its pane, and one click reads a ticket', async ({ page }) => {
  const ready = [ticket('T-1', 'Pay with a saved card', { description: 'Show **saved cards** first.' })]
  await open(page, { ready, all: [...ready, ticket('T-2', 'Show delivery dates', { dependencies: [{ issue_id: 'T-2', depends_on_id: 'T-1', type: 'blocks' }] })], no_db: false })
  // With tickets below, the notes take one line.
  await expect(page.getByRole('region', { name: 'Notes left in the code' }).getByRole('listitem')).toHaveCount(0)

  const card = page.locator('[data-card-id="T-1"]')
  await card.locator('.bs-card-title').click()
  const reader = page.getByRole('complementary', { name: 'Ticket T-1' })
  await expect(reader.locator('strong')).toHaveText('saved cards')
  await expect(reader).toContainText('Finishing this frees')
  // A blocked ticket is not offered to an agent.
  await page.keyboard.press('l')
  await expect(page.getByRole('complementary', { name: 'Ticket T-2' })).toContainText('Waiting for')
  await expect(page.getByRole('complementary', { name: 'Ticket T-2' }).getByRole('button', { name: /Give to/ })).toHaveCount(0)
  await page.keyboard.press('h')
  await reader.getByRole('button', { name: 'Give to Claude' }).dblclick()

  await expect.poll(() => count(page, 'pty_spawn')).toBe(2)
  expect(await count(page, 'bd_claim')).toBe(1)
  expect(await typedIntoNewest(page)).toContain('Work on ticket T-1')
  await expect(page.getByRole('region', { name: 'Agents' }).getByRole('listitem')).toHaveCount(1)
  await page.keyboard.press('Escape')
  await card.getByRole('button', { name: /go to the pane for T-1/ }).click()
  expect(await count(page, 'pty_spawn')).toBe(2)
})

test('a ticket that cannot be claimed starts nothing and says why', async ({ page }) => {
  const ready = [ticket('T-1', 'Pay with a saved card')]
  await open(page, { ready, all: ready, no_db: false })
  await page.evaluate(() => { const w = window as any; w.__bsMockOverride = { ...w.__bsMockOverride, bd_claim: () => { throw new Error('already claimed by sam') } } })
  await page.getByRole('region', { name: 'Next up' }).getByRole('button', { name: 'Give T-1 to Claude' }).click()
  await expect(page.getByRole('status')).toContainText(['Not started'])
  expect(await count(page, 'pty_spawn')).toBe(1)
})

test('a task keeps its workspace when you switch while its ticket is still being saved', async ({ page }) => {
  await open(page, { ready: [], all: [ticket('alpha-1', 'Another ticket')], no_db: false })
  // Saving takes a while here, as it does with a real ticket list.
  await page.evaluate(() => {
    const internals = (window as any).__TAURI_INTERNALS__
    const invoke = internals.invoke.bind(internals)
    internals.invoke = async (cmd: string, ...rest: unknown[]) => { if (cmd === 'bd_create') await new Promise(done => setTimeout(done, 1200)); return invoke(cmd, ...rest) }
  })
  await page.getByLabel('What should get done?', { exact: true }).fill('Round the total once')
  await page.getByRole('button', { name: 'Give to Claude', exact: true }).first().click()
  await page.locator('[data-workspace-tab]').nth(1).click()
  await expect(page.getByText('It starts when you go back to it')).toBeVisible()
  expect((await invokeLog(page)).filter(entry => entry.cmd === 'pty_write')).toEqual([])
  await page.locator('[data-workspace-tab]').first().click()
  await expect(page.getByRole('region', { name: 'Agents' })).toContainText('Round the total once')
})

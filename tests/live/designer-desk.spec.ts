import { test, expect } from '@playwright/test'

// Code-05b — Designer Desk: History reads agent sessions without starting
// anything, Resume is an explicit click, and the Shelf types without submitting.

async function openDesigner(page: import('@playwright/test').Page) {
  await page.addInitScript(() => {
    localStorage.setItem('beads-station.workspaces.v2', JSON.stringify({ openIds: ['proj-a'], activeId: 'proj-a' }))
  })
  await page.goto('/?ui=designer')
  await page.waitForFunction(() => (window as any).__bsMockReady === true)
}

const calls = (page: import('@playwright/test').Page, cmd: string) =>
  page.evaluate(name => (window as any).__bsInvokeLog.filter((entry: any) => entry.cmd === name), cmd)

test('History shows a formatted conversation without starting or resuming anything', async ({ page }) => {
  await openDesigner(page)
  await page.getByRole('button', { name: 'History', exact: true }).click()
  const history = page.getByTestId('designer-history')
  await expect(history.getByRole('button', { name: /Fix the header spacing/ })).toBeVisible()
  await history.getByRole('button', { name: /Fix the header spacing/ }).click()

  await expect(history.locator('[data-role="assistant"] .bs-md strong')).toHaveText('header')
  await expect(page.getByTestId('history-usage')).toContainText('1.5M cached')
  await history.getByText('Edit', { exact: true }).click()
  await expect(history.getByText('updated')).toBeVisible()

  await history.getByLabel('Search this conversation').fill('nothing like this')
  await expect(history.getByText('No turn matches that search.')).toBeVisible()

  expect((await calls(page, 'pty_spawn')).length).toBe(0)
})

test('Resume in Session starts a terminal only after the click', async ({ page }) => {
  await openDesigner(page)
  await page.getByRole('button', { name: 'History', exact: true }).click()
  await page.getByRole('button', { name: /Fix the header spacing/ }).click()
  expect((await calls(page, 'pty_spawn')).length).toBe(0)

  await page.getByRole('button', { name: 'Resume in Session', exact: true }).click()
  await expect(page.locator('[data-terminal-pane="designer:proj-a"]')).toBeVisible()
  await expect.poll(async () => (await calls(page, 'pty_spawn')).length).toBe(1)
  // The resume command itself is typed once the shell prints a prompt, which the mock shell never does;
  // its text is pinned in deskLogic.test.ts and the typed step is on the native hands-on list.
})

test('the Shelf classifies input, pins from History, and types without pressing Enter', async ({ page }) => {
  await openDesigner(page)
  await page.getByRole('button', { name: 'History', exact: true }).click()
  await page.getByRole('button', { name: /Fix the header spacing/ }).click()
  await page.getByRole('button', { name: 'Pin this answer' }).last().click()

  await page.getByRole('button', { name: 'Pinned', exact: true }).click()
  const shelf = page.getByTestId('designer-shelf')
  await expect(shelf.getByText('I tightened the **header** padding.')).toBeVisible()
  await shelf.getByLabel('Add something to pin').fill('~/Documents/nAI/Plan.md')
  await shelf.getByRole('button', { name: 'Pin it', exact: true }).click()
  await expect(shelf.getByText('Note', { exact: true })).toBeVisible()
  // No session yet: nowhere to type.
  await expect(shelf.getByRole('button', { name: 'No running session to send to' })).toBeDisabled()

  await page.getByRole('button', { name: 'Session', exact: true }).click()
  await page.getByRole('button', { name: 'Plain shell', exact: true }).click()
  await expect.poll(async () => (await calls(page, 'pty_spawn')).length).toBe(1)
  await page.getByRole('button', { name: 'Pinned', exact: true }).click()
  await page.getByRole('button', { name: /^Type 2 into designer session$/ }).click()
  await expect(page.getByRole('status')).toContainText('Nothing was submitted.')
  // xterm turns pasted line breaks into \r; what must be absent is a final Enter.
  const data = (await calls(page, 'pty_write')).map((entry: any) => String(entry.args.data)).join('')
  expect(data).toContain('Plan.md')
  expect(data.endsWith('\r')).toBe(false)
})

test('the meter shows Codex windows against an even pace and does not start anything', async ({ page }) => {
  await openDesigner(page)
  await page.getByRole('button', { name: 'History', exact: true }).click()
  const meter = page.getByTestId('history-meter')
  await expect(meter.getByText('Codex 5-hour')).toBeVisible()
  await expect(meter.getByText('85%')).toBeVisible()
  await expect(meter.getByText(/ahead of even pace/)).toBeVisible()
  await expect(meter.getByText('Codex Weekly')).toBeVisible()
  await expect(meter.getByText('Claude output, 7 days')).toBeVisible()
  expect((await calls(page, 'pty_spawn')).length).toBe(0)
})

test('a ticket lists the sessions that worked it and opens one in History', async ({ page }) => {
  await openDesigner(page)
  await page.getByRole('button', { name: 'Bead map', exact: true }).click()
  await page.locator('[data-bs-bead-node][data-bs-bead-state="ready"]').first().dblclick()
  const sessions = page.getByTestId('ticket-sessions')
  await expect(sessions).toContainText('Sessions on this ticket')
  await expect(sessions.getByRole('button')).toHaveCount(1)
  await sessions.getByRole('button').click()
  await expect(page.getByTestId('designer-history').locator('[data-role="assistant"] .bs-md strong')).toHaveText('header')
  expect((await calls(page, 'pty_spawn')).length).toBe(0)
})

test('Pinned keeps dropped links as references and renders the vault read-only', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('beads-station.session-preferences', JSON.stringify({ obsidianVaultPath: '~/Vault' }))
  })
  await openDesigner(page)
  await page.getByRole('button', { name: 'Pinned', exact: true }).click()
  const shelf = page.getByTestId('designer-shelf')
  await shelf.evaluate(element => {
    const data = new DataTransfer()
    data.setData('text/uri-list', 'https://example.com/spec')
    element.dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }))
  })
  await expect(shelf.getByText('Link', { exact: true })).toBeVisible()
  await expect(shelf.getByText('example.com/spec')).toBeVisible()

  const vault = page.getByTestId('pinned-vault')
  await vault.getByRole('button', { name: /Monday/ }).click()
  const note = page.getByTestId('vault-note')
  await expect(note.getByRole('heading', { name: 'Plan' })).toBeVisible()
  await expect(note.locator('input[type="checkbox"]')).toHaveCount(2)
  await expect(note.locator('table td').first()).toHaveText('1')
  await expect(note.locator('pre code')).toContainText('const a = 1')
  await expect(note).not.toContainText('tags:')
  await expect(note).toContainText('See Ideas and')
  expect((await calls(page, 'vault_read')).length).toBe(1)
  expect((await calls(page, 'pty_spawn')).length).toBe(0)
})

test('the Session changes list shows an image as a binary file, not an error', async ({ page }) => {
  await openDesigner(page)
  await page.getByRole('button', { name: 'Session', exact: true }).click()
  const row = page.getByTestId('binary-file')
  await expect(row).toHaveText('binary file · 20 KB')
  await expect(page.getByRole('alert')).toHaveCount(0)
})

// Code-d2o.5 — a conversation can be linked to a ticket by hand, and pins reorder by drag.
test('History links a conversation to a ticket by hand', async ({ page }) => {
  await openDesigner(page)
  await page.getByRole('button', { name: 'History', exact: true }).click()
  const history = page.getByTestId('designer-history')
  await history.getByRole('button', { name: /Fix the header spacing/ }).click()
  const link = page.getByTestId('history-link-ticket')
  await link.getByRole('button', { name: 'Link to ticket' }).click()
  await link.getByLabel('Ticket id').fill('not a ticket')
  await expect(link.getByRole('button', { name: 'Link', exact: true })).toBeDisabled()
  await link.getByLabel('Ticket id').fill('Code-99')
  await link.getByRole('button', { name: 'Link', exact: true }).click()
  await expect(link).toContainText('↔ Code-99')
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('beads-station.ticket-links.v1') || '{}'))
  expect(stored['proj-a']['Code-99'][0].source).toBe('manual')
  expect((await calls(page, 'pty_spawn')).length).toBe(0)
})

test('Pinned items reorder by dragging their handle and keep the order', async ({ page }) => {
  await page.addInitScript(() => {
    const item = (id: string, label: string) => ({ id, kind: 'note', value: label, label, addedAt: Date.now() })
    localStorage.setItem('bs.shelf.proj-a', JSON.stringify([item('a', 'First pin'), item('b', 'Second pin'), item('c', 'Third pin')]))
  })
  await openDesigner(page)
  await page.getByRole('button', { name: 'Pinned', exact: true }).click()
  const shelf = page.getByTestId('designer-shelf')
  const labels = () => shelf.locator('li[data-pin-id]').evaluateAll(rows => rows.map(row => row.getAttribute('data-pin-id')))
  expect(await labels()).toEqual(['a', 'b', 'c'])
  const grip = await shelf.getByLabel('Drag to reorder Third pin').boundingBox()
  const target = await shelf.locator('li[data-pin-id="a"]').boundingBox()
  await page.mouse.move(grip!.x + grip!.width / 2, grip!.y + grip!.height / 2)
  await page.mouse.down()
  await page.mouse.move(target!.x + 200, target!.y + target!.height / 2, { steps: 8 })
  await page.mouse.up()
  await expect.poll(labels).toEqual(['c', 'a', 'b'])
  expect(JSON.parse(await page.evaluate(() => localStorage.getItem('bs.shelf.proj-a') || '[]')).map((item: any) => item.id)).toEqual(['c', 'a', 'b'])
  await expect(shelf.getByText('survive restarts')).toBeVisible()
})

// Code-d2o.6 — search every session in every folder, open one in History.
test('Search all sessions finds a conversation by its words and opens it in History', async ({ page }) => {
  await openDesigner(page)
  await page.getByRole('button', { name: 'History', exact: true }).click()
  await page.getByTestId('designer-history').getByRole('button', { name: /Fix the header spacing/ }).click()
  await page.getByRole('button', { name: 'Search all', exact: true }).click()
  const dialog = page.getByTestId('session-search')
  await expect(dialog).toBeVisible()
  await dialog.getByLabel('Search all sessions').fill('header')
  await expect(dialog.getByTestId('session-search-hit')).toHaveCount(1)
  await expect(dialog.locator('mark').first()).toHaveText('header')
  await dialog.getByTestId('session-search-hit').click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByTestId('designer-history').locator('[data-role="assistant"] .bs-md strong')).toHaveText('header')
  expect((await calls(page, 'pty_spawn')).length).toBe(0)
})

// Code-d2o.6 — a ticket gets its own worktree only after a confirm, then opens it.
test('a ticket creates its own git worktree after one confirm and opens it as a workspace', async ({ page }) => {
  await openDesigner(page)
  await page.getByRole('button', { name: 'Bead map', exact: true }).click()
  await page.locator('[data-bs-bead-node][data-bs-bead-state="ready"]').first().dblclick()
  const tree = page.getByTestId('ticket-worktree')
  await tree.getByRole('button', { name: 'New worktree' }).click()
  expect((await calls(page, 'worktree_create')).length).toBe(0)
  await tree.getByRole('button', { name: 'Create worktree' }).click()
  await expect.poll(async () => (await calls(page, 'projects_open')).map((c: any) => c.args.path).join()).toContain('-worktrees/')
  // The new worktree is now the active workspace, so this ticket page has gone with the old one.
  expect((await calls(page, 'pty_spawn')).length).toBe(0)
})

// Code-d2o.7 — paper look, a left column that earns its width, a foldable right column.
test('the Designer paper look, usage card and right rail', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('beads-station.ui-customization.v1', JSON.stringify({ interfaceScale: 100, density: 'comfortable', designerLook: 'paper' }))
  })
  await openDesigner(page)
  // The Desk folds both side columns; Requests shows them.
  await page.getByRole('button', { name: 'Requests', exact: true }).click()
  const root = page.locator('.bs-designer')
  await expect.poll(() => root.evaluate(el => getComputedStyle(el).getPropertyValue('--bs-bg').trim())).toBe('#f9f5ee')
  await expect.poll(() => root.evaluate(el => getComputedStyle(el).color)).toBe('rgb(53, 50, 46)')
  await expect(page.getByTestId('designer-usage-card')).toContainText('USAGE')
  await page.getByRole('button', { name: 'Fold the gates and agents panel' }).click()
  await expect(page.getByTestId('designer-right-rail')).toBeVisible()
  await page.reload()
  await page.waitForFunction(() => (window as any).__bsMockReady === true)
  await expect(page.getByTestId('designer-right-rail')).toBeVisible()
  await page.getByRole('button', { name: 'Show gates and agents' }).click()
  await expect(page.getByTestId('designer-right-rail')).toHaveCount(0)
  await page.getByRole('button', { name: 'History', exact: true }).click()
  await expect(page.getByTestId('history-scroll')).toHaveClass(/bs-conv-reading/)
})

// Code-d2o.8 — the Session lists prompts with what each changed; Erase always asks first.
test('Session prompt snapshots show what each prompt changed and erase only after a confirm', async ({ page }) => {
  await openDesigner(page)
  await page.getByRole('button', { name: 'Session', exact: true }).click()
  const timeline = page.getByTestId('snapshot-timeline')
  await expect(timeline.getByTestId('snapshot-row')).toHaveCount(2)
  await expect(timeline.getByTestId('snapshot-row').first()).toContainText('Now add a footer')
  await expect(timeline.getByTestId('snapshot-row').nth(1)).toContainText('1 file: Header.tsx')
  await timeline.getByTestId('snapshot-row').nth(1).getByRole('button', { name: 'Erase' }).click()
  expect((await calls(page, 'snapshot_erase')).length).toBe(0)
  await page.getByRole('dialog').getByRole('button', { name: /Erase|Confirm|Continue|OK/i }).first().click()
  await expect.poll(async () => (await calls(page, 'snapshot_erase')).length).toBe(1)
  await expect(timeline.getByRole('status')).toContainText('1 file restored')
  expect((await calls(page, 'pty_spawn')).length).toBe(0)
})

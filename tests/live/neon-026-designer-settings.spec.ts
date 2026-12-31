import { test, expect, seedConfirmed } from './helpers'

async function openDesigner(page: import('@playwright/test').Page) {
  await page.addInitScript(() => {
    localStorage.setItem('beads-station.workspaces.v2', JSON.stringify({ openIds: ['proj-a'], activeId: 'proj-a' }))
  })
  await page.goto('/?ui=designer')
  await page.waitForFunction(() => (window as any).__bsMockReady === true)
  await page.getByRole('button', { name: 'Requests', exact: true }).click()
}

test('Needs Your Eye shows open gates and auto-collapsing rail shows live badge on wide views', async ({ page }) => {
  await openDesigner(page)

  // Requests view keeps right rail open by default
  await expect(page.getByTestId('gate-cockpit')).toBeVisible()
  const inbox = page.getByTestId('designer-needs-eye')
  await expect(inbox).toBeVisible()
  await expect(page.getByTestId('designer-needs-eye-count')).toHaveText('1')

  // Switching to Session auto-collapses the right rail and shows live gate badge
  await page.getByRole('button', { name: 'Session', exact: true }).click()
  await expect(page.getByTestId('designer-right-rail')).toBeVisible()
  await expect(page.getByTestId('designer-rail-badge')).toHaveText('1')

  // Clicking the gate item in Needs Your Eye unfolds the right rail
  await inbox.getByRole('button').first().click()
  await expect(page.getByTestId('gate-cockpit')).toBeVisible()
})

test('Session supports Gemini, Unified/Split diff toggle, and image changes open in Peek, without launching on mount', async ({ page }) => {
  await openDesigner(page)
  await page.getByRole('button', { name: 'Session', exact: true }).click()

  const session = page.getByTestId('designer-session')
  await expect(session.getByRole('button', { name: 'Start Gemini', exact: true })).toBeVisible()

  // Expand code diff and toggle Unified <-> Split
  await session.getByRole('button', { name: /src\/app\.ts/ }).click()
  const viewer = session.getByTestId('diff-viewer')
  await expect(viewer).toHaveAttribute('data-mode', 'unified')
  await viewer.getByRole('button', { name: 'Split', exact: true }).click()
  await expect(viewer).toHaveAttribute('data-mode', 'split')

  // Pin file action adds to shelf without error
  await viewer.getByRole('button', { name: 'Pin file', exact: true }).click()
  await expect(viewer.getByRole('button', { name: 'Pinned', exact: true })).toBeVisible()

  // A changed image opens in Peek (the real image), not as a text diff
  await session.getByRole('button', { name: /docs\/images\/shot\.png/ }).click()
  await expect(page.getByTestId('media-peek')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('media-peek')).toHaveCount(0)

  // Nothing started automatically
  const spawned = await page.evaluate(() => (window as any).__bsInvokeLog.filter((e: any) => e.cmd === 'pty_spawn').length)
  expect(spawned).toBe(0)
})

test('Quick-capture New Request modal opens via Mod+Shift+N from Terminal and creates a bead', async ({ page }) => {
  await seedConfirmed(page)
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Start Claude chat', exact: true })).toBeVisible()

  await page.keyboard.press('Meta+Shift+N')
  const modal = page.getByTestId('new-request-modal')
  await expect(modal).toBeVisible()

  await modal.getByPlaceholder('What outcome do you need?').fill('Improve empty states')
  await modal.getByLabel('Priority', { exact: true }).selectOption('1')
  await modal.getByRole('button', { name: 'Save & open in Session', exact: true }).click()

  await expect(modal).toBeHidden()
  await expect(page.getByTestId('designer-session-ticket')).toBeVisible()

  // Opening in Session must not start a PTY automatically
  const createCall = await page.evaluate(() => (window as any).__bsInvokeLog.find((e: any) => e.cmd === 'bd_create'))
  expect(createCall?.args?.title).toBe('Improve empty states')
  expect(createCall?.args?.priority).toBe('1')
})

test('Settings live search filters rows, groups categories, and resets a section', async ({ page }) => {
  await seedConfirmed(page)
  await page.goto('/')
  await page.getByTitle('Open settings', { exact: true }).click()

  // Grouped left nav renders category groups
  await expect(page.getByRole('group', { name: 'Workspace' })).toBeVisible()
  await expect(page.getByRole('group', { name: 'Agents & Tools' })).toBeVisible()

  // Live search from General jumps straight to the section that has the match
  await page.getByLabel('Search settings', { exact: true }).fill('scrollback')

  // Inside Terminal, only the matching Scrollback lines control is visible
  await expect(page.getByLabel('Scrollback lines', { exact: true })).toBeVisible()
  await expect(page.getByLabel('Cursor shape', { exact: true })).toHaveCount(0)

  // Clear search restores all rows and Reset this section resets Terminal
  await page.getByRole('button', { name: 'Clear settings search', exact: true }).click()
  await expect(page.getByLabel('Cursor shape', { exact: true })).toBeVisible()
  await page.getByLabel('Font size', { exact: true }).fill('18')
  await page.getByTestId('settings-reset-section').click()
  await expect(page.getByLabel('Font size', { exact: true })).toHaveValue('13')
})

test('searching Settings jumps to the first section that has a match', async ({ page }) => {
  await seedConfirmed(page)
  await page.goto('/')
  await expect(page.locator('[data-terminal-phase="running"]')).toHaveCount(1)
  await page.keyboard.press('Meta+,')
  await page.getByLabel('Search settings', { exact: true }).fill('cat')
  await expect(page.getByLabel('Walking cat')).toBeVisible()
})

test('0.2.7: clicking another section keeps the settings search', async ({ page }) => {
  await seedConfirmed(page)
  await page.goto('/')
  await page.getByTitle('Open settings', { exact: true }).click()
  const search = page.getByLabel('Search settings', { exact: true })
  await search.fill('notification')
  const nav = page.getByRole('navigation', { name: 'Settings categories' })
  const other = nav.getByRole('group').getByRole('button').filter({ hasNotText: /^Notifications$/ }).first()
  if (await other.count()) await other.click()
  await expect(search).toHaveValue('notification')
  await page.getByRole('button', { name: 'Clear settings search', exact: true }).click()
  await expect(search).toHaveValue('')
})

test('0.2.7: settings changed from the default get a dot, and Changed only hides the rest', async ({ page }) => {
  await seedConfirmed(page)
  await page.goto('/')
  await page.getByTitle('Open settings', { exact: true }).click()
  await page.getByRole('navigation', { name: 'Settings categories' }).getByRole('button', { name: 'Terminal', exact: true }).click()
  const fontRow = page.locator('.bs-settings__row', { has: page.getByLabel('Font size', { exact: true }) })
  await expect(fontRow).not.toHaveAttribute('data-changed', 'true')
  await page.getByLabel('Font size', { exact: true }).fill('18')
  await expect(fontRow).toHaveAttribute('data-changed', 'true')
  await page.getByTestId('settings-changed-only').click()
  await expect(page.getByLabel('Cursor shape', { exact: true })).toBeHidden()
  await expect(page.getByLabel('Font size', { exact: true })).toBeVisible()
  await expect(page.getByTestId('settings-changed-empty')).toHaveCount(0)
  // A section with nothing changed says so instead of showing an empty page.
  await page.getByRole('navigation', { name: 'Settings categories' }).getByRole('button', { name: 'Todoist', exact: true }).click()
  await expect(page.getByTestId('settings-changed-empty')).toContainText('Nothing in Todoist differs from the default')
  await page.getByTestId('settings-changed-only').click()
  await expect(page.getByTestId('settings-changed-empty')).toHaveCount(0)
  await page.getByRole('navigation', { name: 'Settings categories' }).getByRole('button', { name: 'Terminal', exact: true }).click()
  await expect(page.getByLabel('Cursor shape', { exact: true })).toBeVisible()
})

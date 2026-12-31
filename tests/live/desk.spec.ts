import type { Page } from '@playwright/test'
import { expect, invokeLog, seedConfirmed, test } from './helpers'

async function openDesk(page: Page, empty = false) {
  await seedConfirmed(page)
  await page.addInitScript(empty => {
    const yesterday = new Date()
    yesterday.setDate(yesterday.getDate() - 1)
    yesterday.setHours(12, 0, 0, 0)
    localStorage.setItem('beads-station.workspaces.v2', JSON.stringify({ openIds: ['proj-a'], activeId: 'proj-a' }))
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true, value: { writeText: async (text: string) => { sessionStorage.setItem('desk-copy', text) } },
    })
    Object.assign(window, { __bsMockOverride: {
      projects_list: [{ id: 'proj-a', name: 'Sample', path: '/tmp/beads-station', hasGit: !empty, hasBeads: false, claudeSessionId: '' }],
      bd_snapshot: { ready: [], all: [], no_db: true },
      bd_gate_list: [],
      transcripts_list: empty ? [] : [
        { id: 'bbbb2222-0000-4000-8000-000000000002', provider: 'codex', title: 'Dark mode', firstPrompt: 'Dark mode', modifiedMs: Date.now(), bytes: 900 },
        { id: 'aaaa1111-0000-4000-8000-000000000001', provider: 'claude', title: 'Fix the header spacing', firstPrompt: 'Fix the header spacing', modifiedMs: yesterday.getTime(), bytes: 1200 },
      ],
      ...(empty ? { artifact_preview: null, bd_git_branch: '(no-git)' } : {}),
    } })
  }, empty)
  await page.goto('/?ui=designer')
  const desk = page.getByTestId('designer-desk')
  await expect(desk.getByRole('heading', { name: 'Sample' })).toBeVisible()
  return desk
}

async function expectNoStart(page: Page) {
  const commands = (await invokeLog(page)).map(entry => entry.cmd)
  expect(commands.filter(cmd => /^(pty_spawn|pty_write|native_run_start|claude_start|codex_start|bd_initialize)$/.test(cmd))).toEqual([])
}

test('read yesterday and prepare an unsent change request without tickets', async ({ page }) => {
  const desk = await openDesk(page)
  await expect(page.getByTestId('designer-right-rail')).toBeVisible()
  await expect(desk.getByRole('button', { name: 'Track work here with Beads' })).toBeVisible()
  const read = desk.getByRole('article', { name: 'Fix the header spacing' }).getByRole('button', { name: 'Read', exact: true })
  await desk.getByRole('article', { name: 'Dark mode' }).getByRole('button', { name: 'Read', exact: true }).press('ArrowRight')
  await expect(read).toBeFocused()
  await read.press('Enter')
  const reader = page.getByTestId('designer-history').getByRole('region', { name: 'Conversation' })
  await expect(reader.getByRole('heading', { name: 'Fix the header spacing' })).toBeVisible()
  await expect(reader.locator('[data-role="assistant"] .bs-md strong')).toHaveText('header')
  await page.getByRole('button', { name: 'Desk', exact: true }).click()
  await desk.getByRole('button', { name: /src\/app.ts/ }).click()
  await expect(desk.getByTestId('diff-viewer')).toContainText('+more')
  await desk.getByLabel('Change request scope').selectOption({ index: 1 })
  await desk.getByRole('button', { name: 'Ask for a change' }).click()
  await desk.getByLabel('Requested change').fill('Keep the old spacing')
  await desk.getByRole('button', { name: 'Open draft in Session' }).click()
  const text = 'In src/app.ts, around lines 1-2: Keep the old spacing'
  await expect(page.getByTestId('designer-session')).toContainText('not started')
  const draft = page.getByRole('region', { name: 'Session draft' })
  await expect(draft).toContainText(text)
  await expect(draft).toContainText('Copied and pinned.')
  expect(await page.evaluate(() => sessionStorage.getItem('desk-copy'))).toBe(text)
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('bs.shelf.proj-a') ?? '[]')[0]?.value)).toBe(text)
  await expectNoStart(page)
  await page.getByTestId('designer-session').getByRole('button', { name: 'Start Claude Code', exact: true }).click()
  await expect.poll(async () => (await invokeLog(page)).filter(entry => entry.cmd === 'pty_spawn').length).toBe(1)
})

test('a folder without git, history or Beads offers three ways to begin', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 800 })
  const desk = await openDesk(page, true)
  const board = desk.getByRole('region', { name: 'Starting board' })
  await expect(board.getByRole('button', { name: 'Start a session' })).toBeVisible()
  await expect(board.getByRole('button', { name: 'Look around the files' })).toBeVisible()
  await expect(board.getByRole('button', { name: /^Copy / })).toHaveCount(4)
  await board.getByRole('button', { name: 'Write down a thought' }).click()
  const note = desk.getByLabel('Quick note')
  await expect(note).toBeFocused()
  await note.fill('Explore layout ideas')
  await note.press('Enter')
  await expect(desk.getByText('Explore layout ideas', { exact: true })).toBeVisible()
  await board.getByRole('button', { name: 'Start a session' }).click()
  await expect(page.getByTestId('designer-session')).toContainText('not started')
  await expectNoStart(page)
})

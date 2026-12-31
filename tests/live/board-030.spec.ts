import { test, expect, seedConfirmed, invokeLog } from './helpers'

/** Reads and writes of the tracker. Other parts of the app poll on their own timers. */
const trackerCalls = async (page: Parameters<typeof invokeLog>[0]) => (await invokeLog(page)).filter(entry => entry.cmd.startsWith('bd_show') || entry.cmd.startsWith('bd_snapshot')).length

test.describe('Board and Explorer v0.3.0 upgrade', () => {
  test.beforeEach(async ({ page }) => {
    await seedConfirmed(page)
    await page.addInitScript(() => {
      const now = '2026-09-10T12:00:00Z'
      const stale = '2026-09-05T12:00:00Z'
      const mk = (over: Record<string, unknown>) => ({
        description: null,
        issue_type: 'task',
        assignee: null,
        created_at: now,
        updated_at: now,
        closed_at: null,
        dependency_count: 0,
        dependent_count: 0,
        comment_count: 0,
        labels: null,
        parent: null,
        dependencies: [],
        ...over,
      })

      const epic = mk({ id: 'E-10', title: 'Checkout Flow', issue_type: 'epic', status: 'in_progress', priority: 1 })
      const readyUnblocker = mk({
        id: 'B-1',
        title: 'Add payment schema',
        status: 'open',
        priority: 2,
        parent: 'E-10',
        description: 'Defines payment intent tables and migrations.',
      })
      const blockedChild = mk({
        id: 'B-2',
        title: 'Build webhook handler',
        status: 'open',
        priority: 1,
        parent: 'E-10',
        dependencies: [{ issue_id: 'B-2', depends_on_id: 'B-1', type: 'blocks' }],
      })
      const wipChild = mk({
        id: 'B-3',
        title: 'Wire checkout button',
        status: 'in_progress',
        priority: 1,
        parent: 'E-10',
        assignee: 'alex',
        updated_at: stale,
      })
      const notReady = mk({
        id: 'B-4',
        title: 'Future backlog idea',
        status: 'open',
        priority: 4,
      })
      const closed = Array.from({ length: 22 }, (_, i) =>
        mk({
          id: `D-${String(i + 1).padStart(2, '0')}`,
          title: `Completed item ${i + 1}`,
          status: 'closed',
          priority: 3,
          parent: i < 2 ? 'E-10' : null,
          closed_at: `2026-09-${String((i % 20) + 1).padStart(2, '0')}T00:00:00Z`,
        }),
      )

      ;(window as unknown as { __bsMockOverride?: Record<string, unknown> }).__bsMockOverride = {
        bd_snapshot: {
          ready: [readyUnblocker],
          all: [epic, readyUnblocker, blockedChild, wipChild, notReady, ...closed],
          no_db: false,
        },
      }
    })
  })

  test('Explorer groups epics with progress, avoids (unlabeled), filters, and peeks without IPC', async ({ page }) => {
    await page.goto('/')
    await page.waitForFunction(() => (window as unknown as { __bsMockReady?: boolean }).__bsMockReady === true)

    const sidebar = page.locator('aside')
    await expect(sidebar.getByText('Checkout Flow')).toBeVisible()
    await expect(sidebar.getByText('Without an epic')).toBeVisible()
    await expect(sidebar.getByText(/unlabeled/i)).toHaveCount(0)
    await expect(sidebar.getByText('in progress', { exact: true })).toBeVisible()

    // Filter chip "Blocked" isolates B-2
    await sidebar.getByRole('button', { name: 'Blocked', exact: true }).click()
    await expect(sidebar.getByText('Build webhook handler')).toBeVisible()
    await expect(sidebar.getByText('Add payment schema')).toBeHidden()

    // Switch back to All and hover B-1 to open 250ms peek popover
    await sidebar.getByRole('button', { name: 'All', exact: true }).click()
    const beforeCalls = await trackerCalls(page)
    await sidebar.locator('[role="treeitem"]').filter({ hasText: 'Add payment schema' }).hover()
    const peek = page.getByRole('dialog', { name: 'Preview B-1' })
    await expect(peek).toBeVisible()
    await expect(peek).toContainText('Defines payment intent tables')
    await expect(peek).toContainText('Build webhook handler')
    expect(await trackerCalls(page)).toBe(beforeCalls)
  })

  test('Enter on a focused button presses that button, on the Board and in the Explorer', async ({ page }) => {
    await page.goto('/')
    await page.waitForFunction(() => (window as unknown as { __bsMockReady?: boolean }).__bsMockReady === true)

    // One Enter on an epic folds it once.
    const epic = page.locator('aside [role="treeitem"]').filter({ hasText: 'Checkout Flow' }).first()
    await epic.click()
    await epic.press('Enter')
    await expect(epic).toHaveAttribute('aria-expanded', 'false')
    await epic.press('Enter')
    await expect(epic).toHaveAttribute('aria-expanded', 'true')

    // The preview stays while the keyboard is in it.
    await page.locator('aside [role="treeitem"]').filter({ hasText: 'Add payment schema' }).focus()
    const peek = page.getByRole('dialog', { name: 'Preview B-1' })
    await peek.getByRole('button', { name: 'Open' }).focus()
    await page.waitForTimeout(300)
    await expect(peek.getByRole('button', { name: 'Open' })).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('dialog', { name: 'issue detail' })).toContainText('Add payment schema')
    await page.keyboard.press('Escape')

    await page.getByLabel('Beads view', { exact: true }).selectOption('board')
    await page.getByTitle('Fullscreen: Cmd/Ctrl+Shift+Enter', { exact: true }).click()
    const card = page.locator('[data-card-id="B-1"]')
    await card.focus()
    await page.keyboard.press('x')
    await card.getByRole('button', { name: 'Cancel close B-1' }).press('Enter')
    await expect(card.getByRole('button', { name: 'Cancel close B-1' })).toHaveCount(0)
    expect((await invokeLog(page)).filter(entry => entry.cmd === 'bd_close')).toEqual([])
    await page.getByRole('button', { name: 'Hide done' }).press('Enter')
    await expect(page.getByRole('dialog', { name: 'issue detail' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Show all 22' })).toHaveCount(0)
  })

  test('Board shows Next up, blocked links, Not ready, epic swimlanes, inline add, keyboard, and detail walking', async ({ page }) => {
    await page.goto('/')
    await page.waitForFunction(() => (window as unknown as { __bsMockReady?: boolean }).__bsMockReady === true)
    await page.getByLabel('Beads view', { exact: true }).selectOption('board')
    await page.getByTitle('Fullscreen: Cmd/Ctrl+Shift+Enter', { exact: true }).click()

    // Next up strip ranks B-1 because it unblocks B-2
    const nextUp = page.getByRole('region', { name: 'Next up' })
    await expect(nextUp).toContainText('Add payment schema')
    await expect(nextUp).toContainText('Unblocks 1 ticket')

    // Blocked column distinguishes "Waiting for" from "Not ready"
    const blockedCard = page.locator('[data-card-id="B-2"]')
    await expect(blockedCard).toContainText('Waiting for')
    await expect(blockedCard).toContainText('Add payment schema')

    const notReadyCard = page.locator('[data-card-id="B-4"]')
    await expect(notReadyCard).toContainText('Not ready')

    // Done defaults to newest 20 with Show all 22
    await expect(page.getByRole('button', { name: 'Show all 22' })).toBeVisible()

    // Inline add in Ready fires bd_create
    await page.getByRole('button', { name: 'Add ticket to Ready' }).click()
    const addInput = page.getByLabel('New ticket title')
    await addInput.fill('Quick inline ticket')
    await addInput.press('Enter')
    await expect.poll(async () => {
      const log = await invokeLog(page)
      return log.some(e => e.cmd === 'bd_create' && e.args?.title === 'Quick inline ticket')
    }).toBe(true)

    // Epic swimlanes
    await page.getByRole('button', { name: 'Epic', exact: true }).click()
    await expect(page.getByLabel('Epic swimlanes')).toContainText('Checkout Flow')
    await expect(page.getByLabel('Epic swimlanes')).toContainText('2/5')

    // Open B-2 detail, jump to blocker B-1, and go Back
    await page.getByRole('button', { name: 'Status', exact: true }).click()
    await blockedCard.dblclick()
    const detail = page.getByRole('dialog', { name: 'issue detail' })
    await expect(detail).toContainText('Build webhook handler')
    await detail.getByRole('button', { name: /Open blocker B-1/ }).click()
    await expect(detail).toContainText('Add payment schema')
    await detail.getByRole('button', { name: 'Back to B-2' }).click()
    await expect(detail).toContainText('Build webhook handler')
  })
})

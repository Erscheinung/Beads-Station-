import { expect, test } from '@playwright/test'
import { seedConfirmed } from './helpers'

test.describe('v0.2.4 upgrades', () => {
  test('closing a split highlights the exact targeted pane on the confirmation screen', async ({ page }) => {
    await seedConfirmed(page)
    await page.goto('/')
    await page.waitForFunction(() => (window as any).__bsMockReady === true)
    await page.getByRole('button', { name: 'Split right', exact: true }).click()
    await expect(page.locator('[data-terminal-pane]')).toHaveCount(2)

    await page.getByRole('button', { name: 'Close pane', exact: true }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await expect(page.locator('[data-closing-pane="true"]')).toHaveCount(1)
    await expect(page.getByTestId('closing-pane-highlight')).toContainText('Closing this pane')

    await page.getByRole('button', { name: /Cancel/i }).click()
    await expect(page.locator('[data-closing-pane="true"]')).toHaveCount(0)
  })

  test('split seam drag smoothly resizes panes without errors and commits on release', async ({ page }) => {
    await seedConfirmed(page)
    await page.goto('/')
    await page.waitForFunction(() => (window as any).__bsMockReady === true)
    await page.getByRole('button', { name: 'Split right', exact: true }).click()
    const seam = page.locator('[data-bs-split-seam]').first()
    const box = await seam.boundingBox()
    expect(box).not.toBeNull()

    const beforeLeft = await page.locator('[data-terminal-pane]').first().boundingBox()
    await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2)
    await page.mouse.down()
    await page.mouse.move(box!.x + 120, box!.y + box!.height / 2, { steps: 6 })
    await page.mouse.up()

    const afterLeft = await page.locator('[data-terminal-pane]').first().boundingBox()
    expect(afterLeft!.width).toBeGreaterThan(beforeLeft!.width + 40)
  })

  test('restored Gemini/Antigravity pane renders full-color ANSI saved screen without monochrome stripping', async ({ page }) => {
    await seedConfirmed(page)
    await page.addInitScript(() => {
      localStorage.setItem('beads-station.termPanes', JSON.stringify({
        v: 2,
        projects: {
          'proj-a': {
            tabs: [{
              id: 'tab1',
              activePaneId: 'pane1',
              root: {
                kind: 'leaf',
                paneId: 'pane1',
                ptyId: null,
                cwd: '/mock/proj-a',
                restored: true,
                agentCli: 'gemini',
                savedScreen: {
                  lines: ['Build passed', 'Edited App.tsx'],
                  ansiLines: ['\u001b[32mBuild passed\u001b[0m', '\u001b[1;38;2;122;162;247mEdited App.tsx\u001b[0m'],
                  cols: 100,
                  rows: 30,
                  buffer: 'normal',
                  cursorX: 0,
                  cursorY: 2,
                  capturedAt: Date.now() - 60_000,
                },
              },
            }],
            activeTabId: 'tab1',
            insert: false,
          },
        },
      }))
    })
    await page.goto('/')
    await page.waitForFunction(() => (window as any).__bsMockReady === true)
    const screen = page.getByTestId('ansi-saved-screen')
    await expect(screen).toBeVisible()
    await expect(screen).toContainText('Build passed')
    const colored = screen.locator('span[style*="color"]')
    expect(await colored.count()).toBeGreaterThanOrEqual(2)
    await expect(page.getByRole('button', { name: /Continue Gemini/i })).toBeVisible()
  })
})

import { test, expect, seedConfirmed } from './helpers'

// The top bar must stay usable as the window narrows: nothing overlaps, and
// what needs you, search and settings are always reachable.
for (const width of [1440, 1180, 1000, 860, 720]) {
  for (const designer of [false, true]) {
    test(`top bar at ${width}px, ${designer ? 'Designer' : 'Terminal'}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 760 })
      await seedConfirmed(page)
      await page.goto(designer ? '/?ui=designer' : '/')
      await page.waitForFunction(() => (window as any).__bsMockReady === true)
      const settings = page.getByRole('button', { name: /Settings/ }).first()
      await expect(settings).toBeVisible()
      const problems = await page.evaluate(() => {
        const bar = document.querySelector('.bs-toolbar')!
        const boxes = [...bar.querySelectorAll('button, select')].map(element => ({ name: element.getAttribute('aria-label') ?? element.textContent, rect: element.getBoundingClientRect() })).filter(item => item.rect.width > 0)
        const places = bar.querySelector('.bs-topbar__places')!
        const found: string[] = []
        for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
          const a = boxes[i].rect, b = boxes[j].rect
          if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) found.push(`${boxes[i].name} over ${boxes[j].name}`)
        }
        if (places.scrollWidth > places.clientWidth + 1) found.push('some views are cut off')
        const last = document.querySelector('.bs-toolbar [aria-label*="ettings"]')?.getBoundingClientRect()
        if (last && last.right > innerWidth) found.push(`Settings ends at ${last.right} of ${innerWidth}`)
        return found
      })
      expect(problems).toEqual([])
      const pick = page.getByLabel('Designer view', { exact: true })
      if (await pick.count()) {
        await pick.selectOption('history')
        await expect(page.getByTestId('designer-history')).toBeVisible()
      }
      if (process.env.BS_LOOK) await page.screenshot({ path: `${process.env.BS_LOOK}/bar-${width}-${designer ? 'designer' : 'terminal'}.png`, clip: { x: 0, y: 0, width, height: 90 } })
    })
  }
}

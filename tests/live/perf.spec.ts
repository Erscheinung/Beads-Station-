import { test, boot, leader } from './helpers'

// Code-r5t.3 follow-up: time to the next painted frame for the switches people
// make all day, plus long tasks (>50 ms) during each. Chromium + mock IPC, so
// numbers are relative (before/after a change), not WKWebView truths.
//   BS_PERF=1 npx playwright test perf
test.skip(!process.env.BS_PERF, 'set BS_PERF=1 to run the switch-latency measurement')

test('switch latency: tabs, Terminal/Designer, Designer views, workspaces', async ({ page }) => {
  test.setTimeout(120_000)
  const t0 = Date.now()
  await boot(page)
  const bootMs = Date.now() - t0
  await page.evaluate(() => {
    ;(window as any).__long = []
    new PerformanceObserver(list => { for (const e of list.getEntries()) (window as any).__long.push(e.duration) }).observe({ type: 'longtask', buffered: false })
  })
  const results = await page.evaluate(async () => {
    const tp = await import('/src/state/termPanes.ts')
    const skin = await import('/src/state/skin.ts')
    const nav = await import('/src/state/designerNav.ts')
    const frame = () => new Promise<void>(r => requestAnimationFrame(() => requestAnimationFrame(() => r())))
    const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
    const out: Record<string, { median: number; max: number; long: number }> = {}
    async function time(name: string, n: number, act: (i: number) => void) {
      const samples: number[] = []
      ;(window as any).__long = []
      for (let i = 0; i < n; i++) {
        const start = performance.now(); act(i); await frame(); samples.push(performance.now() - start); await sleep(30)
      }
      samples.sort((a, b) => a - b)
      out[name] = { median: +samples[Math.floor(n / 2)].toFixed(1), max: +samples[n - 1].toFixed(1), long: (window as any).__long.length }
    }
    tp.newTab(); tp.newTab(); await sleep(300)
    await time('tab switch', 30, i => tp.switchTab(i % 3))
    await time('skin flip', 20, i => skin.setSkin(i % 2 ? 'terminal' : 'designer'))
    skin.setSkin('designer'); await sleep(300)
    const views = ['requests', 'session', 'history', 'shelf', 'graph', 'agents', 'timeline'] as const
    for (const v of views) { nav.openDesignerView(v); await sleep(150) } // warm the lazy chunks
    await time('designer view', 28, i => nav.openDesignerView(views[i % views.length]))
    skin.setSkin('terminal'); await sleep(200)
    return out
  })
  const ws: number[] = []
  for (let i = 0; i < 10; i++) {
    const start = Date.now()
    await leader(page); await page.keyboard.press('p')
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))
    ws.push(Date.now() - start)
  }
  ws.sort((a, b) => a - b)
  console.log('PERF ' + JSON.stringify({ bootMs, ...results, 'workspace toggle (incl. key round-trip)': { median: ws[5], max: ws[9] } }))
})

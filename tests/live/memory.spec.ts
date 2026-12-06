import { test, expect, boot, leader } from './helpers'

// Code-r5t.3: Chromium heap / DOM measurement across navigation churn.
// Skipped unless BS_MEMORY=1. These are Chromium numbers, not WKWebView's.
//   BS_MEMORY=1 npx playwright test memory
test.skip(!process.env.BS_MEMORY, 'set BS_MEMORY=1 to run the memory measurement')

const PART = process.env.BS_MEMORY_PART ?? 'all' // tabs | designer | workspace | all
const CYCLES = Number(process.env.BS_MEMORY_CYCLES ?? 12)

async function sample(cdp: any) {
  await cdp.send('HeapProfiler.collectGarbage')
  await cdp.send('HeapProfiler.collectGarbage')
  const heap = await cdp.send('Runtime.getHeapUsage')
  const dom = await cdp.send('Memory.getDOMCounters')
  return { heapMB: +(heap.usedSize / 1048576).toFixed(2), nodes: dom.nodes, listeners: dom.jsEventListeners, documents: dom.documents }
}

test('heap, DOM nodes and listeners stay flat across pane/skin/view churn', async ({ page }) => {
  test.setTimeout(240_000)
  await boot(page)
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Memory.getDOMCounters')

  const cycle = async () => {
    await page.evaluate(async (part) => {
      const on = (name: string) => part === 'all' || part === name
      const tp = await import('/src/state/termPanes.ts')
      const skin = await import('/src/state/skin.ts')
      const nav = await import('/src/state/designerNav.ts')
      const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
      const tpanes = await import('/src/components/TerminalPanes.tsx')
      // Open a tab, visit every tab (park/attach), then close it for real (kills the session).
      if (on('tabs')) for (let i = 1; i <= 3; i++) {
        tp.newTab(); await sleep(80)
        for (let tab = 0; tab <= i; tab++) { tp.switchTab(tab); await sleep(40) }
        tp.switchTab(i); await sleep(40)
        tpanes.closeFocusedPaneNow(); await sleep(60)
      }
      if (on('designer')) for (const view of ['requests', 'session', 'history', 'shelf', 'graph', 'agents', 'timeline'] as const) {
        skin.setSkin('designer'); nav.openDesignerView(view); await sleep(80)
      }
      skin.setSkin('terminal'); await sleep(60)
    }, PART)
    if (PART === 'all' || PART === 'workspace') {
      await leader(page); await page.keyboard.press('p')
      await page.waitForTimeout(80)
      await leader(page); await page.keyboard.press('p')
      await page.waitForTimeout(80)
    }
  }

  for (let i = 0; i < 3; i++) await cycle() // warm up: lazy chunks, caches
  const warm = await sample(cdp)
  for (let i = 0; i < CYCLES; i++) await cycle()
  const after = await sample(cdp)
  const sessions = await page.locator('[data-terminal-pane]').count()
  console.log('MEMORY ' + JSON.stringify({ cycles: CYCLES, warm, after, sessionsInDom: sessions }))
  expect(after.heapMB - warm.heapMB).toBeLessThan(20)
  expect(after.nodes - warm.nodes).toBeLessThan(500)
  expect(after.listeners - warm.listeners).toBeLessThan(200)
})

// Cost of full scrollback per pane at the default and a larger setting (xterm cells are ~12 bytes each).
test('heap cost of a full scrollback per terminal', async ({ page }) => {
  test.setTimeout(120_000)
  await boot(page)
  const cdp = await page.context().newCDPSession(page)
  const base = await sample(cdp)
  const results: Record<string, number> = {}
  for (const lines of [3000, 10000]) {
    await page.evaluate(async (n) => {
      const ts = await import('/src/lib/terminalSessions.ts')
      const session = ts.getTerminalSession('memory-probe', '/', () => {})
      session.terminal.options.scrollback = n
      const row = 'x'.repeat(150) + '\r\n'
      for (let i = 0; i < n + 500; i++) session.terminal.write(row)
      await new Promise(resolve => session.terminal.write('', () => resolve(null)))
    }, lines)
    results[String(lines)] = (await sample(cdp)).heapMB
    await page.evaluate(async () => { (await import('/src/lib/terminalSessions.ts')).disposeTerminalSession('memory-probe') })
  }
  const end = await sample(cdp)
  console.log('SCROLLBACK ' + JSON.stringify({ baseHeapMB: base.heapMB, withFullScrollbackMB: results, afterDisposeMB: end.heapMB }))
})

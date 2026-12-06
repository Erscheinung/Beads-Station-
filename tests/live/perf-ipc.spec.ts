import { test, boot } from './helpers'
test.skip(!process.env.BS_PERF, 'set BS_PERF=1')
test('backend calls during the first 5 s', async ({ page }) => {
  await boot(page)
  await page.waitForTimeout(5000)
  const log = await page.evaluate(() => (window as any).__bsInvokeLog.map((e: any) => e.cmd))
  const counts: Record<string, number> = {}
  for (const c of log) counts[c] = (counts[c] ?? 0) + 1
  console.log('IPC ' + log.length + '\n' + Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([k, v]) => String(v).padStart(4) + ' ' + k).join('\n'))
})

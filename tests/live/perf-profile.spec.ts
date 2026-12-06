import { test, boot, leader } from './helpers'
test.skip(!process.env.BS_PERF, 'set BS_PERF=1')
test('profile workspace toggles', async ({ page }) => {
  await boot(page)
  for (let i = 0; i < 3; i++) { await leader(page); await page.keyboard.press('p'); await page.waitForTimeout(100) }
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 100 }); await cdp.send('Profiler.start')
  for (let i = 0; i < 20; i++) { await leader(page); await page.keyboard.press('p'); await page.waitForTimeout(60) }
  const { profile } = await cdp.send('Profiler.stop')
  const self = new Map<string, number>()
  const dt = profile.timeDeltas; const byId = new Map(profile.nodes.map((n: any) => [n.id, n]))
  profile.samples.forEach((id: number, i: number) => { const n: any = byId.get(id); const f = n.callFrame; if (f.functionName === '(idle)' || f.functionName === '(program)') return; const k = `${f.functionName || '(anon)'} ${f.url.replace(/.*\/(src|node_modules)\//, '$1/').replace(/\?.*/, '')}:${f.lineNumber}`; self.set(k, (self.get(k) ?? 0) + (dt[i] ?? 0) / 1000) })
  const top = [...self].sort((a, b) => b[1] - a[1]).slice(0, 25)
  console.log('PROFILE\n' + top.map(([k, v]) => v.toFixed(1).padStart(7) + 'ms ' + k).join('\n'))
})

// Render design/icon/app-icon.svg to a 1024 px PNG with Playwright's Chromium.
// Then: npx tauri icon design/icon/app-icon-1024.png
import { chromium } from '@playwright/test'
import { readFileSync } from 'node:fs'
const [svgPath = 'design/icon/app-icon.svg', out = 'design/icon/app-icon-1024.png', size = '1024'] = process.argv.slice(2)
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: +size, height: +size } })
const svg = readFileSync(svgPath, 'utf8').replace('width="1024" height="1024"', `width="${size}" height="${size}"`)
await page.setContent(`<html><body style="margin:0;background:transparent">${svg}</body></html>`)
await page.screenshot({ path: out, omitBackground: true })
await browser.close()

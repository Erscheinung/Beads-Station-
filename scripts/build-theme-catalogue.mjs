#!/usr/bin/env node
// Builds src/themes/catalogue.json from the iTerm2-Color-Schemes ghostty folder
// (https://github.com/mbadolato/iTerm2-Color-Schemes, MIT; each scheme keeps its
// author's licence, see THIRD_PARTY_NOTICES.md).
//
// Run it by hand when you want newer schemes; the generated JSON is committed so
// builds never touch the network:
//
//   node scripts/build-theme-catalogue.mjs
//
// Output is one object: scheme name -> [background, foreground, cursor,
// selection background, selection foreground, ...16 ANSI colours], every colour
// as six hex digits without '#'. An empty string means the scheme leaves it out.
// The app loads the file lazily, only when "Browse all themes" is opened.

import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const REPO = 'mbadolato/iTerm2-Color-Schemes'
const TREE = `https://api.github.com/repos/${REPO}/git/trees/master?recursive=1`
const RAW = `https://raw.githubusercontent.com/${REPO}/master/ghostty/`
const OUT = fileURLToPath(new URL('../src/themes/catalogue.json', import.meta.url))

const hex = value => {
  const m = /^#?([0-9a-f]{6})$/i.exec((value ?? '').trim())
  return m ? m[1].toLowerCase() : ''
}

/** One ghostty file -> compact row, or null when it lacks a background, foreground or full palette. */
export function parseRow(source) {
  const row = { background: '', foreground: '', cursor: '', sb: '', sf: '', palette: Array(16).fill('') }
  for (const raw of source.split('\n')) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    const eq = line.indexOf('=')
    if (eq === -1) continue
    const key = line.slice(0, eq).trim()
    const val = line.slice(eq + 1).trim()
    if (key === 'background') row.background = hex(val)
    else if (key === 'foreground') row.foreground = hex(val)
    else if (key === 'cursor-color') row.cursor = hex(val)
    else if (key === 'selection-background') row.sb = hex(val)
    else if (key === 'selection-foreground') row.sf = hex(val)
    else if (key === 'palette') {
      const sep = val.indexOf('=')
      const index = parseInt(val.slice(0, sep), 10)
      if (sep !== -1 && index >= 0 && index <= 15) row.palette[index] = hex(val.slice(sep + 1))
    }
  }
  if (!row.background || !row.foreground || row.palette.some(c => !c)) return null
  return [row.background, row.foreground, row.cursor, row.sb, row.sf, ...row.palette]
}

async function main() {
  const tree = await (await fetch(TREE, { headers: { 'user-agent': 'theme-catalogue-builder' } })).json()
  const names = tree.tree.filter(t => t.type === 'blob' && t.path.startsWith('ghostty/')).map(t => t.path.slice('ghostty/'.length))
  if (names.length < 100) throw new Error(`Unexpected tree: ${names.length} ghostty files`)
  const rows = {}
  let skipped = 0
  let next = 0
  const worker = async () => {
    while (next < names.length) {
      const name = names[next++]
      // Flag emoji in a name would end up in interface text, which stays emoji-free.
      if (/[\p{Extended_Pictographic}\p{Regional_Indicator}]/u.test(name)) { skipped++; continue }
      const res = await fetch(RAW + encodeURIComponent(name))
      if (!res.ok) { skipped++; continue }
      const row = parseRow(await res.text())
      if (row) rows[name] = row
      else skipped++
    }
  }
  await Promise.all(Array.from({ length: 12 }, worker))
  const sorted = Object.keys(rows).sort((a, b) => a.localeCompare(b, 'en'))
  const lines = sorted.map(name => `${JSON.stringify(name)}:${JSON.stringify(rows[name])}`)
  writeFileSync(OUT, `{\n${lines.join(',\n')}\n}\n`)
  console.log(`wrote ${sorted.length} schemes (${skipped} skipped) to src/themes/catalogue.json`)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main()

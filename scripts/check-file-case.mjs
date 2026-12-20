#!/usr/bin/env node
// Fails when two modules in src/ have names that differ only in letter case,
// such as conversationChanges.ts beside ConversationChanges.tsx. Linux tells
// them apart, so a Linux-only check passes; macOS and Windows do not, and the
// v0.2.7 release build failed there (TS1149/TS1261). Runs first in `npm run
// build`, so every OS catches it. Test files are left out: `foo.test.ts`
// importing `./Foo` is not ambiguous.
//
// TODO(you): if a real need for such a pair ever appears, add an allowlist.
import { readdirSync } from 'node:fs'
import { join } from 'node:path'

const MODULE = /\.(ts|tsx|js|jsx|mjs|cjs)$/
const TEST = /\.(test|spec)\.[^.]+$/

/** Module file paths (no tests) under dir. */
function modules(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : modules(path)
    return MODULE.test(entry.name) && !TEST.test(entry.name) ? [path] : []
  })
}

/** Groups of import stems that collide on a case-insensitive disk. */
export function caseCollisions(paths) {
  const byKey = new Map()
  for (const path of paths) {
    const stem = path.replace(MODULE, '')
    const key = stem.toLowerCase()
    if (!byKey.has(key)) byKey.set(key, new Set())
    byKey.get(key).add(stem)
  }
  return [...byKey.values()].filter(stems => stems.size > 1).map(stems => [...stems].sort())
}

// Self-check, so a broken matcher cannot pass silently.
const sample = caseCollisions(['a/fooBar.ts', 'a/FooBar.tsx', 'a/Other.tsx'])
if (sample.length !== 1) { console.error('check-file-case: self-check failed'); process.exit(2) }

const found = caseCollisions(modules('src'))
if (found.length > 0) {
  console.error('Module names that differ only in letter case (they break macOS and Windows builds):')
  for (const group of found) console.error('  ' + group.join('  vs  '))
  process.exit(1)
}

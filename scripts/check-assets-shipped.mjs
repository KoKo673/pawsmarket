#!/usr/bin/env node
/**
 * A built asset must be the file the repo actually ships.
 *
 * ── The failure this exists for, measured 2026-12-10 ────────────────
 * I subset `public/fonts/Vazirmatn-var.woff2` from 111 KB to 82 KB,
 * staged only `src/` paths, and wrote a commit whose message said
 * "font 109 KB -> 81 KB". The file was never in the commit. It was found
 * by deploying and curling the live URL: 111152 bytes, unchanged.
 *
 * A commit message is not evidence, and the diff that would have shown it
 * was one `git show --stat` away — nobody runs that on their own work.
 * So this check compares the font the repo ships with the font the build
 * produced, and fails when they differ.
 *
 * It runs after `npm run build`, and is cheap: two hashes.
 */
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = process.cwd()
const pairs = [
  // [shipped source, what the build must have copied from it]
  ['public/fonts/Vazirmatn-var.woff2', 'dist/fonts/Vazirmatn-var.woff2'],
]

const sha = (p) => createHash('sha256').update(readFileSync(p)).digest('hex')

let failed = false
for (const [src, dist] of pairs) {
  const a = join(root, src)
  const b = join(root, dist)
  if (!existsSync(a)) { console.error(`missing: ${src}`); failed = true; continue }
  if (!existsSync(b)) { console.error(`missing: ${dist} (did the build run?)`); failed = true; continue }
  const [ha, hb] = [sha(a), sha(b)]
  if (ha !== hb) {
    console.error(`${src} and ${dist} differ — the build used a stale copy`)
    failed = true
  }
}

if (failed) process.exit(1)
const only = pairs[0][0].split('/').pop()
console.log(`assets OK: ${only} is the shipped file`)

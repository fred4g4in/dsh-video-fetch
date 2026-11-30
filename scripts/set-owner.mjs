/**
 * Point the documentation and manifest at a real GitHub owner before the first
 * push: replaces every `github.com/OWNER/` occurrence in the files that carry it.
 *
 *   node scripts/set-owner.mjs your-github-name
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const owner = process.argv[2]
if (!owner || !/^[A-Za-z0-9-]+$/.test(owner)) {
  console.error('usage: node scripts/set-owner.mjs <github-user-or-org>')
  process.exit(1)
}

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const targets = ['package.json', 'README.md', 'README.zh.md']
let changed = 0

for (const file of targets) {
  const path = join(root, file)
  const before = readFileSync(path, 'utf8')
  const after = before.replaceAll('github.com/OWNER/', `github.com/${owner}/`)
  if (after === before) continue
  writeFileSync(path, after, 'utf8')
  console.log(`updated ${file}`)
  changed += 1
}

if (changed === 0) console.log('nothing to change: no OWNER placeholders left')

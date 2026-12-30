#!/usr/bin/env node
// ── Builds the GitHub release notes for one version from docs/CHANGELOG.md ──
//
// Usage:
//   node scripts/release-notes.mjs 1.5.0                 → prints the notes
//   node scripts/release-notes.mjs 1.5.0 --out notes.md  → writes them to a file
//   npm run release:notes -- 1.5.0                       → same, via npm
//
// What it reads, for version 1.5.0:
//   ## [1.5.0] — 12. 10. 2026 — Title        (or ## [1.5] for an x.y.0 version)
//
//   **In short**                             (optional, 2–4 lines)
//   - One line a user understands in a second.
//
//   ### New / ### Changed / ### Fixed        (the full entry)
//
import { readFileSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'
import { fileURLToPath } from 'url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CHANGELOG = join(ROOT, 'docs', 'CHANGELOG.md')
const REPO = process.env.GITHUB_REPOSITORY || 'MJCopper/Praxiano'

// ── Arguments ───────────────────────────────────────────────────────────────
const args = process.argv.slice(2)
const version = (args.find((a) => !a.startsWith('--')) || '').replace(/^v/, '')
const outIndex = args.indexOf('--out')
const outFile = outIndex >= 0 ? args[outIndex + 1] : null

if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.]+)?$/.test(version)) {
  fail(`"${version}" is not a version like 1.5.0 or 1.5.0-beta.1.`)
}

// ── Find the version's section ──────────────────────────────────────────────
const text = readFileSync(CHANGELOG, 'utf8').replace(/\r\n/g, '\n')
const lines = text.split('\n')
const headings = [] // { index, label, rest }
for (let i = 0; i < lines.length; i++) {
  const m = lines[i].match(/^## \[([^\]]+)\]\s*(.*)$/)
  if (m) headings.push({ index: i, label: m[1].trim(), rest: m[2] })
}
const base = version.replace(/-.*$/, '') // 1.5.0-beta.1 → 1.5.0
const short = base.replace(/\.0$/, '') // 1.5.0 → 1.5
const wanted = [version, base, short]
const pos = headings.findIndex((h) => wanted.includes(h.label))
if (pos < 0) {
  fail(
    `docs/CHANGELOG.md has no section for ${version}.\n` +
      `Add one at the top, e.g.\n\n## [${base}] — ${today()} — Title\n\n### New\n- …`
  )
}
const head = headings[pos]
const endLine = headings[pos + 1]?.index ?? lines.length
const body = lines.slice(head.index + 1, endLine).join('\n').trim()

// ── Title and date from the heading: "— 4. 10. 2026 — Settings window" ──────
const parts = head.rest.split(/\s+—\s+/).map((s) => s.replace(/^—\s*/, '').trim()).filter(Boolean)
const date = parts.find((p) => /^\d{1,2}\.\s*\d{1,2}\.\s*\d{4}$/.test(p)) || ''
const title = parts.filter((p) => p !== date).join(' — ')

const out = [
  `## Praxiano ${version}${title ? ` — ${title}` : ''}`,
  date ? `*${date}*` : '',
  '',
  body,
  '',
  `[Player guide](https://github.com/${REPO}/tree/HEAD/docs) · [Installation](https://github.com/${REPO}/blob/HEAD/docs/INSTALLATION.md)`,
  '',
].join('\n').replace(/\n{3,}/g, '\n\n')

if (outFile) writeFileSync(outFile, out)
else process.stdout.write(out)

function today() {
  const d = new Date()
  return `${d.getDate()}. ${d.getMonth() + 1}. ${d.getFullYear()}`
}

function fail(message) {
  console.error(`\n[release-notes] ${message}\n`)
  process.exit(1)
}

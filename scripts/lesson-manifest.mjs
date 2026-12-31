import { readFile, writeFile, rename, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { checkReplacement, describe, family } from '../src/practice/songImport.ts'

const root = process.argv[2] ?? 'release/MIDI/Lessons'
const output = join(root, 'Lessons.json')
const benchmark = await readFile(join(root, '../Hand-Training/engine-v3/lessons.tsv'), 'utf8')
  .catch(e => { if (e.code !== 'ENOENT') throw e; return '' })
const evaluated = new Set(benchmark.split(/\r?\n/).slice(1).map(line => line.split('\t')[0]))
const old = await readFile(output, 'utf8').then(JSON.parse, e => {
  if (e.code !== 'ENOENT') throw e
  return { lessons: [] }
})
const paths = (await readdir(root, { recursive: true })).filter(p => /\.midi?$/i.test(p))
  .map(p => p.replaceAll('\\','/')).sort()
if (!paths.length) throw Error('No lessons found')
const lessons = [], ids = new Set()
for (const path of paths) {
  const bytes = await readFile(join(root, path))
  checkReplacement(path, bytes)
  const digest = createHash('sha256').update(bytes).digest('hex')
  const matches = old.lessons.filter(l => family(l.path) === family(path) || l.digest === digest)
  const prior = matches.find(l => l.path === path) ?? (matches.length === 1 && !paths.includes(matches[0].path) ? matches[0] : undefined)
  const data = describe(path, digest, prior?.id ?? randomUUID())
  if (ids.has(data.id)) throw Error('Ambiguous rename ' + path)
  ids.add(data.id)
  const changed = prior?.digest !== digest
  lessons.push({ path, ...data, revision: (prior?.revision ?? 0) + Number(changed),
    engine: evaluated.has(path) ? 'V3 benchmark by filename' : 'unverified', validation: 'MIDI parsed',
    updated: changed || prior.path !== path ? new Date().toISOString() : prior.updated })
}
for (const item of lessons) {
  const peers = lessons.filter(l => l.category === item.category && l.artist === item.artist &&
    l.title === item.title && l.simple !== item.simple)
  if (peers.length === 1) item.pairedId = peers[0].id
}
await writeFile(output + '.tmp', JSON.stringify({ version: 1, lessons }, null, 2) + '\n')
await rename(output + '.tmp', output)
console.log(lessons.length, 'lessons,', lessons.filter(l => l.pairedId).length, 'linked versions')

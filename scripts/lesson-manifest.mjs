import { readFile, writeFile, rename, readdir } from 'node:fs/promises'
import { join, basename } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { checkReplacement, describe, readManifest, sidecarLesson } from '../src/practice/songImport.ts'
import { workKey } from '../src/practice/arrangements.ts'
import { indexScore } from '../src/utils/musicXmlIndex.ts'

const root = process.argv[2] ?? 'release/MIDI/Lessons'
const output = join(root, 'Lessons.json')
const optional = filename => readFile(filename,'utf8').catch(e => {
  if (e.code !== 'ENOENT') throw e
})
const old = readManifest(await optional(output))
const paths = (await readdir(root, {recursive:true})).filter(p => /\.(midi?|kar|mxl|musicxml|xml)$/i.test(p))
  .map(p => p.replaceAll('\\','/')).sort()
if (!paths.length) throw Error('No lessons found')
const seen = new Set(paths.map(p => p.normalize('NFC')))
const missing = new Map()
for (const [path, item] of old) if (!seen.has(path))
  missing.set(item.digest,missing.has(item.digest) ? null : item)
const entries = []
for (const path of paths) {
  const bytes = await readFile(join(root,path))
  const digest = createHash('sha256').update(bytes).digest('hex')
  entries.push({path,digest})
}
const counts = new Map()
for (const {digest} of entries) counts.set(digest,(counts.get(digest) ?? 0)+1)
const lessons = []
for (const {path,digest} of entries) {
  const prior = old.get(path.normalize('NFC')) || (counts.get(digest)===1 && missing.get(digest))
  if (prior && prior.digest === digest) {
    lessons.push({path,...prior})
    continue
  }
  const bytes = await readFile(join(root,path))
  checkReplacement(path,bytes)
  const score = /\.(mxl|musicxml|xml)$/i.test(path) ? indexScore(bytes) : undefined
  const sidecar = /^file\./i.test(basename(path)) ?
    sidecarLesson(await optional(join(root,path,'..','file.json')),path,digest) : undefined
  const item = prior || sidecar || describe(path,digest,randomUUID())
  if (!prior && !sidecar && score) {
    if (score.title) item.title = score.title
    if (score.composer) item.artist = score.composer
  }
  const workId = item.workId || workKey(item)
  lessons.push({path,...item,digest,workId,workTitle:item.workTitle || [item.artist,item.title].filter(Boolean).join(' - '),
    revision:(prior?.revision ?? 0)+1,originalFilename:item.originalFilename || basename(path),
    format:score?'MusicXML':'MIDI',engine:'unverified',validation:score?'MusicXML indexed':'MIDI parsed',
    ...(score ? {hasFingering:score.events.some(e=>e.fingers),hasChords:score.events.some(e=>e.harmony),
      hasLyrics:score.events.some(e=>e.lyrics)} : {}),updated:new Date().toISOString()})
}
const text = JSON.stringify({ version:1,lessons },null,2)+'\n'
readManifest(text)
await writeFile(output+'.tmp',text)
await rename(output+'.tmp',output)
console.log(lessons.length,'arrangements in',new Set(lessons.map(workKey)).size,'songs')

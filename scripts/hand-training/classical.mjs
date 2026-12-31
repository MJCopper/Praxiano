// Read both arrangements independently. No inference from matching titles.
import { readFileSync, readdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { createRequire } from 'node:module'
const { Midi } = createRequire(import.meta.url)('@tonejs/midi')
const folder = join(process.argv[2], 'Lessons', 'Classical')
for (const file of readdirSync(folder).filter(f => /\.midi?$/i.test(f)).sort()) {
  const data = readFileSync(join(folder, file))
  const midi = new Midi(data)
  const parts = midi.tracks.filter(t => t.notes.length)
  const simple = / - Simple\.midi?$/i.test(file)
  if (parts.length !== (simple ? 1 : 2)) throw Error('Unexpected track layout in ' + file)
  const groups = new Map()
  for (const [i, part] of parts.entries()) {
    for (const n of part.notes) {
      if (!groups.has(n.ticks)) groups.set(n.ticks, [new Set(), new Set()])
      groups.get(n.ticks)[i].add(n.midi)
    }
  }
  const checks = []
  for (const [tick, hands] of groups) {
    const bar = Math.floor(midi.header.ticksToMeasures(tick) + 1e-6) + 1
    for (const [i, keys] of hands.entries()) {
      if (keys.size > 5 || Math.max(...keys) - Math.min(...keys) > 15)
        checks.push({ tick, bar, hand: 'RL'[i] })
    }
  }
  console.log(JSON.stringify({ file: 'Classical/' + file, simple, checks,
    digest: createHash('sha256').update(data).digest('hex') }))
}

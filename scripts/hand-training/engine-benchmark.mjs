// Compare the production reader and Reanalyse without supplying staff labels to either.
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import midi from '@tonejs/midi'
import { assignHands } from '../../src/utils/handAssignment'
import { installHandModel } from '../../src/utils/handModelReader'
import { blindHands } from '../../src/practice/blindHands'
const root = 'release/MIDI/'
const manifest = JSON.parse(readFileSync(process.argv[2] ?? root + 'Hand-Training/external-v2.json'))
const limits = { lhMaxFingers: 5, rhMaxFingers: 5 }
const totals = {}
installHandModel(true)
for (const { file, sha256 } of manifest) {
  const buf = readFileSync(root + file)
  assert.equal(createHash('sha256').update(buf).digest('hex'), sha256)
  const tracks = new midi.Midi(buf).tracks.filter((t) => t.notes.length)
  const parts = tracks.map((t) => {
    const right = /\b(right|rh|r h|rechts|main droite|mano destra)\b/i.test(t.name.replace(/[.\-_]/g, ' '))
    return t.notes.map(({ midi, time, duration, ticks }) => ({ midi, time, duration, ticks, hand: right ? 'R' : 'L' }))
  })
  assert.equal(new Set(parts.map((p) => p[0].hand)).size, 2)
  const notes = parts.flat().sort((a,b) => a.time-b.time || a.midi-b.midi || a.duration-b.duration)
  const input = notes.map(({midi,time,duration}) => ({midi,time,duration}))
  const t = performance.now()
  const auto = assignHands(input, limits).assignments
  const u = performance.now()
  const blind = blindHands(input, limits)
  const v = performance.now()
  for (const [name, result, ms] of [['auto',auto,u-t],['blind',blind,v-u],['v4',blind.map(p=>({hand:p.model})),0]]) {
    const s = totals[name] ??= { notes:0, matches:0, chords:0, exact:0, severe:0, ms:0 }
    s.ms += ms
    const groups = new Map()
    for (const [i,n] of notes.entries()) {
      s.notes++
      s.matches += Number(result[i].hand === n.hand)
      if (!groups.has(n.ticks)) groups.set(n.ticks, [])
      groups.get(n.ticks).push(i)
    }
    for (const g of groups.values()) {
      if (g.length < 2) continue
      s.chords++
      s.exact += Number(g.every(i => notes[i].hand === result[i].hand))
      s.severe += Number(['L','R'].some(h => {
        const keys = new Set(g.filter(i => result[i].hand === h).map(i => notes[i].midi))
        return keys.size > 5 || Math.max(...keys)-Math.min(...keys)>15
      }))
    }
  }
}
console.log(JSON.stringify(totals))

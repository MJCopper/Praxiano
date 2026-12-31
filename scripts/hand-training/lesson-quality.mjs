// Read-only inventory. A threshold flags a passage for listening, never a licence to rewrite it.
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { join, sep } from 'node:path'
import midiPackage from '@tonejs/midi'
const { Midi } = midiPackage
import assert from 'node:assert/strict'

const root = process.argv[2] || 'release/MIDI/Lessons'
const files = readdirSync(root, { recursive: true })
  .filter((f) => /\.midi?$/i.test(f))
  .sort()
assert(files.length, 'No lesson files')
const inventory = new Map()
for (const path of files) {
  const file = path.split(sep).join('/')
  const bytes = readFileSync(join(root, path))
  const midi = new Midi(bytes)
  const hands = midi.tracks.filter((part) => part.notes.length)
  const simple = / - Simple\.midi?$/i.test(file)
  assert.equal(hands.length, simple ? 1 : 2, file)
  const notes = hands.flatMap((h) => h.notes).sort((a, b) => a.time - b.time)
  let end = 0, gap = 0, gapAt = 0, wide = 0, severe = 0, jumps = 0, fast = 0
  for (const n of notes) {
    assert(n.durationTicks > 0 && Number.isFinite(n.time + n.duration), file)
    if (end && n.time - end > gap) {
      gapAt = end
      gap = n.time - end
    }
    end = Math.max(end, n.time + n.duration)
  }
  for (const part of hands) {
    const chords = new Map()
    for (const n of part.notes) {
      if (!chords.has(n.ticks)) chords.set(n.ticks, new Set())
      chords.get(n.ticks).add(n.midi)
    }
    const times = []
    let prev
    for (const [tick, keys] of chords) {
      const time = midi.header.ticksToSeconds(tick)
      const lo = Math.min(...keys), hi = Math.max(...keys)
      if (simple) assert.equal(keys.size, 1, file)
      if (hi - lo >= 12) wide++
      if (hi - lo > 15 || keys.size > 5) severe++
      if (prev && time - prev.time < 0.2 && Math.max(lo - prev.hi, prev.lo - hi) > 12) jumps++
      if (times.length >= 7 && time - times.at(-7) <= 0.875) fast++
      times.push(time)
      prev = { lo, hi, time }
    }
  }
  inventory.set(file, {
    file, simple, seconds: end, bars: midi.header.ticksToMeasures(midi.durationTicks),
    bpm: midi.header.tempos[0]?.bpm ?? 120, right: hands[0].notes.length,
    left: hands[1]?.notes.length ?? 0, start: notes[0].time, gap, gapAt, jumps,
    fast, wide, severe, short: notes.filter((n) => n.duration < 0.04).length,
    faint: notes.filter((n) => n.velocity * 127 < 8).length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  })
}
for (const item of inventory.values()) {
  if (item.simple || item.file.startsWith('Finger Exercises/')) continue
  const pair = inventory.get(item.file.replace(/ - (Easy|Medium|Hard)(\.midi?)$/i, ' - Simple$2'))
  assert(pair?.simple && !pair.partner, item.file)
  pair.partner = item.file
  pair.longer = pair.right > item.left + item.right
  pair.structure = Math.abs(pair.bars - item.bars) > Math.max(4, item.bars * 0.2)
}
for (const item of inventory.values()) {
  if (item.simple) assert(item.partner, item.file)
  const flags = {
    intro: item.start >= 10, pause: item.gap >= 15, jumps: item.jumps >= 5,
    speed: item.fast >= 8, reach: item.severe > 0, articulation: item.short >= 10,
    dynamics: item.faint >= 10, length: item.longer, structure: item.structure,
  }
  item.review = Object.keys(flags).filter((key) => flags[key])
}
console.log(JSON.stringify([...inventory.values()]))

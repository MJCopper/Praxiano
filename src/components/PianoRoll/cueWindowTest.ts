import assert from 'node:assert/strict'
import { CueWindow } from './cueWindow'

export function runCueWindowTest() {
  const notes = Array.from({ length: 4096 }, (_, i) => {
    const time = Math.floor(i / 4) / 32
    return { time, end: i === 0 ? 30 : time + (i % 7 + 1) / 64, pitch: 60 + i % 4, sounding: false }
  })
  const cues = new CueWindow<typeof notes[number]>()
  cues.reset(notes, 0)
  for (const time of [0, .03125, .05, .75, 1, 10, 15, 29, 30, 31]) {
    cues.advance(notes, time)
    const active = notes.filter(n => n.time <= time && time < n.end)
    assert.deepEqual([...cues.active], active)
    assert.equal(cues.visible(notes, time - .5, time + 2),
      notes.filter(n => n.time <= time + 2 && n.end >= time - .5).length)
  }
  cues.reset(notes, 0)
  const early = notes[129]
  cues.match(notes, early.pitch, early.time)
  assert.equal(cues.active.size, 5)
  early.sounding = true
  cues.advance(notes, .5)
  assert(cues.active.has(early))
  early.sounding = false
  cues.advance(notes, .6)
  assert(!cues.active.has(early))
  cues.advance(notes, early.time)
  assert(cues.active.has(early))
  early.sounding = true
  cues.advance(notes, early.end)
  assert(cues.active.has(early))
  early.sounding = false
  cues.advance(notes, early.end)
  assert(!cues.active.has(early))
  // The renderer reuses cue objects and can reset a batch of the same size.
  notes[0].end = 0.1
  cues.reset(notes, 0)
  assert.equal(cues.visible(notes, 1, 2), notes.filter(n => n.time <= 2 && n.end >= 1).length)
  cues.reset([], 0)
  assert.equal(cues.active.size, 0)
  return 0
}

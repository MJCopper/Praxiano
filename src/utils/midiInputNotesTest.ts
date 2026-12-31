import assert from 'node:assert/strict'
import { MidiInputNotes } from './midiInputNotes'

export function runMidiInputNotesTest(): number {
  const notes = new MidiInputNotes()
  assert.equal(notes.release('hardware', 60), false, 'an unsolicited release must not stop a preview voice')
  notes.hold('hardware', 60, 10)
  notes.hold('hardware', 60, 12)
  notes.hold('touch', 60)
  assert.equal(notes.lastOn('hardware', 60), 12)
  assert.equal(notes.release('hardware', 60), false)
  assert.equal(notes.release('touch', 60), true)
  assert.equal(notes.release('hardware', 60), false, 'a duplicate release has no owner to release')

  notes.hold('one', 60)
  notes.hold('one', 64)
  notes.hold('one:other', 60)
  notes.hold('one:other', 67)
  notes.ignore('one', 60)
  notes.ignore('one:other', 67)
  assert.deepEqual(notes.clear('one'), [64])
  assert.equal(notes.consumeIgnored('one', 60), false)
  assert.equal(notes.consumeIgnored('one:other', 67), true)
  assert.equal(notes.consumeIgnored('one:other', 67), false)

  notes.hold('one', 60, 20)
  notes.ignore('one', 69)
  notes.ignore('one', 69)
  assert.equal(notes.consumeIgnored('one', 69), true)
  assert.equal(notes.consumeIgnored('one', 69), true)
  assert.equal(notes.consumeIgnored('one', 69), false)
  assert.deepEqual(notes.clear().sort((a, b) => a - b), [60, 67])
  assert.equal(notes.lastOn('one', 60), undefined)
  assert.deepEqual([...notes.keys()], [])
  notes.hold('hardware', 72, 0, 60)
  notes.hold('hardware', 72, 1, 72)
  assert.equal(notes.sounding('hardware', 60), 72)
  assert.equal(notes.release('hardware', 60), false)
  assert.deepEqual(notes.clear('hardware'), [72])
  return 0
}

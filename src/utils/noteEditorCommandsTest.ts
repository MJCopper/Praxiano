import assert from 'node:assert/strict'
import { Midi } from '@tonejs/midi'
import { cmdAddNote } from './noteEditorCommands'

export function runNoteEditorCommandsTest(): number {
  const track = new Midi().addTrack()
  for (const ticks of [0, 120, 120, 240]) track.addNote({ midi: 60, ticks, durationTicks: 120, velocity: 0.7 })
  const before = [...track.notes]
  const cmd = cmdAddNote(track, { midi: 64, ticks: 120, durationTicks: 120, velocity: 0.8 })
  cmd.apply()
  const added = cmd.note
  assert.ok(added)
  assert.equal(track.notes[3], added)
  assert.equal(added.midi, 64)
  cmd.revert()
  assert.deepEqual(track.notes, before)
  cmd.apply()
  assert.equal(cmd.note, added)
  assert.equal(track.notes[3], added)
  return 0
}

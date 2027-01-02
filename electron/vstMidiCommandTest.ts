import assert from 'node:assert/strict'
import { ExternalMidiNotes } from '../src/audio/externalMidi'
import { vstMidiCommand } from './vstMidiCommand'

export function runVstMidiCommandTest() {
  let line: string | null = null
  const output = new ExternalMidiNotes(bytes => { line = vstMidiCommand(bytes) })
  for (const source of ['live', 'song', 'preview', 'practice-left'] as const) {
    for (let velocity = 1; velocity <= 127; velocity++) {
      output.play(source, [0x9f, 60, velocity], 0)
      assert.equal(line, 'm 144 60 ' + velocity + '\n')
      output.play(source, [0x9f, 60, 0], 0)
      assert.equal(line, 'm 144 60 0\n')
    }
  }
  assert.equal(vstMidiCommand([0xd0, 43]), 'm 208 43 0\n')
  for (const value of [-1, 128, 0.5, NaN, '100', undefined])
    assert.equal(vstMidiCommand([144, 60, value]), null)
  return 0
}

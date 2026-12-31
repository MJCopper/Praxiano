import assert from 'node:assert/strict'
import { PreviewNotes, previewVelocity } from './previewNotes'

export async function runPreviewNotesTest() {
  assert.deepEqual([0, .5, 1, 90, 127, 200, NaN].map(previewVelocity), [1, 64, 127, 90, 127, 127, 90])
  const notes = new PreviewNotes()
  const events: string[] = []
  const play = (channel: number, name: string) =>
    notes.play(channel, 60, 0, () => events.push(name), () => events.push('-' + name))
  play(1, 'first')
  play(2, 'other')
  play(1, 'repeat')
  assert.deepEqual(events, ['first', 'other', '-first', 'repeat'])
  await new Promise(resolve => setTimeout(resolve, 10))
  assert.deepEqual(events.slice(4), ['-other', '-repeat'])
  play(1, 'stop')
  notes.clear()
  await new Promise(resolve => setTimeout(resolve, 10))
  assert.equal(events.at(-1), 'stop')
  return 0
}

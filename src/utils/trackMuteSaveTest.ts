import { Midi } from '@tonejs/midi'
import { parseMidiBuffer } from './midiParser'

// A song saved with a track muted opens with that track muted (PRAXIANO_TRACK_MUTED,
// written by the Playback Editor's save in electron/main.ts)
function saved(meta: string[]) {
  const m = new Midi()
  m.header.tempos.push({ ticks: 0, bpm: 120 })
  m.header.update()
  m.addTrack().addNote({ midi: 60, ticks: 0, durationTicks: 480, velocity: 0.7 })
  m.addTrack().addNote({ midi: 40, ticks: 0, durationTicks: 480, velocity: 0.7 })
  ;(m.header as any).meta = meta.map(text => ({ type: 'text', text, ticks: 0 }))
  const a = m.toArray()
  return parseMidiBuffer(a.buffer.slice(a.byteOffset, a.byteOffset + a.byteLength) as ArrayBuffer, 'test.mid') as any
}

export function runTrackMuteSaveTest(): number {
  console.group('[trackMuteSave] self-check')
  let pass = 0, fail = 0
  const check = (c: boolean, m: string) => { c ? pass++ : (fail++, console.error('FAIL:', m)) }

  const both = saved(['PRAXIANO_TRACK_MUTED:0:0', 'PRAXIANO_TRACK_MUTED:1:1', 'PRAXIANO_TRACK_VISIBLE:1:0'])
  check(both._praxianoTrackMuted?.[1] === true, 'muted track read back as muted')
  check(both._praxianoTrackMuted?.[0] === false, 'unmuted track read back as unmuted')
  check(both._praxianoTrackVisible?.[1] === false, 'the eye still reads alongside')
  check(both.tracks.length === 2, 'a muted track stays in the song')

  const older = saved([])
  check(older._praxianoTrackMuted === undefined, 'a file without the mark: nothing forced')

  check(saved(['PRAXIANO_TRACK_MUTED:1:yes'])._praxianoTrackMuted === undefined, 'a damaged mark is ignored')

  const metadata = saved([
    'PRAXIANO_TRACK_NAME:0:First', 'PRAXIANO_TRACK_NAME:0:Lead: main', 'PRAXIANO_TRACK_NAME:0:',
    'PRAXIANO_TRACK_COLOR:0:#aa55ff', 'PRAXIANO_TRACK_COLOR:0:invalid',
    'PRAXIANO_TRACK_KEYBOARD:0:1', 'PRAXIANO_SOURCE:musicxml', 'PRAXIANO_SOURCE:guitarpro',
  ])
  check(metadata._praxianoTrackNames?.[0] === 'Lead: main', 'the most recent valid name keeps embedded colons')
  check(metadata._praxianoTrackColors?.[0] === '#aa55ff', 'a later invalid colour does not replace a valid one')
  check(metadata._praxianoTrackKeyboard?.[0] === true && metadata._source === 'musicxml', 'keyboard display and first source are restored')

  console.log(`trackMuteSave: ${pass} passed, ${fail} failed`)
  console.groupEnd()
  return fail
}

import { parseMidi, writeMidi, type MidiEvent } from 'midi-file'
import { filterPlaybackTracks, playbackTrackChange } from './playbackTrackFilter'
import assert from 'node:assert/strict'
import { ExternalMidiNotes, externalMidiMessage } from './externalMidi'

export function runExternalMidiTest() {
  const piano = { index: 0, muted: false, solo: false, visible: true, showOnKeyboard: true, color: 'blue', volume: 1 }
  const quiet = { ...piano, volume: 0.25 }
  const hidden = { ...piano, visible: false }
  const bass = { ...piano, index: 1 }
  assert.equal(playbackTrackChange([piano], [quiet]), 'none')
  assert.equal(playbackTrackChange([piano], [hidden]), 'lights')
  assert.equal(playbackTrackChange([piano], [{ ...piano, color: 'orange' }]), 'lights')
  assert.equal(playbackTrackChange([piano], [{ ...piano, showOnKeyboard: false }]), 'lights')
  assert.equal(playbackTrackChange([piano, bass], [hidden, { ...bass, solo: true }]), 'player')
  assert.equal(playbackTrackChange([piano, bass], [piano]), 'player')

  for (const message of [[0xc3, 41], [0xb3, 0, 1], [0x93, 60, 90]]) {
    assert.deepEqual(externalMidiMessage(message, 0, true), message)
  }
  assert.deepEqual(externalMidiMessage([0x9f, 60, 90], 0), [0x90, 60, 90])
  assert.deepEqual(externalMidiMessage([0x97, 60, 90], null), [0x97, 60, 90])
  for (const bytes of [[0xcf, 8], [0xbf, 0, 8], [0xbf, 32, 8], [0xf0, 0x7e, 0xf7]]) {
    assert.equal(externalMidiMessage(bytes, 0), null)
  }
  const output: number[][] = []
  const router = new ExternalMidiNotes(bytes => output.push(bytes))
  router.play('song', [0x94, 60, 90], 0)
  router.play('song', [0x94, 60, 90], 0)
  router.play('live', [0x9f, 60, 80], 0)
  router.play('song', [0x94, 60, 0], 0)
  router.play('live', [0x8f, 60, 0], 0)
  assert.equal(output.length, 3)
  router.play('song', [0x84, 60, 0], 0)
  assert.deepEqual(output.at(-1), [0x80, 60, 0])
  router.reset()
  router.play('live', [0xbf, 64, 127], 2)
  router.play('live', [0x9f, 64, 75], 2)
  router.reset()
  assert.deepEqual(output.slice(-4), [[0xb2, 64, 0], [0xb2, 66, 0], [0x82, 64, 0], [0xb2, 123, 0]])
  const length = output.length
  router.play('live', [0x8f, 64, 0], 2)
  assert.equal(output.length, length)
  router.play('live', [0xbf, 64, 127], 0)
  router.play('song', [0xb1, 64, 127], 0)
  router.play('song', [0xb1, 64, 0], 0)
  assert.deepEqual(output.at(-1), [0xb0, 64, 127])
  router.play('live', [0xbf, 64, 0], 0)
  assert.deepEqual(output.at(-1), [0xb0, 64, 0])

  const shared: number[][] = []
  const outputs = new ExternalMidiNotes(bytes => shared.push(bytes))
  outputs.play('practice-left', [0x9d, 60, 80], 2)
  outputs.play('live', [0x9f, 60, 92], 2)
  outputs.play('live', [0x9f, 60, 94], 3)
  outputs.play('live', [0x8f, 60, 0], 2)
  assert.equal(shared.length, 3, 'releasing a live key leaves the accompaniment on the shared channel')
  outputs.play('practice-left', [0x8d, 60, 0], 2)
  outputs.play('live', [0x8f, 60, 0], 3)
  assert.deepEqual(shared.slice(3), [[0x82, 60, 0], [0x83, 60, 0]], 'output channels track the same source independently')

  const noteTrack = (noteNumber: number): MidiEvent[] => [
    { deltaTime: 10, type: 'noteOn', channel: 0, noteNumber, velocity: 90 },
    { deltaTime: 20, type: 'noteOff', channel: 0, noteNumber, velocity: 0 },
    { deltaTime: 5, type: 'endOfTrack', meta: true },
  ]
  const raw = Uint8Array.from(writeMidi({ header: { format: 1, numTracks: 3, ticksPerBeat: 480 }, tracks: [
    [{ deltaTime: 0, type: 'endOfTrack', meta: true }], noteTrack(60), noteTrack(67),
  ] })).buffer
  const trackSwitches = [{ index: 0, muted: true, solo: false }, { index: 1, muted: false, solo: false }]
  const filtered = parseMidi(filterPlaybackTracks(raw, trackSwitches))
  assert.deepEqual(filtered.tracks[1], [{ deltaTime: 35, type: 'endOfTrack', meta: true }])
  assert.deepEqual(filtered.tracks[2], noteTrack(67))
  const guided = parseMidi(filterPlaybackTracks(raw, [{ ...trackSwitches[0], muted: false, practiceGuide: true }, trackSwitches[1]]))
  assert.deepEqual(guided.tracks[1], [{ ...noteTrack(60)[0], velocity: 9 }, ...noteTrack(60).slice(1)])
  assert.deepEqual(guided.tracks[2], noteTrack(67))
  const cached = filterPlaybackTracks(raw, trackSwitches)
  assert.equal(filterPlaybackTracks(raw, trackSwitches.map(track => ({ ...track }))), cached)
  const opposite = trackSwitches.map(track => ({ ...track, muted: !track.muted }))
  const changed = parseMidi(filterPlaybackTracks(raw, opposite))
  assert.deepEqual(changed.tracks[1], noteTrack(60))
  assert.deepEqual(changed.tracks[2], [{ deltaTime: 35, type: 'endOfTrack', meta: true }])
  assert.deepEqual(parseMidi(filterPlaybackTracks(raw, trackSwitches)), filtered,
    'repeated routing changes preserve the unfiltered event timing')

  const sameTick: MidiEvent[] = [
    { deltaTime: 8, type: 'noteOff', channel: 0, noteNumber: 60, velocity: 0 },
    { deltaTime: 0, type: 'noteOn', channel: 0, noteNumber: 60, velocity: 90 },
    { deltaTime: 12, type: 'endOfTrack', meta: true },
  ]
  const unusual = Uint8Array.from(writeMidi({ header: { format: 1, numTracks: 2, ticksPerBeat: 480 },
    tracks: [sameTick, noteTrack(67)] })).buffer
  const muted = parseMidi(filterPlaybackTracks(unusual, trackSwitches))
  assert.deepEqual(muted.tracks[0], [{ deltaTime: 20, type: 'endOfTrack', meta: true }],
    'same-tick releases before attacks still count toward track indexing')
  assert.deepEqual(muted.tracks[1], noteTrack(67))
  return 0
}

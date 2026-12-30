import { render, splitPasses, type Layer } from './layers'
import { strict as assert } from 'node:assert'
import { Midi } from '@tonejs/midi'
import { parseMidiBuffer } from '../utils/midiParser'
import { songPracticeState } from '../utils/practiceReadiness'
import { makeLesson, phraseBars } from './lessonMaker'
import { learnTransitions, fingerBias } from './fingerLearning'
import { adjustStage, mistakes, followRate } from './mentor'
import { parseLetters, recommendedShift } from './typing'
import { detectChords } from '../audio/polyphonic'
import { staffScan } from './staffScan'

export function runExtendedTrainingTest() {
  const layer: Layer = {
    events: [
      { device: 'a', kind: 'on', number: 62, time: 0.1, value: 90 },
      { device: 'a', kind: 'off', number: 62, time: 1.1, value: 0 },
    ],
    duration: 2,
    program: 7,
    repeats: 3,
    solo: true,
  }
  assert.equal(splitPasses(layer.events, 2, 1)[1].events[0].time, 0)
  const mix = render([layer, { ...layer, solo: false }], 120, 0)
  assert.equal(mix.tracks.length, 1)
  assert.equal(mix.tracks[0].instrument.number, 7)
  assert.deepEqual(
    mix.tracks[0].notes.map((n) => n.time),
    [0.1, 2.1, 4.1],
  )
  const m = new Midi()
  for (const midi of [40, 81]) {
    const track = m.addTrack()
    for (let i = 0; i < 12; i++) track.addNote({ time: i, duration: 0.7, midi, velocity: 0.6 })
  }
  const raw = m.toArray()
  const song = parseMidiBuffer(raw.slice().buffer, 'test.mid')
  for (const level of [0, 1, 2, 3]) {
    for (const width of [0, 25, 37, 49, 61, 88]) {
      const min = width === 88 ? 21 : 48
      const result = makeLesson(song, level, width ? { min, max: min + width - 1 } : null, -1, 'medium')
      const parsed = parseMidiBuffer(result.bytes.slice().buffer, 'lesson.mid')
      const notes = parsed.tracks.flatMap((t) => t.notes)
      assert.equal(notes.length, result.count)
      assert(notes.every((n) => n.hand && n.finger))
      assert(notes.every((n) => (width ? n.midi >= min && n.midi < min + width : [40, 81].includes(n.midi))))
      assert(parsed._handsApproved)
      if (level) assert.equal(songPracticeState(parsed.tracks, { approved: parsed._handsApproved }).state, 'ready')
      else assert.equal(result.left, 0)
    }
  }
  assert.deepEqual(m.toArray(), raw)
  assert.equal(
    phraseBars(
      [],
      Array.from({ length: 16 }, (_, i) => i),
      16,
    ).at(-1)?.to,
    16,
  )
  assert.deepEqual(
    mistakes({
      wait: false,
      played: [
        [0.5, 70, 0, 2, 0],
        [0, 60, 80, 0, -78],
        [1, 68, 90, 0, 72],
      ],
    }),
    { chords: 0, leaps: 1, early: 1, late: 1, repeated: 0 },
  )
  assert.equal(mistakes({ wait: true, played: [[0, 60, 90, 0, 120]] }).late, 0)
  assert.equal(followRate(1, 0.5, 10), 1)
  assert(followRate(1, 0.5, 1) < 1)
  const model = {}
  assert.equal(
    learnTransitions(
      [
        { time: 0, midi: 61, finger: 2 },
        { time: 0.2, midi: 64, finger: 4 },
      ],
      'R',
      model,
    ),
    1,
  )
  assert(fingerBias(model, 'R', 3, 2, 4) < 0)
  assert.equal(adjustStage(2, 77), 1)
  assert.deepEqual(parseLetters('[QW] E', 'QWE', 60, 120).cues, [
    { keys: [60, 61], time: 0 },
    { keys: [62], time: 0.5 },
  ])
  assert.equal(recommendedShift([60, 62], 60, 12, true, 0), 0)
  const audio = Float32Array.from(
    { length: 8000 },
    (_, i) => 0.2 * (Math.sin((i * 2 * Math.PI * 440) / 8000) + Math.sin((i * 2 * Math.PI * 523.25) / 8000)),
  )
  assert.deepEqual(
    detectChords(audio).map((n) => n.midi),
    [69, 72],
  )
  const width = 300,
    height = 180,
    data = new Uint8ClampedArray(width * height * 4).fill(255)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      if (
        [30, 40, 50, 60, 70, 100, 110, 120, 130, 140].includes(y) ||
        [70, 140].some((c) => ((x - 120) / 6) ** 2 + ((y - c) / 5) ** 2 <= 1)
      )
        data[4 * (y * width + x) + 1] = 0
    }
  assert.deepEqual(
    staffScan({ data, width, height } as ImageData, 'pair', 0.5).map((n) => [n.midi, n.time]),
    [
      [64, 0],
      [43, 0],
    ],
  )
  return 0
}

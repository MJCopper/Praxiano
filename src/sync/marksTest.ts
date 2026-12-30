import assert from 'node:assert/strict'
import { marksPatch } from './marks'

export function runMarksTest() {
  const tempo = { segments: [{ start: 0, anchor: 0, period: 0.5, beatsPerBar: 4, den: 4 }] }
  const state = {
    libraryFavourites: new Set(['other']),
    libraryTags: ['Practice'],
    songTags: { song: ['Practice'], other: ['Practice'] },
    tempoCorrections: { id: tempo, other: tempo },
  }
  const marks = { favourite: false, tags: ['Practice'], tempo: structuredClone(tempo) }
  assert.deepEqual(marksPatch(state, 'song', 'id', marks), {})
  assert.deepEqual(marksPatch(state, 'song', 'id', { ...marks, favourite: true }), {
    libraryFavourites: new Set(['other', 'song']),
  })
  assert.deepEqual(marksPatch(state, 'song', 'id', { ...marks, tags: ['New'] }), {
    libraryTags: ['Practice', 'New'], songTags: { song: ['New'], other: ['Practice'] },
  })
  assert.deepEqual(marksPatch(state, 'song', 'id', { favourite: false, tags: [] }), {
    songTags: { other: ['Practice'] }, tempoCorrections: { other: tempo },
  })
  assert.deepEqual(state.songTags.song, ['Practice'])
  assert.equal(state.libraryFavourites.size, 1)
  assert.equal(state.tempoCorrections.id, tempo)
  return 0
}

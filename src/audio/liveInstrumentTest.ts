import assert from 'node:assert/strict'
import { chooseProgram, readInstruments, useInstrument } from './liveInstrument'

export function runLiveInstrumentTest() {
  const original = useInstrument.getState()
  try {
    assert.deepEqual(
      readInstruments({ program: 128, recent: [1, 1, 1.5, -1, 128, 0], favourites: [0, 127, 128, 127] }),
      { program: 0, recent: [1, 0], favourites: [0, 127] },
    )
    useInstrument.setState(readInstruments())
    for (let n = 0; n <= 9; n++) chooseProgram(n)
    chooseProgram(7)
    chooseProgram(10, true)
    chooseProgram(-1)
    assert.deepEqual(useInstrument.getState(), {
      program: 7,
      recent: [7, 9, 8, 6, 5, 4, 3, 2],
      favourites: [10],
    })
    chooseProgram(10, true)
    assert.deepEqual(useInstrument.getState().favourites, [])
    return 0
  } finally {
    useInstrument.setState(original)
  }
}

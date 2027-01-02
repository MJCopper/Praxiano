import assert from 'node:assert/strict'
import { libraryRestored, useStore } from './index'

export async function runPreferenceWritesTest(): Promise<number> {
  const bridge = window as unknown as { electronAPI?: Partial<Window['electronAPI']> }
  const previous = bridge.electronAPI
  const writes: Record<string, unknown>[] = []
  const favourites = Array.from({ length: 1200 }, (_, i) => i + '.mid')
  let favouriteUpdates = 0
  const unsubscribe = useStore.subscribe((state, before) => {
    if (state.libraryFavourites !== before.libraryFavourites) favouriteUpdates++
  })
  bridge.electronAPI = {
    getPrefs: async () => ({
      libraryFolder: 'songs', libraryFavourites: [...favourites, '1.mid', null],
      masterVolume: 0.7, tempoDisplay: 'percent', octaveIn: true,
    }),
    scanMidiFolder: async () => {
      useStore.getState().setShowBarNumbers(!useStore.getState().showBarNumbers)
      return []
    },
    setPrefs: async patch => { writes.push(patch) },
  }
  try {
    await libraryRestored
    const store = useStore.getState()
    assert.equal(favouriteUpdates, 1)
    assert.deepEqual([...store.libraryFavourites], favourites)
    assert.equal(store.masterVolume, 0.7)
    assert.equal(store.tempoDisplay, 'percent')
    assert.equal(store.rangeMode, 'fold')
    assert.deepEqual(writes, [{ showBarNumbers: store.showBarNumbers }], 'save user edits during scans without writing back restored settings')
    writes.length = 0
    useStore.setState({ currentTime: 1 })
    store.setMasterVolume(0.7)
    await Promise.resolve()
    assert.equal(writes.length, 0)
    store.setMasterVolume(0.8)
    store.setMasterVolume(0.9)
    store.setTempoDisplay('bpm')
    await Promise.resolve()
    assert.deepEqual(writes, [{ masterVolume: 0.9, tempoDisplay: 'bpm' }])
    store.setRangeMode('auto')
    await Promise.resolve()
    assert.deepEqual(writes[1], { rangeMode: 'auto', octaveIn: false })
    return 0
  } finally {
    unsubscribe()
    bridge.electronAPI = previous
  }
}

import assert from 'node:assert/strict'
import { libraryRestored, useStore } from './index'

export async function runLibraryPersistenceTest(): Promise<number> {
  await libraryRestored
  const bridge = window as unknown as { electronAPI?: Partial<Window['electronAPI']> }
  const previous = bridge.electronAPI
  const writes: Record<string, unknown>[] = []
  bridge.electronAPI = { setPrefs: async prefs => { writes.push(prefs) } }
  try {
    const store = useStore.getState()
    store.setLibraryWidth(300)
    store.setLibraryWidth(340)
    store.queueAdd(['one.mid'])
    store.queueAdd(['two.mid'])
    useStore.setState({ libraryTags: ['Warm up'] })
    useStore.setState({ pinnedTags: ['Warm up'] })
    await new Promise(resolve => setTimeout(resolve, 1100))

    const values = (key: string) => writes.filter(p => key in p).map(p => p[key])
    assert.deepEqual(values('libraryWidth'), [340])
    assert.deepEqual(values('queuePaths'), [['one.mid', 'two.mid']])
    assert.deepEqual(values('libraryTags'), [['Warm up']])
    assert.deepEqual(values('pinnedTags'), [['Warm up']])
    return 0
  } finally {
    bridge.electronAPI = previous
  }
}

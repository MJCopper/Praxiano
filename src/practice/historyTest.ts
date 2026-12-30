import assert from 'node:assert/strict'
import { cachedHistory, forgetHistory, loadHistory, remapHistoryPaths, saveSession, type SongHistory } from './history'

function defer<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(done => { resolve = done })
  return { promise, resolve }
}

export async function runHistoryTest(): Promise<number> {
  const target = window as unknown as { electronAPI?: Partial<Window['electronAPI']> }
  const previous = target.electronAPI
  const readsDeferred = defer<SongHistory>()
  const firstWrite = defer<void>()
  const started = defer<void>()
  const disk: string[] = []
  let reads = 0
  target.electronAPI = {
    practiceLoad: () => { reads++; return readsDeferred.promise },
    practiceSave: async (_path, data) => {
      const ids = (data as SongHistory).sessions.map(s => s.id).join(',')
      disk.push(ids)
      if (ids === '1') {
        started.resolve()
        await firstWrite.promise
      }
      return true
    },
    practiceForget: async () => { disk.push('forget') },
  }

  try {
    const song = '/Library/History race.mid'
    const read = loadHistory(song)
    const duplicateRead = loadHistory('/library/history race.mid')
    const first = saveSession(song, { id: 1, notes: 0, takes: [] })
    const second = saveSession(song, { id: 2, notes: 0, takes: [] })
    readsDeferred.resolve({ v: 1, sessions: [] })
    await started.promise
    const forget = forgetHistory(song)
    const third = saveSession(song, { id: 3, notes: 0, takes: [] })
    firstWrite.resolve()
    await Promise.all([read, duplicateRead, first, second, forget, third])
    assert.equal(reads, 1)
    assert.deepEqual(disk, ['1', '1,2', 'forget', '3'])
    assert.deepEqual(cachedHistory(song)?.sessions.map(s => s.id), [3])

    const lateRead = defer<SongHistory>()
    target.electronAPI.practiceLoad = () => lateRead.promise
    const otherSong = '/Library/Late history.mid'
    const old = loadHistory(otherSong)
    await forgetHistory(otherSong)
    lateRead.resolve({ v: 1, sessions: [{ id: 4, notes: 0, takes: [] }] })
    assert.deepEqual((await old).sessions, [])

    const unavailable = '/Library/Unavailable database.mid'
    target.electronAPI.practiceLoad = async () => { throw new Error('database unavailable') }
    await loadHistory(unavailable)
    assert.equal(cachedHistory(unavailable), null)
    await saveSession(unavailable, { id: 5, notes: 0, takes: [] })
    assert.deepEqual(disk, ['1', '1,2', 'forget', '3', 'forget'], 'a read failure does not overwrite existing takes')
    target.electronAPI.practiceLoad = async () => ({ v: 1, sessions: [{ id: 4, notes: 0, takes: [] }] })
    assert.deepEqual((await loadHistory(unavailable)).sessions.map(s => s.id), [4, 5])
    assert.equal(disk.at(-1), '4,5', 'a recovered database receives both the existing and pending takes')

    const retry = '/Library/Retry write.mid'
    let writes = 0
    target.electronAPI.practiceSave = async () => ++writes > 1
    await saveSession(retry, { id: 6, notes: 0, takes: [] })
    assert.equal(writes, 1)
    await loadHistory(retry)
    assert.equal(writes, 2, 'a failed write is retried when progress is opened')
    await loadHistory(retry)
    assert.equal(writes, 2, 'a successful write is not repeated')

    target.electronAPI.practiceForget = async () => { throw new Error('database unavailable') }
    await assert.rejects(forgetHistory(retry), /database unavailable/)
    assert.deepEqual(cachedHistory(retry)?.sessions.map(s => s.id), [4, 6], 'a failed deletion leaves the history visible')

    const moved = '/Library/Moved history.mid'
    target.electronAPI.practiceSave = async () => false
    await saveSession(retry, { id: 7, notes: 0, takes: [] })
    target.electronAPI.practiceLoad = async () => ({ v: 1, sessions: [{ id: 6, notes: 0, takes: [] }] })
    const savedAt: string[] = []
    target.electronAPI.practiceSave = async path => { savedAt.push(path); return true }
    remapHistoryPaths(new Map([[retry, moved]]))
    assert.deepEqual((await loadHistory(moved)).sessions.map(s => s.id), [6, 7])
    assert.deepEqual(savedAt, [moved], 'retry pending history at the relocated path')
    assert.equal(cachedHistory(retry), null, 'the vacated path does not retain the old cache')

  } finally {
    target.electronAPI = previous
  }
  return 0
}

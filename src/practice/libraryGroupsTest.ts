import assert from 'node:assert/strict'
import { libraryGroups } from './libraryGroups'
import { describe } from './songImport'
import type { LocalSong } from '../sync/local'

export function runLibraryGroupsTest() {
  function row(path: string, digest: string, revision: number): LocalSong {
    return { path, absolute: path, digest, size: 1, fingerprint: '', local: 1, history: 0,
      lesson: { ...describe(path, digest, ''), revision } }
  }
  const a = row('A/Tune - Easy.mid', 'one', 1)
  const b = row('B/TUNE - Hard.mid', 'two', 2)
  const simple = row('Tune - Simple.mid', 'three', 1)
  const other = row('Other - Simple.mid', 'four', 1)
  const copy = { ...other, path: 'B/Other - Simple.mid', lesson: undefined }
  const songs = [a,b,simple,other,copy]
  const match = (filter: string) => [...libraryGroups(songs, filter)!.keys()]
  assert.equal(libraryGroups(songs, 'All songs'), null)
  assert.deepEqual(match('Older revisions'), [a])
  assert.deepEqual(match('Other arrangements'), [a,b,simple])
  assert.deepEqual(match('Missing partner'), [other,copy])
  return 0
}

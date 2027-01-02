import { describe } from './songImport'
import type { LocalSong } from '../sync/local'

// Compare against the entire live collection, even when search hides a partner.
// Keep separate revision histories for simple and full arrangements.
export function libraryGroups(songs: LocalSong[], filter: string) {
  if (!['Other arrangements', 'Older revisions', 'Missing partner'].includes(filter)) return null
  const groups = new Map<string, {
    digest: string
    different: boolean
    simple: number
    full: number
  }>()
  const revisions = new Map<string, number>()
  const entries = songs.map(song => {
    const metadata = song.lesson ?? describe(song.path, song.digest, '')
    const key = song.workKey || metadata.workId || [metadata.artist, metadata.title].join(' - ').toLowerCase()
    let group = groups.get(key)
    if (!group) {
      group = { digest: song.digest, different: false, simple: 0, full: 0 }
      groups.set(key, group)
    }
    group.different ||= group.digest !== song.digest
    const kind = metadata.simple ? 'simple' : 'full'
    group[kind] = Math.max(group[kind], metadata.revision)
    const revisionKey = metadata.id || (song.workKey ? song.path : '')
    if (revisionKey) revisions.set(revisionKey, Math.max(revisions.get(revisionKey) ?? 0, metadata.revision))
    return { song, key, group, metadata, revisionKey }
  })
  const matches = new Map<LocalSong, string>()
  for (const { song, key, group, metadata, revisionKey } of entries) {
    const match = filter === 'Other arrangements' ? group.different
      : filter === 'Older revisions' ? metadata.revision < (revisions.get(revisionKey) ?? (metadata.simple ? group.simple : group.full))
      : metadata.difficulty && !(metadata.simple ? group.full : group.simple)
    if (match) matches.set(song, key)
  }
  return matches
}

import { supportedSong } from './midiLibrarySql'
import { zipSync, unzipSync, strFromU8, strToU8 } from 'fflate'
import { base64ToBytes, bytesToBase64 } from '../utils/base64'
import { checkRelative } from './libraryManager'
import { checkReplacement } from './songImport'
import type { LocalSong, SyncCall } from '../sync/local'
import type { SongHistory } from './history'

export type SavedSong = Pick<LocalSong, 'path' | 'digest' | 'lesson' | 'progress'> & {
  favourite: boolean
  tags: string[]
  history?: SongHistory
  partner?: string
}
const limit = 256 * 1024 * 1024
export async function archive(
  rows: LocalSong[],
  local: SyncCall,
  details?: (s: LocalSong) => Partial<SavedSong>,
) {
  if (rows.reduce((n, r) => n + r.size, 0) > limit) throw Error('Export smaller groups of up to 256 MB.')
  const files: Record<string, Uint8Array> = Object.create(null)
  const songs: SavedSong[] = []
  for (const r of rows) {
    const path = checkRelative(r.path)
    files[path] = base64ToBytes(await local('read', { path: r.absolute }))
    if (details)
      songs.push({
        path,
        digest: r.digest,
        lesson: r.lesson,
        progress: r.progress,
        favourite: false,
        tags: [],
        ...details(r),
        history: r.history
          ? await local('history', { path: r.absolute, digest: r.digest, backup: true })
          : undefined,
      })
  }
  if (details) files['Praxiano.json'] = strToU8(JSON.stringify({ version: 1, songs }))
  if (Object.values(files).reduce((n, f) => n + f.length, 0) > limit)
    throw Error('Choose fewer songs. Maximum backup size is 256 MB including history.')
  return local('archive', zipSync(files, { level: 1 }))
}

export async function readBackup(bytes: Uint8Array) {
  let total = 0
  const files = unzipSync(bytes, {
    filter: (e) => {
      total += e.originalSize
      if (
        total > limit ||
        e.name.split('/').some((p) => ['__proto__', 'prototype', 'constructor'].includes(p))
      )
        throw Error('Invalid or oversized backup.')
      checkRelative(e.name)
      return true
    },
  })
  if (!files['Praxiano.json']) throw Error('Choose a Praxiano library backup.')
  const parsed = JSON.parse(strFromU8(files['Praxiano.json']))
  if (parsed.version !== 1 || !Array.isArray(parsed.songs)) throw Error('Unknown backup format.')
  const songs: SavedSong[] = parsed.songs
  const known = new Set<string>()
  for (const s of songs) {
    const key = checkRelative(s.path).toLowerCase()
    const data = files[s.path]
    if (
      !data ||
      known.has(key) ||
      !supportedSong.test(key) ||
      !Array.isArray(s.tags) ||
      !s.tags.every((t) => typeof t === 'string') ||
      (s.history && !Array.isArray(s.history.sessions))
    )
      throw Error('Invalid backup entry: ' + s.path)
    known.add(key)
    checkReplacement(s.path, data)
    const digest = Array.from(
      new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(data))),
      (b) => b.toString(16).padStart(2, '0'),
    ).join('')
    if (s.digest !== digest || (s.lesson && s.lesson.digest !== digest))
      throw Error('Checksum failed: ' + s.path)
    if (s.partner) checkRelative(s.partner)
    if (
      s.lesson &&
      (typeof s.lesson.id !== 'string' ||
        !s.lesson.id ||
        !['artist', 'title', 'category', 'difficulty'].every((k) => typeof (s.lesson as any)[k] === 'string'))
    )
      throw Error('Invalid song details.')
    if (s.history && !s.history.sessions.every((t) => Array.isArray(t.takes))) throw Error('Invalid history.')
    if (s.progress) JSON.parse(s.progress)
  }
  return { songs, bytes: (path: string) => bytesToBase64(files[path]) }
}

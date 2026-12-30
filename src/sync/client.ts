import { base64ToBytes, bytesToBase64 } from '../utils/base64'
import type { Change, LocalSong, SyncCall } from './local'
import type { SongHistory, SessionRecord } from '../practice/history'

export interface Options {
  url: string
  token: string
  folder: string
  progressOnly: boolean
}
export class SyncAuthError extends Error {}
export type SyncCounts = Record<'song' | 'take' | 'checkpoint' | 'attempt', number>
export interface Snapshot { counts: SyncCounts; at: number }

function serverSnapshot(rows: Iterable<Change>): Snapshot {
  const counts: SyncCounts = { song: 0, take: 0, checkpoint: 0, attempt: 0 }
  for (const { kind, deleted } of rows) {
    if (!deleted && (kind === 'song' || kind === 'take' || kind === 'checkpoint' || kind === 'attempt'))
      counts[kind]++
  }
  return { counts, at: Date.now() }
}

export interface Hooks {
  libraryChanged?: () => void
  previewCounts?: (value: Snapshot) => void
  poll?: boolean
  followUp?: () => void
  review?: () => void
  local: SyncCall
  authenticated?: () => Promise<void>
  busy: (path: string) => boolean
  moved: (from: string, to: string) => void
  marks: (song: LocalSong, value?: any, hasPath?: (path: string) => boolean) => any
  choose?: (name: string, local: any, remote: any) => Promise<string>
  invalidate: (path: string) => void
  status?: (message: string) => void
}
const same = (a: any, b: any) => JSON.stringify(a) === JSON.stringify(b)
const utf8 = new TextEncoder()
async function hash(data: Uint8Array<ArrayBuffer> | string) {
  const bytes = typeof data === 'string' ? utf8.encode(data) : data
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))]
    .map((n) => n.toString(16).padStart(2, '0'))
    .join('')
}
// A decoded file owns its entire buffer. For subviews, send only the
// requested bytes, never the rest of the backing allocation.
function uploadBody(bytes: Uint8Array): ArrayBuffer {
  if (bytes.buffer instanceof ArrayBuffer && bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength)
    return bytes.buffer
  return bytes.slice().buffer
}

function validPath(path: string) {
  return (
    typeof path === 'string' &&
    /\.(midi?|kar)$/i.test(path) &&
    path.split('/').every((p) => p && !/[\\:*?"<>|\x00-\x1f]|[. ]$/.test(p))
  )
}
export function serverUrl(input: string) {
  const u = new URL(input)
  if (
    u.username ||
    u.password ||
    u.search ||
    u.hash ||
    !(
      u.protocol === 'https:' ||
      (u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname))
    )
  )
    throw Error('Use HTTPS or a loopback address.')
  return u.href.replace(/\/$/, '')
}
export async function synchronize(options: Options, h: Hooks, preview = false, signal?: AbortSignal) {
  const { local } = h
  const url = serverUrl(options.url)
  const folder = options.folder.trim().replace(/^\/+|\/+$/g, '')
  const selected = (path: string) => validPath(path) && (!folder || path.startsWith(folder + '/'))
  const meta = (key: string) => local('meta', { key })
  const set = (key: string, value: string) => local('set', { key, value })
  async function api(route: string, input?: any, method = input === undefined ? 'GET' : 'POST') {
    signal?.throwIfAborted()
    const binary = input instanceof Uint8Array
    const response = await fetch(url + '/api/v1/' + route, {
      method,
      redirect: 'error',
      credentials: 'omit',
      cache: 'no-store',
      headers: {
        Authorization: 'Bearer ' + options.token,
        ...(input === undefined
          ? {}
          : { 'Content-Type': binary ? 'application/octet-stream' : 'application/json' }),
      },
      body: binary ? uploadBody(input) : JSON.stringify(input),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(60000)]) : AbortSignal.timeout(60000),
    })
    if (!response.ok && response.status === 422 && route.startsWith('blobs/') && method === 'PUT')
      return { invalid: true }
    if (response.status === 401 || response.status === 403) throw new SyncAuthError('Check your API token.')
    if (!response.ok) throw Error('Sync request failed (' + response.status + ').')
    if (route.startsWith('blobs/') && method === 'GET') {
      if (Number(response.headers.get('content-length')) > 16777216) throw Error('File too large')
      return new Uint8Array(await response.arrayBuffer())
    }
    return response.json()
  }
  const info = await api('info')
  if (info.protocol !== 1 || !info.instance || !info.generation) throw Error('Unsupported sync server.')
  const device = (await meta('device')) || crypto.randomUUID()
  const generation = info.generation
  const cursor = JSON.parse((await meta('cursor')) || '{}')
  if (cursor.instance && cursor.instance !== info.instance)
    throw Error('Different server. Disconnect before switching.')
  await h.authenticated?.()
  const fresh = cursor.generation !== generation
  // Idle polls need no library scan, device write or transfer of cached history.
  if (h.poll && !fresh && !preview) {
    const page = await api('changes?after=' + cursor.after + '&limit=1')
    if (page.generation === generation && page.through === cursor.after) return ''
  }
  const remote = new Map<string, Change>()
  const remember = (row: Change) => remote.set(row.kind + ':' + row.id, row)
  if (!fresh) for (const row of await local('remote')) remember(row)
  if (!preview) {
    await set('device', device)
    await api('devices/' + device, { label: 'Praxiano' }, 'PUT')
  }
  let finishing = false
  let after = fresh ? 0 : cursor.after
  async function pull(snapshot: boolean) {
    let through: number | undefined
    do {
      const page = await api(
        (snapshot ? 'snapshot' : 'changes') + '?after=' + after + (through == null ? '' : '&through=' + through),
      )
      if (
        page.generation !== generation ||
        page.next < after ||
        (page.next === after && page.next !== page.through)
      )
        throw Error('Sync snapshot changed. Retry.')
      through = page.through
      for (const event of page.events) {
        if (finishing && event.device !== device) h.followUp?.()
        remember(event)
      }
      if (!preview)
        await local('page', {
          events: page.events,
          clear: snapshot && after === 0,
          cursor: {
            instance: info.instance, generation, after: page.next,
            // Publish counts only for a complete snapshot, never a partial page.
            snapshot: finishing && page.next === through
              ? serverSnapshot(remote.values())
              : fresh ? undefined : cursor.snapshot,
          },
        })
      after = page.next
    } while (after !== through)
  }
  await pull(fresh)
  const bases = new Map<string, any>((await local('bases')).map((r: any) => [r.key, JSON.parse(r.data)]))
  const writes = new Map<string, any>()
  function base(key: string, data: any) {
    if (!same(bases.get(key), data)) {
      writes.set(key, data)
      bases.set(key, data)
    }
  }
  async function flush() {
    if (!writes.size) return
    await local(
      'base',
      [...writes].map(([key, data]) => ({ key, data })),
    )
    writes.clear()
  }
  let inventory: LocalSong[] = await local('inventory')
  const songs = inventory.filter((s) => selected(s.path))
  const remoteSongs: Change[] = []
  const byPath = new Map<string, Change>()
  for (const row of remote.values()) {
    if (row.kind !== 'song' || row.deleted) continue
    remoteSongs.push(row)
    byPath.set(row.data.path.toLowerCase(), row)
  }
  const known = new Set<string>()
  const paths = new Set<string>()
  for (const song of inventory) {
    const prior = bases.get('song:' + song.local)
    if (prior) known.add(prior.id)
    paths.add(song.path.toLowerCase())
  }
  const unpinned = new Set(await local('unpinned'))
  const incoming = remoteSongs.filter(
    (r) =>
      !unpinned.has(r.id) &&
      selected(r.data.path) &&
      !known.has(r.id) &&
      !paths.has(r.data.path.toLowerCase()),
  )
  const conflicts: string[] = []
  let uploaded = 0,
    downloaded = 0,
    applied = 0
  if (preview) {
    h.previewCounts?.(serverSnapshot(remote.values()))
    let matched = 0, bytes = 0, collisions = 0
    for (const song of songs) {
      const other = byPath.get(song.path.toLowerCase())
      if (other?.data.digest === song.digest) matched++
      else {
        bytes += song.size
        if (other) collisions++
      }
    }
    return (
      songs.length +
      ' local songs, ' +
      matched +
      ' matches, ' +
      collisions +
      ' name conflicts. ' +
      (options.progressOnly
        ? 'Progress only.'
        : (bytes / 1048576).toFixed(1) + ' MiB maximum upload, ' + incoming.length + ' downloads.')
    )
  }
  const pending: any[] = []
  async function send() {
    while (pending.length) {
      const batch = pending.splice(0, 100)
      const { results } = await api('operations', { generation, device, operations: batch.map((p) => p.op) })
      for (const [i, p] of batch.entries()) {
        const result = results[i]
        if (!['accepted', 'duplicate'].includes(result.status)) {
          conflicts.push(p.label + ' · ' + (result.error || result.status))
          continue
        }
        remember({ ...p.op, ...result })
        p.done?.(result.version)
      }
      await flush()
    }
  }
  let size = 0
  async function push(
    kind: string,
    id: string,
    base: number,
    data: any,
    label: string,
    done?: (v: number) => void,
  ) {
    const record = { kind, id, base, data }
    const text = JSON.stringify(record)
    const length = utf8.encode(text).length + 100
    if (length > 950000) {
      conflicts.push(label + ' · record too large')
      return
    }
    if (pending.length === 100 || size + length > 950000) {
      await send()
      size = 0
    }
    size += length
    pending.push({ op: { ...record, op: await hash(device + text) }, label, done })
  }
  const linked = new Map<string, LocalSong>()
  const available = new Set(remoteSongs.map((s) => s.data.digest))
  if (!options.progressOnly) {
    const check = [...new Set(songs.map((s) => s.digest).filter((key) => !available.has(key)))]
    for (let i = 0; i < check.length; i += 100) {
      const hashes = check.slice(i, i + 100)
      const { missing } = await api('blobs/missing', { hashes })
      for (const digest of hashes) if (!missing.includes(digest)) available.add(digest)
    }
  }
  for (const song of songs) {
    signal?.throwIfAborted()
    const key = 'song:' + song.local
    const prior = bases.get(key)
    const other = prior ? remote.get('song:' + prior.id) : byPath.get(song.path.toLowerCase())
    const data = { path: song.path, digest: song.digest }
    if (other?.deleted) {
      conflicts.push(song.path + ' · deleted on server')
      continue
    }
    if (other && same(data, other.data)) {
      linked.set(other.id, song)
      base(key, { id: other.id, version: other.version, ...data })
      continue
    }
    if (other && (!prior || prior.version !== other.version)) {
      if (
        prior &&
        prior.path === song.path &&
        prior.digest === song.digest &&
        other.data.digest === song.digest &&
        selected(other.data.path) &&
        !options.progressOnly &&
        !h.busy(song.absolute) &&
        !paths.has(other.data.path.toLowerCase())
      ) {
        await local('rename', { ...song, path: song.absolute, to: other.data.path })
        const to =
          song.absolute.slice(0, -song.path.length) +
          other.data.path.split('/').join(song.absolute.includes('\\') ? '\\' : '/')
        h.libraryChanged?.()
        h.moved(song.absolute, to)
        song.absolute = to
        song.path = other.data.path
        linked.set(other.id, song)
        base(key, { id: other.id, version: other.version, ...other.data })
      } else if (
        !options.progressOnly &&
        !h.busy(song.absolute) &&
        other.data.digest !== song.digest &&
        selected(other.data.path)
      ) {
        // Divergent bytes always keep their own history. Detach the local
        // revision under a new ID before importing the server copy.
        const conflictName = song.path.replace(/(\.[^.]+)$/, ' (local ' + song.digest.slice(0, 8) + ')$1')
        if (paths.has(conflictName.toLowerCase()) || byPath.has(conflictName.toLowerCase())) {
          conflicts.push(song.path + ' · rename the local copy to resolve')
          continue
        }
        await local('rename', { path: song.absolute, digest: song.digest, to: conflictName })
        const to =
          song.absolute.slice(0, -song.path.length) +
          conflictName.split('/').join(song.absolute.includes('\\') ? '\\' : '/')
        h.libraryChanged?.()
        h.moved(song.absolute, to)
        song.absolute = to
        song.path = conflictName
        base(key, { id: crypto.randomUUID(), version: 0, path: conflictName, digest: song.digest })
        await flush()
        incoming.push(other)
        conflicts.push(conflictName + ' · both revisions kept')
      } else conflicts.push(song.path + ' · different name or revision')
      continue
    }
    if (options.progressOnly) continue
    if (!other && prior?.version) {
      conflicts.push(song.path + ' · missing after restore')
      continue
    }
    const id = prior?.id || crypto.randomUUID()
    if (!prior) base(key, { id, version: 0, ...data })
    if (!available.has(song.digest)) {
      if (song.size > info.maxMidi) {
        conflicts.push(song.path + ' · MIDI too large')
        continue
      }
      {
        const raw = await local('read', { path: song.absolute })
        const bytes = base64ToBytes(raw)
        if ((await hash(bytes)) !== song.digest) throw Error('Song changed. Retry sync.')
        const result = await api('blobs/' + song.digest, bytes, 'PUT')
        if (result.invalid) {
          conflicts.push(song.path + ' · invalid MIDI')
          continue
        }
        uploaded++
        h.status?.('Uploaded ' + uploaded + ' songs')
      }
      available.add(song.digest)
    }
    await push('song', id, prior?.version || 0, data, song.path, (v) => {
      base(key, { id, version: v, ...data })
      linked.set(id, song)
    })
  }
  await flush()
  await send()
  if (!options.progressOnly)
    for (const r of incoming) {
      const { path, digest } = r.data
      if (!/^[a-f0-9]{64}$/.test(digest)) throw Error('Invalid digest.')
      const bytes = await api('blobs/' + digest)
      if ((await hash(bytes)) !== digest) throw Error('Download verification failed.')
      await local('import', { path, bytes: bytesToBase64(bytes) })
      h.libraryChanged?.()
      downloaded++
      h.status?.('Downloaded ' + downloaded + ' songs')
    }
  if (downloaded) {
    inventory = await local('inventory')
    const files = new Map(inventory.map(s => [s.path, s]))
    for (const r of incoming) {
      const song = files.get(r.data.path)
      if (song && song.digest === r.data.digest) {
        linked.set(r.id, song)
        base('song:' + song.local, { id: r.id, version: r.version, ...r.data })
      }
    }
    await flush()
  }
  const takes = new Map<string, Change[]>()
  const attempts = new Map<string, any>()
  for (const attempt of await local('attempts')) {
    // Older exercises use timestamp/seed. Keep their local ID and use a
    // deterministic wire ID so a downloaded copy is never counted twice.
    const key = /^[a-zA-Z0-9_-]{1,128}$/.test(attempt.id)
      ? attempt.id : 'exercise-' + await hash(attempt.id)
    attempts.set(key, { ...attempt, id: key })
  }
  let received: unknown[] = []
  async function saveAttempts() {
    signal?.throwIfAborted()
    await local('saveAttempts', received)
    applied += received.length
    received = []
  }
  for (const r of remote.values()) {
    if (r.kind === 'take') {
      const list = takes.get(r.data.song) ?? []
      list.push(r)
      takes.set(r.data.song, list)
    }
    if (r.kind === 'attempt' && !attempts.has(r.id)) {
      received.push(r.data)
      if (received.length === 100) await saveAttempts()
    }
  }
  if (received.length) await saveAttempts()
  for (const [id, attempt] of attempts)
    if (!remote.has('attempt:' + id)) {
      const { source, played, ...data } = attempt
      await push('attempt', id, 0, data, 'Exercise')
    }
  // The UI library is refreshed only after sync. Include newly downloaded
  // lesson partners immediately, and build the index only if a link needs it.
  let absolutePaths: Set<string> | undefined
  function hasPath(path: string) {
    absolutePaths ??= new Set(inventory.map(song => song.absolute))
    return absolutePaths.has(path)
  }
  for (const [id, s] of linked) {
    signal?.throwIfAborted()
    const ref = { song: id, digest: s.digest }
    const added = new Map<number, SessionRecord>()
    const existing = new Set<string>()
    const reset = remote.get('reset:' + id)
    if (reset) {
      conflicts.push(s.path + ' · history reset requires review')
      continue
    }
    if (s.history) {
      const history: SongHistory = await local('history', { path: s.absolute, digest: s.digest })
      for (const session of history.sessions ?? [])
        for (const [index, t] of (session.takes ?? []).entries()) {
          if (t.trial) continue
          const { played, syncId, ...take } = t
          const data = { ...ref, session: session.id, notes: session.notes, take }
          const key =
            syncId && (!remote.has('take:' + syncId) || remote.get('take:' + syncId)?.data.song === id)
              ? syncId
              : await hash(JSON.stringify([data, index]))
          existing.add(key)
          if (!remote.has('take:' + key)) await push('take', key, 0, data, s.path)
        }
    }
    for (const r of takes.get(id) ?? []) {
      if (existing.has(r.id) || r.data.digest !== s.digest) continue
      const { session, notes, take } = r.data
      const group: SessionRecord = added.get(session) ?? { id: session, notes, takes: [] }
      group.takes.push({ ...take, syncId: r.id })
      added.set(session, group)
    }
    const patch: any = { path: s.absolute, digest: s.digest, sessions: [...added.values()] }
    for (const kind of ['checkpoint', 'marks']) {
      const key = kind + ':' + id,
        prev = bases.get(key),
        other = remote.get(key)
      const current =
        kind === 'checkpoint'
          ? s.progress
            ? { ...ref, at: s.saved, progress: JSON.parse(s.progress) }
            : null
          : { ...ref, ...(await h.marks(s)) }
      if (other && other.data.digest !== s.digest) {
        conflicts.push(s.path + ' · old ' + kind)
        continue
      }
      if (other && same(current, other.data)) {
        base(key, current)
        continue
      }
      const blank =
        !current ||
        (kind === 'marks' &&
          !current.favourite &&
          !current.tags.length &&
          !current.tempo &&
          !current.pair &&
          current.grade == null)
      if (other && !same(prev, other.data)) {
        if (h.busy(s.absolute)) continue
        const choice =
          (!prev && blank) || same(prev, current)
            ? 'remote'
            : await h.choose?.(s.path + ' · ' + kind, current, other.data)
        if (choice === 'remote') {
          if (kind === 'checkpoint') patch.checkpoint = { ...other.data, at: Math.max(other.data.at, s.saved || 0) }
          else await h.marks(s, other.data, hasPath)
          base(key, other.data)
        } else if (choice === 'local' && current) {
          await push(kind, id, other.version, current, s.path, () => base(key, current))
        } else conflicts.push(s.path + ' · ' + kind + ' changed on both devices')
      } else if (current && (!blank || prev) && !same(prev, current)) {
        await push(kind, id, other?.version ?? 0, current, s.path, () => base(key, current))
      }
    }
    if ((added.size || patch.checkpoint) && h.busy(s.absolute)) {
      conflicts.push(s.path + ' · close the song to receive progress')
      if (patch.checkpoint) writes.delete('checkpoint:' + id)
    } else if (added.size || patch.checkpoint) {
      await local('apply', patch)
      h.invalidate(s.absolute)
      applied++
    }
  }
  await send()
  await flush()
  finishing = true
  await pull(false)
  if (conflicts.length) h.review?.()
  await api('ack', { generation, device, cursor: after })
  return (
    uploaded +
    ' uploaded, ' +
    downloaded +
    ' downloaded, ' +
    applied +
    ' progress updates.' +
    (conflicts.length ? ' Review ' + conflicts.length + ': ' + conflicts.slice(0, 4).join(', ') : '')
  )
}

import type { Change, LocalSong, SyncCall } from './local'
import type { SongHistory, SessionRecord } from '../practice/history'

export interface Options {
  url: string
  token: string
  folder: string
  progressOnly: boolean
}
export class SyncAuthError extends Error {}
export interface Hooks {
  poll?: boolean
  followUp?: () => void
  review?: () => void
  local: SyncCall
  authenticated?: () => Promise<void>
  busy: (path: string) => boolean
  moved: (from: string, to: string) => void
  marks: (song: LocalSong, value?: any) => any
  choose?: (name: string, local: any, remote: any) => Promise<string>
  invalidate: (path: string) => void
  status?: (message: string) => void
}
const same = (a: any, b: any) => JSON.stringify(a) === JSON.stringify(b)
const utf8 = new TextEncoder()
async function hash(data: Uint8Array | string) {
  const bytes = typeof data === 'string' ? utf8.encode(data) : Uint8Array.from(data)
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))]
    .map((n) => n.toString(16).padStart(2, '0'))
    .join('')
}
function encode(bytes: Uint8Array) {
  let s = ''
  for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768))
  return btoa(s)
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
      body: binary ? Uint8Array.from(input) : JSON.stringify(input),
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
          cursor: { instance: info.instance, generation, after: page.next },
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
  const inventory: LocalSong[] = await local('inventory')
  const songs = inventory.filter((s) => selected(s.path))
  const remoteSongs = [...remote.values()].filter((r) => r.kind === 'song')
  const byPath = new Map(remoteSongs.filter((r) => !r.deleted).map((r) => [r.data.path.toLowerCase(), r]))
  const known = new Set(inventory.map((s) => bases.get('song:' + s.local)?.id))
  const paths = new Set(inventory.map((s) => s.path.toLowerCase()))
  const unpinned = new Set(await local('unpinned'))
  const incoming = remoteSongs.filter(
    (r) =>
      !r.deleted &&
      !unpinned.has(r.id) &&
      selected(r.data.path) &&
      !known.has(r.id) &&
      !paths.has(r.data.path.toLowerCase()),
  )
  const conflicts: string[] = []
  let uploaded = 0,
    downloaded = 0,
    applied = 0
  const matched = songs.filter((s) => byPath.get(s.path.toLowerCase())?.data.digest === s.digest)
  const matches = new Set(matched)
  if (preview) {
    const bytes = songs.reduce((a, b) => a + b.size, 0) - matched.reduce((a, b) => a + b.size, 0)
    const collisions = songs.filter((s) => byPath.has(s.path.toLowerCase()) && !matches.has(s)).length
    return (
      songs.length +
      ' local songs, ' +
      matched.length +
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
        h.moved(song.absolute, to)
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
        const bytes = Uint8Array.from(atob(raw), (c) => c.charCodeAt(0))
        if ((await hash(bytes)) !== song.digest) throw Error('Song changed. Retry sync.')
        const result = await api('blobs/' + song.digest, bytes, 'PUT')
        if (result.invalid) {
          conflicts.push(song.path + ' · invalid MIDI')
          continue
        }
        h.status?.('Uploaded ' + ++uploaded + ' songs')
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
      await local('import', { path, bytes: encode(bytes) })
      h.status?.('Downloaded ' + ++downloaded + ' songs')
    }
  if (downloaded) {
    const files = new Map<string, LocalSong>((await local('inventory')).map((s: LocalSong) => [s.path, s]))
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
  for (const r of remote.values()) {
    if (r.kind === 'take') {
      const list = takes.get(r.data.song) ?? []
      list.push(r)
      takes.set(r.data.song, list)
    }
    if (r.kind === 'attempt' && !attempts.has(r.id)) {
      await local('attempt', r.data)
      applied++
    }
  }
  for (const [id, attempt] of attempts)
    if (!remote.has('attempt:' + id)) {
      const { source, played, ...data } = attempt
      await push('attempt', id, 0, data, 'Exercise')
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
          else await h.marks(s, other.data)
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

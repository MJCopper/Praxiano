import { sharedVersion } from '../../server/shared'
import { agreement, fingerprint, portableMarks } from './agreement'
import { nativeFormats, sourceExtension, syncSource } from './formats'
import { newReport, record, remoteMetrics, verifyFiles, type Metrics, type Report } from './diagnostics'
import { base64ToBytes, bytesToBase64 } from '../utils/base64'
import type { Change, LocalSong, SyncCall } from './local'
import type { SongHistory, SessionRecord } from '../practice/history'

export interface Options {
  url: string
  token: string
  folder: string
  progressOnly: boolean
  label?: string
}
export class SyncAuthError extends Error {}
export type SyncCounts = Record<'song' | 'take' | 'checkpoint' | 'attempt', number>
export interface Snapshot {
  counts: SyncCounts
  at: number
  metrics?: Metrics
}

// Resets retain the audit trail. Totals must count the current generation only.
function currentProgress(row: Change, remote: Map<string, Change>) {
  if (row.kind !== 'take' && row.kind !== 'checkpoint') return true
  if (row.kind === 'checkpoint' && row.data.digest !== remote.get('song:' + row.data.song)?.data.digest)
    return false
  return (row.data.epoch ?? 0) === (remote.get('reset:' + row.data.song)?.version ?? 0)
}

function serverSnapshot(remote: Map<string, Change>): Snapshot {
  const counts: SyncCounts = { song: 0, take: 0, checkpoint: 0, attempt: 0 }
  for (const row of remote.values()) {
    if (!currentProgress(row, remote)) continue
    const { kind, deleted } = row
    if (!deleted && (kind === 'song' || kind === 'take' || kind === 'checkpoint' || kind === 'attempt'))
      counts[kind]++
  }
  return {
    counts,
    at: Date.now(),
    metrics: remoteMetrics(remote.values(), (row) => currentProgress(row, remote)),
  }
}

export interface Hooks {
  report?: Report
  verify?: boolean
  wifiDeferred?: boolean
  platform?: string
  version?: string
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
  if (
    bytes.buffer instanceof ArrayBuffer &&
    bytes.byteOffset === 0 &&
    bytes.byteLength === bytes.buffer.byteLength
  )
    return bytes.buffer
  return bytes.slice().buffer
}

function validPath(path: string) {
  return (
    typeof path === 'string' &&
    syncSource(path) &&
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
  const report = h.report ?? newReport()
  const verify = preview && h.verify
  const skipMidi = options.progressOnly || h.wifiDeferred
  const deferred = options.progressOnly ? 'excluded' : h.wifiDeferred ? 'wifi' : undefined
  report.folder = options.folder
  report.progressOnly = options.progressOnly
  const url = serverUrl(options.url)
  const folder = options.folder.trim().replace(/^\/+|\/+$/g, '')
  const inScope = (path: string) => validPath(path) && (!folder || path.startsWith(folder + '/'))
  const meta = (key: string) => local('meta', { key })
  const set = (key: string, value: string) => local('set', { key, value })
  async function api(route: string, input?: any, method = input === undefined ? 'GET' : 'POST') {
    signal?.throwIfAborted()
    const binary = input instanceof Uint8Array
    const response = await fetch(url + '/api/v2/' + route, {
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
    if (route === 'info' && response.status === 404)
      throw Error('Check the server address and update Praxiano Server to version 2.')
    if (!response.ok) throw Error('Sync request failed (' + response.status + ').')
    if (route.startsWith('blobs/') && method === 'GET') {
      if (Number(response.headers.get('content-length')) > 16777216) throw Error('File too large')
      return new Uint8Array(await response.arrayBuffer())
    }
    return response.json()
  }
  const start = performance.now()
  const info = await api('info')
  report.latency = Math.round(performance.now() - start)
  report.version = info.version || ''
  report.protocol = info.protocol
  if (info.protocol !== 2 || !info.instance || !info.generation) throw Error('Unsupported sync server.')
  if (!Number.isInteger(info.schema) || info.schema !== sharedVersion)
    throw Error('Update Praxiano Server to version 2.2 before syncing.')
  const formats = new Set<string>(Array.isArray(info.formats) ? info.formats : nativeFormats)
  const selected = (path: string) => inScope(path) && formats.has(sourceExtension(path))
  const device = (await meta('device')) || crypto.randomUUID()
  const generation = info.generation
  const cursor = JSON.parse((await meta('cursor')) || '{}')
  if (cursor.instance && cursor.instance !== info.instance)
    throw Error('Different server. Disconnect before switching.')
  if (!preview) await h.authenticated?.()
  report.device = device
  const fresh = verify || cursor.generation !== generation || cursor.sharedSchema !== sharedVersion
  async function diagnostics() {
    if (!info.diagnostics || !h.report) return
    try {
      const data = await api('diagnostics')
      if (data.instance === info.instance && data.generation === generation && Array.isArray(data.devices))
        report.info = data
    } catch (error) {
      if (signal?.aborted) throw error
      // Optional telemetry must never make an acknowledged transfer fail.
    }
  }
  // Idle polls need no library scan, device write or transfer of cached history.
  if (h.poll && !fresh && !preview) {
    const page = await api('changes?after=' + cursor.after + '&limit=1')
    if (page.generation === generation && page.through === cursor.after) return ''
  }
  const remote = new Map<string, Change>()
  const remember = (row: Change) => {
    if (row.kind === 'purge') {
      remote.delete('song:' + row.id)
      for (const [key, event] of remote) if (event.data?.song === row.id) remote.delete(key)
    }
    remote.set(row.kind + ':' + row.id, row)
  }
  if (!fresh) for (const row of await local('remote')) remember(row)
  if (!preview) {
    await set('device', device)
    await api(
      'devices/' + device,
      { label: options.label?.trim() || h.platform || 'Praxiano', platform: h.platform, version: h.version },
      'PUT',
    )
  }
  let finishing = false
  let after = fresh ? 0 : cursor.after
  async function pull(snapshot: boolean) {
    let through: number | undefined
    do {
      const page = await api(
        (snapshot ? 'snapshot' : 'changes') +
          '?after=' +
          after +
          (through == null ? '' : '&through=' + through),
      )
      if (
        page.generation !== generation ||
        !Number.isSafeInteger(page.next) ||
        !Number.isSafeInteger(page.through) ||
        (through !== undefined && through !== page.through) ||
        page.next > page.through ||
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
            instance: info.instance,
            generation,
            after: page.next,
            // An interrupted initial snapshot must restart before cached rows can be reused.
            sharedSchema: snapshot ? undefined : sharedVersion,
            // Publish counts only for a complete snapshot, never a partial page.
            snapshot: finishing && page.next === through ? serverSnapshot(remote) : undefined,
          },
        })
      after = page.next
    } while (after !== through)
  }
  await pull(fresh)
  if (fresh && !preview) {
    // Keep the cursor incomplete until every historical file revision is durable.
    let offset = 0
    while (offset < after) {
      const page = await api('revisions?after=' + offset + '&through=' + after)
      if (
        page.generation !== generation ||
        !Number.isSafeInteger(page.next) ||
        page.through !== after ||
        page.instance !== info.instance ||
        !Array.isArray(page.revisions) ||
        page.next <= offset ||
        page.next > after
      )
        throw Error('Revision snapshot changed. Retry sync.')
      if (page.revisions.length) await local('revisions', page.revisions)
      offset = page.next
    }
    await set(
      'cursor',
      JSON.stringify({ instance: info.instance, generation, after, sharedSchema: sharedVersion }),
    )
  }
  const bases = new Map<string, any>((await local('bases')).map((r: any) => [r.key, r.data]))
  const writes = new Map<string, any>()
  function base(key: string, value: any) {
    const data = agreement(key, value)
    if (!same(bases.get(key), data)) {
      writes.set(key, data)
      bases.set(key, data)
    }
  }
  async function flush() {
    if (preview || !writes.size) return
    await local(
      'base',
      [...writes].map(([key, data]) => ({ key, data })),
    )
    writes.clear()
  }
  let inventory: LocalSong[] = await local('inventory')
  const unsupported = inventory.filter((s) => !s.removed && inScope(s.path) && !selected(s.path))
  for (const song of unsupported) record(report, 'excluded', song.path + ' · update server for MusicXML')
  const warning = unsupported.length
    ? ' Update Praxiano Server for MusicXML. ' + unsupported.length + ' scores skipped.'
    : ''
  const selectedSongs = inventory.filter((s) => selected(s.path))
  const songs = selectedSongs.filter((s) => !s.removed)
  const remoteSongs: Change[] = []
  const byPath = new Map<string, Change>()
  for (const row of remote.values()) {
    if (row.kind !== 'song' || row.deleted) continue
    remoteSongs.push(row)
    byPath.set(row.data.path.normalize('NFC').toLowerCase(), row)
  }
  const known = new Set<string>()
  const paths = new Set<string>()
  for (const song of inventory) {
    const prior = bases.get('song:' + song.local)
    if (prior) known.add(prior.id)
    else if (song.uid) known.add(song.uid)
    paths.add(song.path.normalize('NFC').toLowerCase())
  }
  const unpinned = new Set(await local('unpinned'))
  const replacements = new Map<string, LocalSong>()
  const incoming = remoteSongs.filter(
    (r) =>
      !unpinned.has(r.id) &&
      selected(r.data.path) &&
      !known.has(r.id) &&
      !paths.has(r.data.path.normalize('NFC').toLowerCase()),
  )
  const conflicts: string[] = []
  const conflict = (message: string) => {
    conflicts.push(message)
    record(report, 'conflict', message)
  }
  let uploaded = 0,
    downloaded = 0,
    applied = 0,
    replaced = 0
  let matched = 0,
    bytes = 0,
    collisions = 0
  if (preview) {
    h.previewCounts?.(serverSnapshot(remote))
    for (const song of songs) {
      const other = byPath.get(song.path.normalize('NFC').toLowerCase())
      if (other?.data.digest === song.digest) matched++
      else {
        const prior = bases.get('song:' + song.local)
        const server = prior && remote.get('song:' + prior.id)
        if (server && prior.digest === song.digest && prior.version !== server.version) continue
        bytes += song.size
        if (other && (!prior || prior.version !== other.version)) collisions++
      }
    }
    const selectedRemote = remoteSongs.filter((r) => selected(r.data.path))
    for (const row of selectedRemote)
      if (unpinned.has(row.id)) record(report, 'excluded', row.data.path + ' · removed locally')
    if (verify) {
      await verifyFiles(
        report,
        songs,
        selectedRemote,
        async (s) => hash(base64ToBytes(await local('read', { path: s.absolute }))),
        async (hashes) => {
          if (info.diagnostics) return (await api('blobs/verify', { hashes })).invalid
          if (h.wifiDeferred) throw Error('Connect to Wi-Fi to verify this older server.')
          const invalid = []
          for (const key of hashes) {
            if (!/^[a-f0-9]{64}$/.test(key)) throw Error('Invalid server checksum.')
            if ((await hash(await api('blobs/' + key))) !== key) invalid.push(key)
          }
          return invalid
        },
        signal,
        h.status,
      )
      for (const r of remote.values()) {
        if (r.deleted || !currentProgress(r, remote) || !['take', 'marks', 'checkpoint'].includes(r.kind))
          continue
        const song = remote.get('song:' + r.data.song)
        if (!song) record(report, 'integrity', r.kind + ' · missing song ' + r.data.song)
      }
    }
  }
  const pending: any[] = []
  async function send() {
    while (pending.length) {
      const batch = pending.splice(0, 100)
      report.checking =
        batch[0].label +
        (batch.length > 1 ? ' and ' + (batch.length - 1) + ' more' : '') +
        ' · sending updates'
      const { results } = await api('operations', { generation, device, operations: batch.map((p) => p.op) })
      report.checking = ''
      for (const [i, p] of batch.entries()) {
        const result = results[i]
        if (!['accepted', 'duplicate'].includes(result.status)) {
          const message = p.label + ' · ' + (result.error || result.status)
          if (result.status === 'rejected') record(report, 'failed', message)
          conflict(message)
          continue
        }
        if (p.op.kind !== 'song') report.sent++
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
    flags?: { deleted?: boolean; restore?: boolean },
  ) {
    if (preview) {
      record(report, 'send', label + ' · ' + kind)
      return
    }
    const operation = { kind, id, base, data, ...flags }
    const text = JSON.stringify(operation)
    const length = utf8.encode(text).length + 100
    if (length > 950000) {
      conflict(label + ' · record too large')
      return
    }
    if (pending.length === 100 || size + length > 950000) {
      await send()
      size = 0
    }
    size += length
    pending.push({ op: { ...operation, op: await hash(device + text) }, label, done })
  }
  const linked = new Map<string, LocalSong>()
  const available = new Set(remoteSongs.map((s) => s.data.digest))
  if (!skipMidi && !preview) {
    const check = [...new Set(songs.map((s) => s.digest).filter((key) => !available.has(key)))]
    for (let i = 0; i < check.length; i += 100) {
      const hashes = check.slice(i, i + 100)
      const { missing } = await api('blobs/missing', { hashes })
      const absent = new Set<string>(missing)
      for (const digest of hashes) if (!absent.has(digest)) available.add(digest)
    }
  }
  if (!skipMidi)
    for (const item of await local('purges')) {
      if (!selected(item.path) || remote.has('purge:' + item.id)) continue
      const song = remote.get('song:' + item.id)
      if (!song?.deleted || song.version !== item.version) {
        conflict(item.path + ' · deletion changed on another device')
        continue
      }
      await push(
        'purge',
        item.id,
        0,
        { deletedVersion: item.version, confirm: true },
        item.path + ' · permanently delete',
      )
    }
  const binChanges: { trash: LocalSong[]; restore: LocalSong[] } = { trash: [], restore: [] }
  for (const song of selectedSongs) {
    signal?.throwIfAborted()
    const key = 'song:' + song.local
    const prior = bases.get(key)
    const purged = prior && remote.get('purge:' + prior.id)
    if (purged) {
      if (skipMidi) continue
      if (
        h.busy(song.absolute) ||
        prior.digest !== song.digest ||
        prior.path !== song.path ||
        (!song.removed && prior.deleted) ||
        Math.max(song.practicedAt ?? 0, song.saved ?? 0) > purged.data.deletedAt ||
        (song.lesson && prior.signature !== fingerprint(song.lesson)) ||
        prior.version + (prior.deleted ? 0 : 1) !== purged.data.deletedVersion
      ) {
        conflict(song.path + ' · removed on server, local changes retained')
        continue
      }
      record(report, 'receive', song.path + ' · permanently deleted')
      if (!preview) {
        const items = [{ path: song.absolute, digest: song.digest }]
        if (!song.removed) await local('manage', { op: 'trash', items })
        await local('manage', { op: 'purge', items, received: true })
        h.invalidate(song.absolute)
        h.libraryChanged?.()
      }
      continue
    }
    const other = prior
      ? remote.get('song:' + prior.id)
      : (song.uid && remote.get('song:' + song.uid)) || byPath.get(song.path.normalize('NFC').toLowerCase())
    // A filename is a location, not a durable source of credits. Publish the
    // indexed fields even for a plain import, using its stable sync identity.
    const songId = prior?.id || other?.id || song.uid || crypto.randomUUID()
    const lesson = song.lesson ?? {
      id: songId,
      digest: song.digest,
      revision: 1,
      artist: song.artist ?? '',
      title: song.title ?? song.scoreTitle ?? '',
      category: '',
      difficulty: song.listedDifficulty ?? '',
      simple: song.listedDifficulty === 'Simple',
      workId: song.workKey,
      arrangement: song.arrangement ?? '',
      workTitle: song.workTitle ?? '',
    }
    const data = { path: song.path, digest: song.digest, lesson }
    if (
      !prior &&
      song.lesson?.custom &&
      other?.data.lesson &&
      other.data.digest === song.digest &&
      !same(song.lesson, other.data.lesson)
    ) {
      conflict(song.path + ' · different metadata on first sync')
      continue
    }
    const localEdit = prior && song.lesson && prior.signature !== fingerprint(song.lesson)
    if (
      other &&
      prior &&
      other.version !== prior.version &&
      localEdit &&
      !same(song.lesson, other.data.lesson) &&
      (other.data.digest !== song.digest ||
        other.deleted ||
        prior.signature !== fingerprint(other.data.lesson))
    ) {
      conflict(song.path + ' · metadata changed on both devices')
      continue
    }
    if (song.removed || other?.deleted || prior?.deleted) {
      if (!prior?.version) {
        if (!song.removed) conflict(song.path + ' · no shared revision')
        continue
      }
      if (!other) {
        conflict(song.path + ' · missing server record')
        continue
      }
      if (!!song.removed === !!other.deleted) {
        if (song.removed) {
          base(key, { ...prior, deleted: true, version: other.version })
          continue
        }
      } else {
        if (skipMidi) {
          record(report, deferred!, song.path)
          continue
        }
        if (h.busy(song.absolute)) {
          conflict(song.path + ' · close this song first')
          continue
        }
        const label =
          song.path +
          (!song.removed
            ? prior.deleted
              ? ' · restore everywhere'
              : ' · move to Recycle Bin'
            : prior.deleted
              ? ' · restore here'
              : ' · delete everywhere')
        if (other.version === prior.version && !!prior.deleted === !!other.deleted) {
          if (song.digest !== prior.digest || song.path !== prior.path) {
            conflict(song.path + ' · restore and sync changes first')
            continue
          }
          await push(
            'song',
            prior.id,
            prior.version,
            data,
            label,
            (version) => base(key, { id: prior.id, version, ...data, deleted: !!song.removed }),
            song.removed ? { deleted: true } : { restore: true },
          )
        } else if (
          !!song.removed === !!prior.deleted &&
          song.digest === other.data.digest &&
          song.path === other.data.path &&
          !!other.deleted !== !!prior.deleted
        ) {
          if (preview) record(report, 'receive', label)
          else binChanges[other.deleted ? 'trash' : 'restore'].push(song)
        } else conflict(song.path + ' · deletion conflicts with a newer revision')
        continue
      }
    }
    // An acknowledged, unchanged local copy can follow a new server revision.
    // Recheck the digest in the write transaction after fetching the blob.
    if (
      other &&
      prior?.version &&
      prior.version !== other.version &&
      prior.path === song.path &&
      prior.digest === song.digest &&
      other.data.digest !== song.digest
    ) {
      const destination = other.data.path
      if (
        !selected(destination) ||
        (destination !== song.path && paths.has(destination.normalize('NFC').toLowerCase()))
      ) {
        conflict(song.path + ' · destination unavailable')
      } else if (skipMidi) record(report, deferred!, destination)
      else if (h.busy(song.absolute)) conflict(song.path + ' · close the song to receive the update')
      else {
        replacements.set(other.id, song)
        incoming.push(other)
      }
      continue
    }
    if (
      other &&
      !prior &&
      other.data.path === song.path &&
      other.data.digest === song.digest &&
      !other.data.lesson
    ) {
      base(key, { id: other.id, version: other.version, ...other.data })
      linked.set(other.id, song)
      if (!skipMidi)
        await push('song', other.id, other.version, data, song.path, (version) =>
          base(key, { id: other.id, version, ...data }),
        )
      continue
    }
    if (
      other &&
      other.data.path === song.path &&
      other.data.digest === song.digest &&
      (same(data, other.data) || (other.data.lesson && (!prior || prior.version !== other.version)))
    ) {
      if (other.data.lesson && !same(lesson, other.data.lesson)) {
        if (prior && song.lesson?.custom && prior.signature !== fingerprint(song.lesson)) {
          conflict(song.path + ' · metadata changed on both devices')
          continue
        }
        if (preview) record(report, 'receive', song.path + ' · metadata')
        else {
          await local('lesson', { path: song.absolute, digest: song.digest, lesson: other.data.lesson })
          h.libraryChanged?.()
        }
      }
      linked.set(other.id, song)
      base(key, { id: other.id, version: other.version, ...other.data })
      continue
    }
    if (preview && other && (!prior || prior.version !== other.version)) {
      if (
        prior &&
        prior.path === song.path &&
        prior.digest === song.digest &&
        other.data.digest === song.digest &&
        selected(other.data.path) &&
        !paths.has(other.data.path.normalize('NFC').toLowerCase())
      ) {
        record(report, deferred ?? 'rename', song.path + ' → ' + other.data.path)
        if (!skipMidi) linked.set(other.id, song)
      } else conflict(song.path + ' · different name or revision')
      continue
    }
    if (other && (!prior || prior.version !== other.version)) {
      if (
        prior &&
        prior.path === song.path &&
        prior.digest === song.digest &&
        other.data.digest === song.digest &&
        selected(other.data.path) &&
        !skipMidi &&
        !h.busy(song.absolute) &&
        !paths.has(other.data.path.normalize('NFC').toLowerCase())
      ) {
        await local('rename', { ...song, path: song.absolute, to: other.data.path })
        const to =
          song.absolute.slice(0, -song.path.length) +
          other.data.path.split('/').join(song.absolute.includes('\\') ? '\\' : '/')
        h.libraryChanged?.()
        h.moved(song.absolute, to)
        if (!localEdit && other.data.lesson && !same(lesson, other.data.lesson))
          await local('lesson', { path: to, digest: song.digest, lesson: other.data.lesson })
        if (localEdit) {
          const merged = { ...data, path: other.data.path }
          await push('song', other.id, other.version, merged, merged.path, (version) =>
            base(key, { id: other.id, version, ...merged }),
          )
        }
        song.absolute = to
        song.path = other.data.path
        linked.set(other.id, song)
        base(key, { id: other.id, version: other.version, ...other.data })
      } else if (
        !skipMidi &&
        !h.busy(song.absolute) &&
        other.data.digest !== song.digest &&
        selected(other.data.path)
      ) {
        // Divergent bytes always keep their own history. Detach the local
        // revision under a new ID before importing the server copy.
        const conflictName = song.path.replace(/(\.[^.]+)$/, ' (local ' + song.digest.slice(0, 8) + ')$1')
        if (
          paths.has(conflictName.normalize('NFC').toLowerCase()) ||
          byPath.has(conflictName.normalize('NFC').toLowerCase())
        ) {
          conflict(song.path + ' · rename the local copy to resolve')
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
        conflict(conflictName + ' · both revisions kept')
      } else conflict(song.path + ' · different name or revision')
      continue
    }
    if (skipMidi) {
      record(report, deferred!, song.path + ' · upload')
      continue
    }
    if (!other && prior?.version) {
      conflict(song.path + ' · missing after restore')
      continue
    }
    const id = songId
    if (preview) {
      if (song.size > info.maxMidi) conflict(song.path + ' · file too large')
      else {
        record(
          report,
          other?.data.digest === song.digest ? (other.data.path === song.path ? 'send' : 'rename') : 'upload',
          song.path,
        )
        linked.set(id, song)
      }
      continue
    }
    if (!prior) base(key, { id, version: 0, ...data })
    if (!available.has(song.digest)) {
      if (song.size > info.maxMidi) {
        conflict(song.path + ' · file too large')
        continue
      }
      {
        report.checking = song.path + ' · upload'
        const raw = await local('read', { path: song.absolute })
        const bytes = base64ToBytes(raw)
        if ((await hash(bytes)) !== song.digest) throw Error('Song changed. Retry sync.')
        const result = await api('blobs/' + song.digest, bytes, 'PUT')
        report.checking = ''
        if (result.invalid) {
          record(report, 'failed', song.path + ' · invalid source')
          conflict(song.path + ' · invalid source')
          continue
        }
        report.uploaded = ++uploaded
        h.status?.('Uploaded ' + uploaded + ' songs')
      }
      available.add(song.digest)
    }
    await push('song', id, prior?.version || 0, data, song.path, (v) => {
      base(key, { id, version: v, ...data })
      linked.set(id, song)
    })
  }
  for (const op of ['trash', 'restore'] as const) {
    const changes = binChanges[op]
    if (!changes.length) continue
    if (changes.some((s) => h.busy(s.absolute))) throw Error('Close the song before syncing.')
    await local('manage', {
      op,
      items: changes.map((s) => ({
        path: s.absolute,
        digest: s.digest,
        removedAt: remote.get('song:' + bases.get('song:' + s.local)?.id)?.at,
      })),
    })
    for (const song of changes) {
      const key = 'song:' + song.local,
        prior = bases.get(key)
      const row = remote.get('song:' + prior.id)!
      base(key, { ...prior, version: row.version, deleted: op === 'trash' })
      h.invalidate(song.absolute)
    }
    h.libraryChanged?.()
    applied += changes.length
  }
  await flush()
  await send()
  if (preview || skipMidi) {
    const incomingIds = new Set(incoming.map((r) => r.id))
    for (const r of incoming) record(report, deferred ?? 'download', r.data.path)
    if (preview && !skipMidi)
      for (const r of remote.values()) {
        if (
          currentProgress(r, remote) &&
          incomingIds.has(r.data.song) &&
          ['take', 'marks', 'checkpoint'].includes(r.kind)
        )
          record(report, 'receive', remote.get('song:' + r.data.song)!.data.path + ' · ' + r.kind)
      }
  } else
    for (const r of incoming) {
      const { path, digest } = r.data
      report.checking = path + ' · download'
      if (!/^[a-f0-9]{64}$/.test(digest)) throw Error('Invalid digest.')
      const bytes = await api('blobs/' + digest)
      if ((await hash(bytes)) !== digest) throw Error('Download verification failed.')
      const old = replacements.get(r.id)
      if (old && h.busy(old.absolute)) {
        conflict(path + ' · close the song to receive the update')
        continue
      }
      await local('import', {
        path,
        bytes: bytesToBase64(bytes),
        lesson: r.data.lesson,
        previous: old && { from: old.absolute, digest: old.digest },
      })
      if (old) {
        replaced++
        h.invalidate(old.absolute)
        if (old.path !== path) {
          const to =
            old.absolute.slice(0, -old.path.length) +
            path.split('/').join(old.absolute.includes('\\') ? '\\' : '/')
          h.moved(old.absolute, to)
          h.invalidate(to)
        }
      }
      h.libraryChanged?.()
      report.downloaded = ++downloaded
      report.checking = ''
      h.status?.('Downloaded ' + downloaded + ' songs')
    }
  if (downloaded) {
    inventory = await local('inventory')
    const files = new Map(inventory.map((s) => [s.path, s]))
    for (const r of incoming) {
      const song = files.get(r.data.path)
      if (song && song.digest === r.data.digest) {
        linked.set(r.id, song)
        base('song:' + song.local, { id: r.id, version: r.version, ...r.data })
      }
    }
    await flush()
  }
  if (!skipMidi) {
    const policy: { folders: string[]; ids: Record<string, string>; days?: number } = await local('policy')
    const inFolder = (path: string) => inScope(path + '/folder.mid')
    const fold = (path: string) => path.normalize('NFC').toLowerCase()
    const byName = new Map<string, string>()
    const all = new Set<string>()
    for (const [key, r] of remote) {
      if (r.kind !== 'folder' || !inFolder(r.data.path)) continue
      all.add(key)
      if (!r.deleted) byName.set(fold(r.data.path), key)
    }
    const dirs = new Map<string, string>()
    for (const path of policy.folders) {
      if (!inFolder(path)) continue
      const own = 'folder:' + policy.ids[path]
      const key = remote.has(own) || bases.has(own) ? own : (byName.get(fold(path)) ?? own)
      if (!policy.ids[path]) throw Error('Folder is missing a library identity.')
      // A received song move may already have created the destination.
      if (!dirs.has(key) || own === key) dirs.set(key, path)
      all.add(key)
    }
    for (const key of all) {
      const r = remote.get(key),
        prior = bases.get(key),
        here = dirs.get(key),
        id = key.slice(7)
      if (r && !inFolder(r.data.path)) continue
      const path = here ?? r?.data.path
      if (!path) continue
      const deleted = !here
      if (r && deleted === !!r.deleted && (deleted || path === r.data.path)) {
        if (!preview && here && policy.ids[here] !== id) await local('folder', { path, id })
        base(key, { version: r.version, deleted, path })
      } else if (!r || prior?.version === r.version) {
        if (!r && prior) {
          conflict(path + ' · missing folder after restore')
          continue
        }
        await push(
          'folder',
          id,
          r?.version ?? 0,
          { path },
          path,
          (version) => base(key, { version, deleted, path }),
          { deleted, restore: !!r?.deleted },
        )
      } else if (
        (!prior && r.deleted) ||
        (prior && (prior.deleted !== deleted || (here && prior.path && here !== prior.path)))
      ) {
        conflict(path + ' · folder changed on both devices')
      } else {
        record(
          report,
          'receive',
          path + (r.deleted ? ' · remove folder' : here ? ' · rename folder' : ' · create folder'),
        )
        if (!preview) {
          await local('folder', { id, path: r.data.path, previous: here, deleted: !!r.deleted, at: r.at })
          base(key, { version: r.version, deleted: !!r.deleted, path: r.data.path })
          h.libraryChanged?.()
        }
      }
    }
    if (!folder) {
      const key = 'retention:library',
        r = remote.get(key),
        prior = bases.get(key)
      const days = policy.days
      if (r && days === r.data.days) base(key, { days, version: r.version })
      else if (days != null && (!r || prior?.version === r.version)) {
        await push('retention', 'library', r?.version ?? 0, { days }, 'Recycle Bin retention', (version) =>
          base(key, { days, version }),
        )
      } else if (r && (days == null || days === prior?.days)) {
        record(report, 'receive', 'Recycle Bin retention')
        if (!preview) {
          await local('manage', { op: 'retention', days: r.data.days })
          base(key, { days: r.data.days, version: r.version })
        }
      } else if (r) conflict('Recycle Bin retention changed on both devices')
    }
    await send()
    await flush()
  }
  const takes = new Map<string, Change[]>()
  const attempts = new Map<string, any>()
  for (const attempt of await local('attempts')) {
    // Older exercises use timestamp/seed. Keep their local ID and use a
    // deterministic wire ID so a downloaded copy is never counted twice.
    const key = /^[a-zA-Z0-9_-]{1,128}$/.test(attempt.id)
      ? attempt.id
      : 'exercise-' + (await hash(attempt.id))
    if (verify && attempts.has(key))
      record(report, 'duplicate', 'Exercise · ' + attempt.exercise + ' · repeated ID')
    attempts.set(key, { ...attempt, id: key })
  }
  let received: unknown[] = []
  async function saveAttempts() {
    signal?.throwIfAborted()
    report.checking = 'Exercise results · receiving updates'
    await local('saveAttempts', received)
    report.checking = ''
    report.received += received.length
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
      if (preview) {
        record(report, 'receive', 'Exercise · ' + r.data.exercise)
        continue
      }
      received.push(r.data)
      if (received.length === 100) await saveAttempts()
    }
  }
  if (received.length) await saveAttempts()
  for (const [id, attempt] of attempts) {
    const other = remote.get('attempt:' + id)
    if (other && !verify) continue
    const { source, played, ...data } = attempt
    const label = 'Exercise · ' + data.exercise
    if (!other) await push('attempt', id, 0, data, label)
    else if (!same(data, other.data)) conflict(label + ' · different results for the same ID')
  }
  // The UI library is refreshed only after sync. Include newly downloaded
  // lesson partners immediately, and build the index only if a link needs it.
  let absolutePaths: Set<string> | undefined
  function hasPath(path: string) {
    absolutePaths ??= new Set(inventory.map((song) => song.absolute))
    return absolutePaths.has(path)
  }
  for (const [id, s] of linked) {
    signal?.throwIfAborted()
    const ref = { song: id, digest: s.digest }
    const added = new Map<number, SessionRecord>()
    const existing = new Set<string>()
    const priorDigests = new Set(
      (takes.get(id) ?? []).map((r) => r.data.digest).filter((d) => d !== s.digest),
    )
    const reset = remote.get('reset:' + id)
    let epoch = reset?.version ?? 0
    const resetKey = 'reset:' + id
    if (s.resetAt) {
      if (reset?.data.at !== s.resetAt) {
        await push(
          'reset',
          id,
          epoch,
          { ...ref, confirm: true, at: s.resetAt },
          s.path + ' · reset practice history',
          (version) => base(resetKey, { version }),
        )
        if (!preview) await send()
        if (bases.get(resetKey)?.version !== epoch + 1) continue
      }
      if (!preview) await local('clearReset', { local: s.local, at: s.resetAt })
      if (reset?.data.at !== s.resetAt) epoch++
      else base(resetKey, { version: epoch })
    }
    if (reset && bases.get(resetKey)?.version !== epoch) {
      if (preview) {
        record(report, 'receive', s.path + ' · reset practice history')
        continue
      }
      if (h.busy(s.absolute)) {
        conflict(s.path + ' · close before resetting progress')
        continue
      }
      if (s.history || s.progress) {
        await local('manage', { op: 'receiveReset', items: [{ path: s.absolute, digest: s.digest }] })
        s.history = 0
        s.progress = undefined
        h.invalidate(s.absolute)
      }
      base(resetKey, { version: epoch })
      await flush()
    }
    if (s.history) {
      const history: SongHistory = await local('history', { path: s.absolute, digest: s.digest })
      for (const session of history.sessions ?? [])
        for (const [index, t] of (session.takes ?? []).entries()) {
          signal?.throwIfAborted()
          if (t.trial) continue
          const { played, syncId, revisionDigest, ...take } = t
          const data = {
            ...ref,
            ...(epoch ? { epoch } : {}),
            session: session.id,
            notes: session.notes,
            take,
          }
          let key =
            syncId && (!remote.has('take:' + syncId) || remote.get('take:' + syncId)?.data.song === id)
              ? syncId
              : await hash(JSON.stringify([data, index]))
          // Earlier clients hashed the revision into locally authored take IDs.
          // Recover those IDs instead of uploading a second copy after replacement.
          if (!syncId && !remote.has('take:' + key))
            for (const digest of priorDigests) {
              const candidate = await hash(JSON.stringify([{ ...data, digest }, index]))
              if (remote.has('take:' + candidate)) {
                key = candidate
                break
              }
            }
          if (verify && existing.has(key)) record(report, 'duplicate', s.path + ' · repeated take ID')
          existing.add(key)
          const other = remote.get('take:' + key)
          if (!other)
            await push(
              'take',
              key,
              0,
              revisionDigest ? { ...data, recordedDigest: revisionDigest } : data,
              s.path,
            )
          else if (verify && !same(other.data.take, take))
            conflict(s.path + ' · different take for the same ID')
        }
    }
    for (const r of takes.get(id) ?? []) {
      if ((r.data.epoch ?? 0) !== epoch || existing.has(r.id)) continue
      if (preview) {
        record(report, 'receive', s.path + ' · take')
        continue
      }
      const { session, notes, take } = r.data
      const group: SessionRecord = added.get(session) ?? { id: session, notes, takes: [] }
      const recorded = r.data.recordedDigest ?? r.data.digest
      group.takes.push({
        ...take,
        syncId: r.id,
        ...(recorded !== s.digest ? { revisionDigest: recorded } : {}),
      })
      added.set(session, group)
    }
    const patch: any = { path: s.absolute, digest: s.digest, sessions: [...added.values()] }
    for (const kind of ['checkpoint', 'marks']) {
      const key = kind + ':' + id,
        prev = bases.get(key),
        other = remote.get(key)
      if (kind === 'checkpoint' && other && (other.data.epoch ?? 0) !== epoch) {
        if (s.progress) {
          const updated = { ...ref, epoch, at: s.saved, progress: JSON.parse(s.progress) }
          await push(kind, id, other.version, updated, s.path, () => base(key, updated))
        }
        continue
      }
      const current =
        kind === 'checkpoint'
          ? s.progress
            ? { ...ref, ...(epoch ? { epoch } : {}), at: s.saved, progress: JSON.parse(s.progress) }
            : null
          : { ...ref, ...(await h.marks(s)) }
      if (kind === 'marks' && current && !current.hands && prev?.hadHands) current.hands = null
      if (verify && prev && !other && prev?.signature === fingerprint(current)) {
        record(report, 'integrity', s.path + ' · missing server ' + kind)
        continue
      }
      if (other && other.data.digest !== s.digest) {
        // Old cue positions, note plans and tempo maps may refer to different notes.
        if (kind === 'marks' && current) {
          const portable = {
            ...current,
            favourite: other.data.favourite,
            tags: other.data.tags,
            grade: other.data.grade ?? null,
            pair: other.data.pair ?? null,
          }
          if (!prev && !current.favourite && !current.tags.length && !current.pair && current.grade == null) {
            if (!preview) await h.marks(s, portable, hasPath)
            await push(kind, id, other.version, portable, s.path, () => base(key, portable))
          } else if (prev?.signature === fingerprint(other.data) || same(portable, current)) {
            await push(kind, id, other.version, current, s.path, () => base(key, current))
          } else conflict(s.path + ' · library details changed on both devices')
        } else if (current) await push(kind, id, other.version, current, s.path, () => base(key, current))
        continue
      }
      if (
        other &&
        prev &&
        prev.digest !== s.digest &&
        kind === 'marks' &&
        current &&
        prev.portable === portableMarks(current)
      ) {
        if (preview) record(report, 'receive', s.path + ' · library details')
        else {
          await h.marks(s, other.data, hasPath)
          base(key, other.data)
        }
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
          !current.hands &&
          !current.pair &&
          current.grade == null)
      if (other && prev?.signature !== fingerprint(other.data)) {
        if (!preview && h.busy(s.absolute)) {
          conflict(s.path + ' · close the song to receive ' + kind)
          continue
        }
        const choice =
          ((!prev || prev.digest !== s.digest) && blank) || prev?.signature === fingerprint(current)
            ? 'remote'
            : preview
              ? undefined
              : await h.choose?.(s.path + ' · ' + kind, current, other.data)
        if (choice === 'remote') {
          if (preview) {
            record(report, 'receive', s.path + ' · ' + kind)
            continue
          }
          if (kind === 'checkpoint')
            patch.checkpoint = { ...other.data, at: Math.max(other.data.at, s.saved || 0) }
          else {
            await h.marks(s, other.data, hasPath)
            report.received++
          }
          base(key, other.data)
        } else if (choice === 'local' && current) {
          await push(kind, id, other.version, current, s.path, () => base(key, current))
        } else conflict(s.path + ' · ' + kind + ' changed on both devices')
      } else if (current && (!blank || prev) && prev?.signature !== fingerprint(current)) {
        await push(kind, id, other?.version ?? 0, current, s.path, () => base(key, current))
      }
    }
    if ((added.size || patch.checkpoint) && h.busy(s.absolute)) {
      conflict(s.path + ' · close the song to receive progress')
      if (patch.checkpoint) writes.delete('checkpoint:' + id)
    } else if (added.size || patch.checkpoint) {
      report.checking = s.path + ' · receiving progress'
      await local('apply', patch)
      report.checking = ''
      report.received +=
        patch.sessions.reduce((sum: number, session: SessionRecord) => sum + session.takes.length, 0) +
        Number(!!patch.checkpoint)
      h.invalidate(s.absolute)
      applied++
    }
  }
  await send()
  await flush()
  if (preview) {
    await diagnostics()
    if (verify && info.diagnostics && !report.info)
      throw Error('Could not confirm the server snapshot. Verify again.')
    if (verify && report.info && report.info.through !== after)
      throw Error('The server changed during verification. Verify again.')
    report.verified = !!verify
    return (
      songs.length +
      ' local songs, ' +
      matched +
      ' matches, ' +
      collisions +
      ' name conflicts. ' +
      (skipMidi
        ? 'Progress only.'
        : (bytes / 1048576).toFixed(1) + ' MiB maximum upload, ' + incoming.length + ' downloads.') +
      warning
    )
  }
  finishing = true
  await pull(false)
  if (conflicts.length) h.review?.()
  await api('ack', { generation, device, cursor: after, review: !!conflicts.length || !!report.items.wifi })
  await diagnostics()
  return (
    uploaded +
    ' uploaded, ' +
    downloaded +
    ' downloaded' +
    (replaced ? ' (' + replaced + ' updated)' : '') +
    ', ' +
    applied +
    ' progress updates.' +
    warning +
    (conflicts.length ? ' Review ' + conflicts.length + ': ' + conflicts.slice(0, 4).join(', ') : '')
  )
}

import type { Change, LocalSong } from './local'

export type Device = {
  id: string; label: string; platform?: string; version?: string; synced?: number; cursor: number; review?: number
}
export type Diagnostics = {
  through: number; devices: Device[]; bytes: number; database: number; instance: string; generation: string
}
export type Metrics = {
  bytes?: number; folders?: number; practised?: number; favourite?: number; seconds?: number; database?: number
}
export type Activity = {
  at: number; duration: number; result: string; uploaded: number; downloaded: number; sent: number; received: number
}
export const groups = {
  upload: 'Song uploads', download: 'Song downloads', rename: 'Renames',
  send: 'Progress and library updates to send', receive: 'Progress and library updates to receive',
  wifi: 'Waiting for Wi-Fi', excluded: 'Excluded or removed on this device',
  conflict: 'Needs review', failed: 'Failed transfers', duplicate: 'Possible duplicates',
  integrity: 'Missing or damaged data',
}
export type Group = keyof typeof groups
export type Report = ReturnType<typeof newReport>
export function newReport() {
  return {
    items: {} as Partial<Record<Group, string[]>>,
    uploaded: 0, downloaded: 0, sent: 0, received: 0,
    localVerified: 0, serverVerified: 0, verified: false,
    version: '', protocol: 0, latency: 0, device: '', at: Date.now(),
    info: undefined as Diagnostics | undefined,
    folder: '', progressOnly: false, checking: '',
  }
}
export function record(report: Report, group: Group, text: string) {
  const list = report.items[group] ??= []
  list.push(text)
}

export function folders(paths: Iterable<string>) {
  const found = new Set<string>()
  for (const path of paths) {
    for (let end = path.lastIndexOf('/'); end > 0; end = path.lastIndexOf('/', end - 1)) {
      const folder = path.slice(0, end)
      if (found.has(folder)) break
      found.add(folder)
    }
  }
  return found.size
}

export function remoteMetrics(rows: Iterable<Change>, current: (row: Change) => boolean): Metrics {
  const paths: string[] = []
  const practised = new Set<string>()
  let seconds = 0, favourite = 0
  for (const row of rows) {
    if (row.deleted || !current(row)) continue
    const d = row.data
    if (row.kind === 'song') paths.push(d.path)
    if (row.kind === 'marks' && d.favourite) favourite++
    if (row.kind === 'take') {
      practised.add(d.song)
      seconds += Number(d.take.realSec) || 0
    }
  }
  return { folders: folders(paths), practised: practised.size, seconds, favourite }
}

// Compare only selected revisions. Identical content in different folders can
// be intentional, so report possible duplicates without changing either copy.
export async function verifyFiles(report: Report, songs: LocalSong[], remote: Change[],
    read: (s: LocalSong) => Promise<string>, check: (digests: string[]) => Promise<string[]>,
    signal?: AbortSignal, status?: (message: string) => void) {
  const seen = new Map<string, string>()
  function duplicate(side: string, digest: string, path: string) {
    const previous = seen.get(digest)
    if (previous) record(report, 'duplicate', side + ' · ' + path + ' = ' + previous)
    else seen.set(digest, path)
  }
  for (const song of songs) {
    signal?.throwIfAborted()
    duplicate('Device', song.digest, song.path)
    if (report.localVerified % 25 === 0) status?.('Checking local file ' + (report.localVerified + 1) + ' / ' + songs.length)
    try {
      if (await read(song) !== song.digest) record(report, 'integrity', song.path + ' · device checksum mismatch')
    } catch (error) {
      if (signal?.aborted) throw error
      record(report, 'integrity', song.path + ' · cannot read device copy')
    }
    report.localVerified++
  }
  seen.clear()
  for (const { data } of remote) duplicate('Server', data.digest, data.path)
  const digests = [...seen.keys()]
  for (let i = 0; i < digests.length; i += 32) {
    signal?.throwIfAborted()
    const batch = digests.slice(i, i + 32)
    status?.('Checking server file ' + (i + 1) + ' / ' + digests.length)
    for (const digest of await check(batch))
      record(report, 'integrity', seen.get(digest) + ' · missing or damaged server copy')
    report.serverVerified += batch.length
  }
}

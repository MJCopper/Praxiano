import {sharedVersion} from '../../server/shared'
import { syncSource } from './formats'
import { folders, groups, newReport, record, type Activity, type Group, type Metrics, type Report } from './diagnostics'
import { useWaiting } from '../practice/listen'
import { pendingSyncWrites } from './changes'
import { Cloud, CloudAlert, CloudOff, CloudUpload, RefreshCw, CirclePause } from 'lucide-react'
import { syncScheduler, type Outcome } from './scheduler'
import { useEffect, useMemo, useState } from 'react'
import { create } from 'zustand'
import { libraryRestored, useStore } from '../store'
import { editEntry, blank as blankItem } from '../store/curriculum'
import { linkLessons, useLessonIndex } from '../store/lessonIndex'
import { invalidateSyncedHistory, pendingHistoryWrites } from '../practice/history'
import { marksPatch } from './marks'
import { serverUrl, synchronize, SyncAuthError, type Options, type SyncCounts, type Snapshot } from './client'
import { isAndroidApp } from '../platform/android/runtime'
import { t } from '../utils/i18n'

type Config = Omit<Options, 'token'> & { paused: boolean; wifi: boolean; last?: number }
const platform = typeof navigator === 'undefined' ? 'Desktop'
  : /Android/.test(navigator.userAgent) ? 'Android' : /iPhone|iPad/.test(navigator.userAgent) ? 'iOS'
  : /Windows.*(Win64|x64)/.test(navigator.userAgent) ? 'Windows x64'
  : /Windows/.test(navigator.userAgent) ? 'Windows' : /Macintosh/.test(navigator.userAgent) ? 'macOS' : 'Linux'
const blank: Config = { url: '', folder: '', progressOnly: false, paused: false, wifi: isAndroidApp }
type Checked = Report & { url: string; preview: boolean }
const useSync = create<{ next?: number; report?: Checked; history: Activity[]; config: Config; running: boolean; message: string; pending: boolean; error: boolean; review: boolean; offline: boolean; preview?: Snapshot & { url: string } }>(() => ({
  history: [], config: blank, pending: false, error: false, review: false, offline: false,
  running: false,
  message: '',
}))
const local = (action: string, input?: unknown) => window.electronAPI.syncLocal(action, input)
const status = (message: string) => useSync.setState({ message })
let controller: AbortController | undefined
let scheduler: ReturnType<typeof syncScheduler> | undefined
let active: Promise<void> | undefined
// Keep invalidation across interruptions so a partially imported library
// is refreshed on the next successful pass.
let libraryChanged = false
let refreshing = false
let waitingForWifi = false
async function save(config: Config) {
  await local('set', { key: 'config', value: JSON.stringify(config) })
  useSync.setState({ config })
}
type RunMode = 'sync' | 'preview' | 'verify' | 'auto' | 'poll'
function run(config: Config, provided = '', mode: RunMode = 'sync') {
  if (active) return active
  active = execute(config, provided, mode).finally(() => { active = undefined })
  return active
}
async function execute(config: Config, provided: string, mode: RunMode) {
  const verify = mode === 'verify'
  const preview = verify || mode === 'preview'
  const poll = mode === 'poll'
  const automatic = poll || mode === 'auto'
  if (controller) return
  const abort = (controller = new AbortController())
  const owner = scheduler
  owner?.start()
  let outcome: Outcome = preview ? 'preview' : 'interrupted'
  let review = false
  const report = newReport()
  const started = Date.now()
  let resultLabel = 'Interrupted'
  let idle = false
  useSync.setState({ running: true, error: false, ...(poll ? {} : { preview: undefined }) })
  if (!poll) status('Checking library…')
  try {
    await libraryRestored
    if (preview) await Promise.all([pendingHistoryWrites(), pendingSyncWrites()])
    const url = serverUrl(config.url)
    const stored = useSync.getState().config.url
    if (stored && stored !== url) throw Error('Disconnect before changing the server address.')
    const token = provided.trim() || (stored && (await local('credential')))
    if (!token) throw new SyncAuthError('Enter the server API token.')

    const root = useStore.getState().libraryFolder
    if (!root) throw Error('Library is still loading.')
    const mobileData = config.wifi && isAndroidApp && !(await local('wifi'))
    const prefix = root.replace(/[\\/]$/, '') + (root.includes('\\') ? '\\' : '/')
    if (useStore.getState().playbackState === 'playing' || useWaiting.getState().holding) throw Error('Pause playback before syncing.')
    const result = await synchronize(
      { ...config, url, token },
      {
        local, report, verify, platform, version: __APP_VERSION__,
        wifiDeferred: mobileData && !config.progressOnly,
        status,
        libraryChanged: () => { libraryChanged = true },
        previewCounts: value => useSync.setState({ preview: { ...value, url: config.url } }),
        poll: poll && !waitingForWifi && !useSync.getState().review,
        followUp: () => owner?.schedule(true),
        review: () => { review = true },
        authenticated: async () => {
          if (!preview && !automatic) {
            await local('credential', token)
            await save({ ...config, url, paused: false })
          }
        },
        busy: (path) => {
          const state = useStore.getState()
          return state.noteEditorActive || state.playbackState !== 'stopped' || state.midi?._filePath === path
        },
        invalidate: invalidateSyncedHistory,
        moved: (oldPath, newPath) => useStore.getState().remapLibraryPaths([{ oldPath, newPath }]),
        choose: automatic
          ? undefined
          : async (name, a, b) => {
              const summary = (r: any) =>
                r?.progress
                  ? ' · ' + r.progress.step + ', ' + Math.round(r.progress.cue) + 's, ' + r.progress.speed + '%'
                  : ''
              if (window.confirm(name + '\nUse the server version' + summary(b) + '?')) return 'remote'
              return window.confirm(
                'Keep this device’s version' + summary(a) + ' on both devices? Cancel to leave unresolved.',
              )
                ? 'local'
                : 'later'
            },
        marks: async (song, value, hasPath) => {
          const s = useStore.getState(),
            path = song.absolute
          const pair = useLessonIndex.getState().links[path]
          if (!value)
            return {
              grade: song.grade ?? null,
              favourite: s.libraryFavourites.has(path),
              tags: s.songTags[path] ?? [],
              tempo: s.tempoCorrections[song.fingerprint] ?? null,
              ...(s.handPlans[song.fingerprint] ? { hands: s.handPlans[song.fingerprint] } : {}),
              pair: pair?.startsWith(prefix) ? pair.slice(prefix.length).replace(/\\/g, '/') : null,
            }
          if ((value.grade ?? null) !== (song.grade ?? null)) {
            const [item] = await window.electronAPI.catalogue({ paths: [path] })
            await editEntry(item ?? blankItem(path), { level: value.grade ?? undefined })
          }
          // The catalogue lookup can yield while the user edits another song.
          const patch = marksPatch(useStore.getState(), path, song.fingerprint, value)
          if (Object.keys(patch).length) useStore.setState(patch)
          const target = value.pair ? prefix + value.pair.split('/').join(prefix.at(-1)) : undefined
          if (useLessonIndex.getState().links[path] !== target && (!target || hasPath?.(target)))
            await linkLessons(path, target || undefined)
        },
      },
      preview,
      abort.signal,
    )
    idle = !result && poll
    resultLabel = review ? 'Needs review' : idle ? 'Up to date' : 'Successful'
    if (!preview) {
      abort.signal.throwIfAborted()
      waitingForWifi = !!report.items.wifi?.length
      if (waitingForWifi && !review) resultLabel = 'Waiting for Wi-Fi'
      if (libraryChanged) {
        const files = await window.electronAPI.scanMidiFolder(root)
        abort.signal.throwIfAborted()
        refreshing = true
        try {
          useStore.getState().setLibraryFiles(files)
          libraryChanged = false
        } finally { refreshing = false }
      }
      await save({ ...config, url, paused: false, last: Date.now() })
      outcome = 'success'
      useSync.setState({ review, offline: false })
    }
    report.at = Date.now()
    if (!idle) useSync.setState({
      report: { ...report, url: preview ? config.url : url, preview },
      ...(!preview && { preview: undefined }),
    })
    else useSync.setState(state => ({ report: state.report && { ...state.report, latency: report.latency } }))
    status((verify ? 'Verification completed. ' : '') + (result || 'Up to date.') + (waitingForWifi ? ' Song transfers waiting for Wi-Fi.' : ''))
  } catch (error) {
    if (abort.signal.aborted) {
      resultLabel = 'Interrupted'
      status(useSync.getState().config.paused ? 'Paused.' : 'Sync deferred.')
    } else {
      if (!preview) outcome = error instanceof SyncAuthError ? 'blocked' : 'retry'
      useSync.setState({ error: true })
      resultLabel = report.checking ? 'Transfer failed' : error instanceof SyncAuthError ? 'Authentication failed' : 'Sync failed'
      if (report.checking) record(report, 'failed', report.checking)
      useSync.setState({ report: report.checking ? { ...report, url: config.url, preview } : undefined })
      const message = error instanceof Error ? error.message : 'Unable to sync.'
      status(message + (outcome === 'retry' && useSync.getState().config.url ? ' Retrying automatically.' : ''))
    }
  } finally {
    if (!preview && !idle && useSync.getState().config.url) {
      const { uploaded, downloaded, sent, received } = report
      const entry = { at: started, duration: Date.now() - started, result: resultLabel, uploaded, downloaded, sent, received }
      const history = [entry, ...useSync.getState().history].slice(0, 50)
      useSync.setState({ history })
      try { await local('set', { key: 'history', value: JSON.stringify(history) }) }
      catch { status('Could not save sync activity.') }
    }
    controller = undefined
    useSync.setState({ running: false })
    owner?.finish(outcome)
  }
}
export function installSync() {
  if (!window.electronAPI?.syncLocal) return
  let stopped = false, ready = false
  const queue = syncScheduler({
    enabled: () => {
      const { config } = useSync.getState()
      return ready && !!config.url && !config.paused
    },
    available: () => !useWaiting.getState().holding && !document.hidden && navigator.onLine !== false && useStore.getState().playbackState !== 'playing',
    run: poll => { void run(useSync.getState().config, '', poll ? 'poll' : 'auto') },
    next: next => { if (next !== useSync.getState().next) useSync.setState({ next }) },
    pending: pending => {
      if (useSync.getState().pending !== pending) useSync.setState({ pending })
    },
  })
  scheduler = queue
  const changed = () => queue.schedule(true)
  const wake = () => queue.schedule()
  const network = () => {
    useSync.setState({ offline: navigator.onLine === false })
    queue.schedule(false, navigator.onLine !== false)
  }
  void libraryRestored.then(async () => {
    const raw = await local('meta', { key: 'config' })
    const history = raw && await local('meta', { key: 'history' }).catch(() => null)
    if (stopped) return
    if (raw) {
      useSync.setState({ config: JSON.parse(raw) })
      if (history) {
        try {
          const entries = JSON.parse(history)
          if (Array.isArray(entries)) useSync.setState({ history: entries.slice(0, 50) })
        } catch { /* Malformed activity should never disable syncing. */ }
      }
    }
    ready = true
    network()
  }).catch(() => status('Could not load sync settings.'))
  const unsubscribe = useStore.subscribe((s, old) => {
    if (s.playbackState === 'playing' && controller) controller.abort()
    if ((!refreshing && s.libraryFiles !== old.libraryFiles) || s.libraryFavourites !== old.libraryFavourites ||
        s.songTags !== old.songTags || s.handPlans !== old.handPlans || s.tempoCorrections !== old.tempoCorrections) changed()
    else if (s.playbackState !== old.playbackState || s.midi !== old.midi || s.noteEditorActive !== old.noteEditorActive) wake()
  })
  const wait = useWaiting.subscribe((s, old) => {
    if (s.holding === old.holding) return
    if (s.holding) controller?.abort()
    else wake()
  })
  const lessons = useLessonIndex.subscribe((s, old) => {
    if (s.links !== old.links && old.ready) changed()
  })
  window.addEventListener('online', network)
  window.addEventListener('offline', network)
  window.addEventListener('praxiano-progress-saved', changed)
  document.addEventListener('visibilitychange', wake)
  return () => {
    stopped = true
    queue.dispose()
    if (scheduler === queue) scheduler = undefined
    unsubscribe()
    wait()
    lessons()
    window.removeEventListener('online', network)
    window.removeEventListener('offline', network)
    window.removeEventListener('praxiano-progress-saved', changed)
    document.removeEventListener('visibilitychange', wake)
  }
}

// The desktop close handler and Capacitor background callback share this path.
// Keep exit bounded even if the OS suspends the webview or a server stops responding.
export async function flushSyncBeforeClose() {
  const state = useSync.getState()
  if (!state.config.url || state.config.paused || navigator.onLine === false) return
  let expired = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const flush = async () => {
    await Promise.all([pendingHistoryWrites(), pendingSyncWrites()])
    if (active) await active
    const { config, pending } = useSync.getState()
    if (!expired && config.url && !config.paused && pending && useStore.getState().playbackState !== 'playing')
      await run(config, '', 'auto')
  }
  try {
    await Promise.race([flush(), new Promise<void>(resolve => {
      timer = setTimeout(() => { expired = true; controller?.abort(); resolve() }, 2500)
    })])
  } finally { clearTimeout(timer) }
}

export function SyncIndicator() {
  const { config, pending, running, error, review, offline, message } = useSync()
  if (!config.url) return null
  const [Icon, label] = config.paused ? [CirclePause, 'Paused'] as const
    : offline ? [CloudOff, 'Offline'] as const
    : running ? [RefreshCw, 'Syncing'] as const
    : error || review ? [CloudAlert, error ? 'Connection error' : 'Review changes'] as const
    : pending || waitingForWifi ? [CloudUpload, pending ? 'Changes pending' : 'Waiting for Wi-Fi'] as const
    : [Cloud, config.last ? 'Up to date' : 'Connecting'] as const
  const title = 'Sync · ' + label
  return <button type="button" className="app-no-drag sync-indicator" aria-label={title}
    data-hint={title + (message ? '\n' + message : '')}
    onClick={() => useStore.getState().openSettingsWindow('sync')}>
    <Icon size={18} style={{ color: error || review ? 'var(--text-amber)' : 'var(--text-active)' }} />{title}
  </button>
}

function StorageCounts({ url, report }: { url: string; report?: Checked }) {
  const { config, running, preview } = useSync()
  const files = useStore(s => s.libraryFiles)
  const root = useStore(s => s.libraryFolder)
  const favourites = useStore(s => s.libraryFavourites)
  const playing = useStore(s => s.playbackState === 'playing')
  const holding = useWaiting(s => s.holding)
  const [device, setDevice] = useState<SyncCounts & Metrics>()
  const paths = useMemo(() => {
    const prefix = (root || '').replace(/[\\/]$/, '').length + 1
    const midi = files.filter(f => syncSource(f.path))
    return { folders: folders(midi.map(f => f.path.slice(prefix).replace(/\\/g, '/'))),
      favourite: midi.filter(f => favourites.has(f.path)).length }
  }, [root, files, favourites])
  const [saved, setSaved] = useState<Snapshot>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (running || playing || holding) return
    let cancelled = false
    async function read() {
      await libraryRestored
      const [counts, cursor, details] = await Promise.all([
        local('counts'), config.url ? local('meta', { key: 'cursor' }) : null, local('details').catch(() => ({})),
      ])
      const state = cursor ? JSON.parse(cursor) : undefined
      const snapshot = state?.snapshot
      if (snapshot && state.sharedSchema === sharedVersion) snapshot.counts = await local('sharedCounts')
      if (cancelled) return
      setDevice({ ...counts, ...details, ...paths })
      setSaved(snapshot)
      setFailed(false)
    }
    void read().catch(() => { if (!cancelled) setFailed(true) })
    return () => { cancelled = true }
  }, [running, config.url, paths, playing, holding])
  const server = preview && preview.url === url ? preview : config.url && config.url === url ? saved : undefined
  const remote = { ...server?.counts, ...server?.metrics, database: report?.info?.database, bytes: report?.info?.bytes }
  type Key = keyof (SyncCounts & Metrics)
  const labels: Record<Key, string> = {
    song: t`Song files`, bytes: 'Song storage', folders: 'Folders', practised: 'Practised songs',
    take: t`Practice takes`, checkpoint: t`Lesson checkpoints`, attempt: t`Exercise attempts`,
    favourite: 'Favourites', seconds: 'Practice time', database: 'Database size',
  }
  function format(k: Key, value?: number) {
    if (value == null) return '—'
    if (k === 'seconds') return Math.floor(value / 3600) + 'h ' + Math.floor(value / 60) % 60 + 'm'
    if (k === 'bytes' || k === 'database') return value < 1024 ? value + ' B' : value < 1048576
      ? (value / 1024).toFixed(1) + ' KiB' : (value / 1048576).toFixed(1) + ' MiB'
    return value.toLocaleString()
  }
  return (
    <div className="sync-storage">
      <table>
        <thead><tr><th scope="col">{t`Stored items`}</th><th scope="col">{t`This device`}</th><th scope="col">{t`Server`}</th></tr></thead>
        <tbody>
          {(Object.keys(labels) as Key[]).map(key => (
            <tr key={key} className={key !== 'database' && device?.[key] != null && remote[key] != null &&
              device[key] !== remote[key] ? 'sync-difference' : undefined}>
              <th scope="row">{labels[key]}</th>
              <td>{format(key, device?.[key])}</td>
              <td>{format(key, remote[key])}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div>Amber totals can differ with folder filters, local trials or removed downloads. Database sizes include local settings or server history.</div>
      <div>{t`Totals include all folders.`} {failed ? t`Could not refresh counts.`
        : server ? t`Server checked ${new Date(server.at).toLocaleString()}.` : t`Use Preview to check the server.`}</div>
    </div>
  )
}

function ChangeList({ kind, rows }: { kind: Group; rows: string[] }) {
  const [limit, setLimit] = useState(25)
  return <details className="sync-items">
    <summary>{groups[kind]} · {rows.length.toLocaleString()}</summary>
    <ul>{rows.slice(0, limit).map((row, i) => <li key={i}>{row}</li>)}</ul>
    {rows.length > limit && <button type="button" onClick={() => setLimit(limit + 50)}>Show more</button>}
  </details>
}

function Dashboard({ form }: { form: Config }) {
  const { report: last, history, next, config, pending } = useSync()
  const report = last?.url === form.url ? last : undefined
  const scoped = report && report.folder === form.folder && report.progressOnly === form.progressOnly ? report : undefined
  const info = report?.info
  const kinds = (Object.keys(groups) as Group[]).filter(k => scoped?.items[k]?.length)
  const waiting = config.url && !config.paused && next
  const completed = history.find(h => ['Successful', 'Needs review', 'Waiting for Wi-Fi'].includes(h.result))
  return <>
    <div className="sync-facts">
      <span>Next automatic check</span><strong>{waiting ? new Date(waiting).toLocaleTimeString() : '—'}</strong>
      <span>Last completed sync</span><strong>{completed ? new Date(completed.at + completed.duration).toLocaleString() : '—'}</strong>
    </div>
    <details><summary>Connection diagnostics</summary>
    <div className="sync-facts">
      <span>Last sync duration</span><strong>{completed
        ? completed.duration.toLocaleString() + ' ms' : '—'}</strong>
      <span>Server response</span><strong>{report?.protocol ? report.latency + ' ms' : '—'}</strong>
      <span>Server version</span><strong>{report?.version || '—'}</strong>
    </div>
    </details>
    <details open><summary>Storage comparison</summary>
      <StorageCounts url={form.url} report={report} />
    </details>
    <details open={pending || !!scoped}><summary>Pending changes</summary>
      {scoped && <p>{scoped.preview ? 'Preview' : 'Last sync'} · {new Date(scoped.at).toLocaleString()} · {scoped.folder || 'All folders'}</p>}
      {pending && <p>Local changes are queued. Preview to refresh the list.</p>}
      {scoped?.verified && <p>Checksums checked · {scoped.localVerified} local files · {scoped.serverVerified} unique server files</p>}
      {scoped && kinds.map(k => <ChangeList key={k + scoped.at} kind={k} rows={scoped.items[k]!} />)}
      {!kinds.length && !pending && <p>{!scoped ? 'Use Preview to compare the selected folder.'
        : scoped.verified ? 'No differences found in the selected sync scope.'
        : scoped.preview ? 'No pending transfers found.' : 'No outstanding issues reported. Preview to compare again.'}</p>}
    </details>
    <details><summary>Connected devices{info ? ' · ' + info.devices.length : ''}</summary>
      {info?.devices.map(d => <div className="sync-device" key={d.id}>
        <strong>{d.label}{d.id === report?.device ? ' (this device)' : ''}</strong>
        <span>{[d.platform, d.version, d.id.slice(0, 8)].filter(Boolean).join(' · ')}</span>
        <span>{d.synced ? new Date(d.synced).toLocaleString() : 'No sync time recorded'} · {!d.synced ? 'Unknown'
          : d.cursor < info.through ? 'Updates available' : d.review ? 'Needs review' : 'Latest changes received'}</span>
      </div>)}
      {!info && <p>Use Preview with Praxiano Server 2.2 to see registered devices.</p>}
      {info && <p>Shows the last acknowledged server changes. Each device may use different folder settings.</p>}
    </details>
    <details><summary>Sync history · {history.length}</summary>
      <div className="sync-storage">
        {!history.length ? 'No sync runs recorded yet.' : <table>
          <thead><tr><th>Started</th><th>Sent</th><th>Received</th><th>Result</th></tr></thead>
          <tbody>{history.map((h, i) => <tr key={i}>
            <th scope="row">{new Date(h.at).toLocaleString()}</th>
            <td>{h.uploaded} / {h.sent}</td><td>{h.downloaded} / {h.received}</td>
            <td>{h.result}<br/>{h.duration.toLocaleString()} ms</td>
          </tr>)}</tbody>
        </table>}
        <p>Counts show song file transfers / progress and library records. Last 50 runs on this device, excluding unchanged automatic checks.</p>
      </div>
    </details>
    <details><summary>Advanced diagnostics</summary>
      <div className="sync-facts">
        <span>Client</span><strong>{platform} · {__APP_VERSION__}</strong>
        <span>API protocol</span><strong>{report?.protocol || '—'}</strong>
        <span>Server ID</span><strong>{info?.instance || '—'}</strong>
        <span>Generation</span><strong>{info?.generation || '—'}</strong>
        <span>Latest event</span><strong>{info?.through ?? '—'}</strong>
      </div>
      <p>Verify Sync checks selected file checksums and compares saved progress without applying changes. Older servers require downloading songs for verification.</p>
    </details>
  </>
}

export function SyncPanel() {
  const { config, running, message, error, pending, offline, review } = useSync()
  const [form, edit] = useState(config)
  const [token, secret] = useState('')
  useEffect(() => edit(config), [config.url])
  useEffect(() => {
    if (!config.url) return
    edit(previous => ({ ...previous, last: config.last, paused: config.paused }))
  }, [config.last, config.paused])
  const input = {
    background: 'var(--bg-row)',
    color: 'var(--text-default)',
    border: '1px solid var(--border2)',
    borderRadius: 6,
    padding: 9,
    minWidth: 0,
  }
  async function disconnect() {
    await local('disconnect')
    scheduler?.reset()
    waitingForWifi = false
    useSync.setState({ config: blank, report: undefined, history: [], preview: undefined, error: false, review: false, message: 'Disconnected. Local songs and progress kept.' })
    secret('')
  }
  const state = running ? 'Syncing' : error ? 'Sync error' : !config.url ? 'Disconnected'
    : config.paused ? 'Paused' : offline ? 'Offline' : review ? 'Review changes'
    : pending ? 'Pending changes' : waitingForWifi ? 'Waiting for Wi-Fi' : 'Connected'
  const summary = (
    <div className="sync-status" role="status" data-error={error || undefined}>
      <strong>Sync status</strong>
      <span>{state}</span>
      {config.last && <small>Last successful check · {new Date(config.last).toLocaleString()}</small>}
      {message && <div>{message}</div>}
    </div>
  )
  const unavailable = running || !form.url.trim()
  return (
    <div className="sync-dashboard">
      {config.url && summary}
      <details open={!config.url}><summary>Connection{config.url ? ' · ' + (config.label || platform) : ''}</summary>
      <div className="sync-fields">
      <label>Device name
        <input style={input} disabled={running} maxLength={100} placeholder={platform}
          value={form.label ?? ''} onChange={e => edit({ ...form, label: e.target.value })} />
      </label>
      <label style={{ display: 'grid', gap: 5 }}>
        Server URL
        <input
          style={input}
          type="url"
          placeholder="https://piano.example.org"
          disabled={running || !!config.url}
          value={form.url}
          onChange={(e) => edit({ ...form, url: e.target.value })}
        />
      </label>
      <label style={{ display: 'grid', gap: 5 }}>
        API token
        <input
          type="password"
          autoComplete="off"
          disabled={running}
          style={input}
          placeholder={config.url ? 'Saved securely · enter to replace' : 'Paste token'}
          value={token}
          onChange={(e) => secret(e.target.value)}
        />
      </label>
      <label style={{ display: 'grid', gap: 5 }}>
        Library folder
        <input
          style={input}
          placeholder="All folders"
          disabled={running}
          value={form.folder}
          onChange={(e) => edit({ ...form, folder: e.target.value })}
        />
      </label>
      <label>
        <input
          disabled={running}
          type="checkbox"
          checked={form.progressOnly}
          onChange={(e) => edit({ ...form, progressOnly: e.target.checked })}
        />{' '}
        Progress only for matched songs
      </label>
      {isAndroidApp && (
        <label>
          <input
            disabled={running}
            type="checkbox"
            checked={form.wifi}
            onChange={(e) => edit({ ...form, wifi: e.target.checked })}
          />{' '}
          Transfer song files only on confirmed Wi-Fi
        </label>
      )}
      </div>
      {config.url && <div className="sync-actions sync-maintenance">
        {isAndroidApp && <button disabled={running}
          onClick={() => void local('repin').then(() => run(form, token)).catch(() => status('Could not restore downloads.'))}>
          Restore removed downloads
        </button>}
        <button disabled={running} onClick={() => void disconnect().catch(() => status('Could not disconnect.'))}>
          Disconnect
        </button>
      </div>}
      </details>
      <div className="sync-actions">
        {running ? <button onClick={() => controller?.abort()}>Cancel</button> :
          <button className="sync-primary" disabled={unavailable} onClick={() => {
            void run(form, token)
            secret('')
          }}>
            {config.url ? (config.paused ? 'Resume sync' : 'Sync now') : 'Connect and sync'}
          </button>}
        {config.url && !config.paused && <button onClick={() => {
          controller?.abort()
          void save({ ...config, paused: true }).catch(() => status('Could not pause sync.'))
        }}>Pause</button>}
        <button disabled={unavailable} onClick={() => void run(form, token, 'preview')}>{t`Preview`}</button>
        <button disabled={unavailable} onClick={() => void run(form, token, 'verify')}>Verify Sync</button>
      </div>
      {!config.url && summary}
      <Dashboard form={form} />
    </div>
  )
}

import { useWaiting } from '../practice/listen'
import { usePlayerNavBottom } from '../components/Workspace/playerNavBottom'
import { pendingSyncWrites } from './changes'
import { Cloud, CloudAlert, CloudOff, CloudUpload, RefreshCw, CirclePause } from 'lucide-react'
import { syncScheduler, type Outcome } from './scheduler'
import { useEffect, useState } from 'react'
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
const blank: Config = { url: '', folder: '', progressOnly: false, paused: false, wifi: isAndroidApp }
const useSync = create<{ config: Config; running: boolean; message: string; pending: boolean; error: boolean; review: boolean; offline: boolean; preview?: Snapshot & { url: string } }>(() => ({
  config: blank, pending: false, error: false, review: false, offline: false,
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
function run(config: Config, provided = '', preview = false, automatic = false, poll = false) {
  if (active) return active
  active = execute(config, provided, preview, automatic, poll).finally(() => { active = undefined })
  return active
}
async function execute(config: Config, provided: string, preview: boolean, automatic: boolean, poll: boolean) {
  if (controller) return
  const abort = (controller = new AbortController())
  const owner = scheduler
  owner?.start()
  let outcome: Outcome = preview ? 'preview' : 'interrupted'
  let review = false
  useSync.setState({ running: true, error: false, preview: undefined })
  if (!poll) status('Checking library…')
  try {
    await libraryRestored
    const url = serverUrl(config.url)
    const stored = useSync.getState().config.url
    if (stored && stored !== url) throw Error('Disconnect before changing the server address.')
    const token = provided.trim() || (stored && (await local('credential')))
    if (!token) throw new SyncAuthError('Enter the server API token.')

    const root = useStore.getState().libraryFolder
    if (!root) throw Error('Library is still loading.')
    const mobileData = config.wifi && isAndroidApp && !(await local('wifi'))
    const prefix = root.replace(/[\\/]$/, '') + (root.includes('\\') ? '\\' : '/')
    if (useStore.getState().playbackState === 'playing') throw Error('Pause playback before syncing.')
    const result = await synchronize(
      { ...config, url, token, progressOnly: config.progressOnly || mobileData },
      {
        local,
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
    if (!preview) {
      abort.signal.throwIfAborted()
      waitingForWifi = mobileData && !config.progressOnly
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
    status((result || 'Up to date.') + (waitingForWifi ? ' MIDI transfers waiting for Wi-Fi.' : ''))
  } catch (error) {
    if (abort.signal.aborted) {
      status(useSync.getState().config.paused ? 'Paused.' : 'Sync deferred.')
    } else {
      if (!preview) outcome = error instanceof SyncAuthError ? 'blocked' : 'retry'
      useSync.setState({ error: true })
      const message = error instanceof Error ? error.message : 'Unable to sync.'
      status(message + (outcome === 'retry' && useSync.getState().config.url ? ' Retrying automatically.' : ''))
    }
  } finally {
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
    run: poll => { void run(useSync.getState().config, '', false, true, poll) },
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
    if (stopped) return
    if (raw) useSync.setState({ config: JSON.parse(raw) })
    ready = true
    network()
  }).catch(() => status('Could not load sync settings.'))
  const unsubscribe = useStore.subscribe((s, old) => {
    if (s.playbackState === 'playing' && controller) controller.abort()
    if ((!refreshing && s.libraryFiles !== old.libraryFiles) || s.libraryFavourites !== old.libraryFavourites ||
        s.songTags !== old.songTags || s.tempoCorrections !== old.tempoCorrections) changed()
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
      await run(config, '', false, true)
  }
  try {
    await Promise.race([flush(), new Promise<void>(resolve => {
      timer = setTimeout(() => { expired = true; controller?.abort(); resolve() }, 2500)
    })])
  } finally { clearTimeout(timer) }
}

export function SyncIndicator({ compact = false }: { compact?: boolean }) {
  const hasNav = usePlayerNavBottom(bottom => bottom > 0)
  const { config, pending, running, error, review, offline, message } = useSync()
  if (!config.url || (compact && hasNav)) return null
  const [Icon, label] = config.paused ? [CirclePause, 'Paused'] as const
    : offline ? [CloudOff, 'Offline'] as const
    : running ? [RefreshCw, 'Syncing'] as const
    : error || review ? [CloudAlert, error ? 'Connection error' : 'Review changes'] as const
    : pending || waitingForWifi ? [CloudUpload, pending ? 'Changes pending' : 'Waiting for Wi-Fi'] as const
    : [Cloud, config.last ? 'Up to date' : 'Connecting'] as const
  const title = 'Sync · ' + label
  return <button type="button" className="app-no-drag sync-indicator" aria-label={title}
    title={title + (message ? '\n' + message : '')}
    onClick={() => useStore.getState().openSettingsWindow('sync')}>
    <Icon size={18} style={{ color: error || review ? 'var(--text-amber)' : 'var(--text-active)' }} />
  </button>
}

function StorageCounts({ url }: { url: string }) {
  const { config, running, preview } = useSync()
  const files = useStore(s => s.libraryFiles)
  const [device, setDevice] = useState<SyncCounts>()
  const [saved, setSaved] = useState<Snapshot>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (running) return
    let cancelled = false
    async function read() {
      await libraryRestored
      const [counts, cursor] = await Promise.all([
        local('counts'), config.url ? local('meta', { key: 'cursor' }) : null,
      ])
      if (cancelled) return
      setDevice(counts)
      setSaved(cursor ? JSON.parse(cursor).snapshot : undefined)
      setFailed(false)
    }
    void read().catch(() => { if (!cancelled) setFailed(true) })
    return () => { cancelled = true }
  }, [running, config.url, files])
  const server = preview && preview.url === url ? preview : config.url && config.url === url ? saved : undefined
  const labels: Record<keyof SyncCounts, string> = {
    song: t`MIDI files`, take: t`Practice takes`, checkpoint: t`Lesson checkpoints`, attempt: t`Exercise attempts`,
  }
  return (
    <div className="sync-storage">
      <table>
        <thead><tr><th scope="col">{t`Stored items`}</th><th scope="col">{t`This device`}</th><th scope="col">{t`Server`}</th></tr></thead>
        <tbody>
          {(Object.keys(labels) as (keyof SyncCounts)[]).map(key => (
            <tr key={key}>
              <th scope="row">{labels[key]}</th>
              <td>{device?.[key]?.toLocaleString() ?? '—'}</td>
              <td>{server?.counts[key].toLocaleString() ?? '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div>{t`Totals include all folders.`} {failed ? t`Could not refresh counts.`
        : server ? t`Server checked ${new Date(server.at).toLocaleString()}.` : t`Use Preview to check the server.`}</div>
    </div>
  )
}

export function SyncPanel() {
  const { config, running, message, error, pending, offline } = useSync()
  const [form, edit] = useState(config)
  const [token, secret] = useState('')
  useEffect(() => edit(config), [config.url, config.paused])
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
    useSync.setState({ config: blank, preview: undefined, error: false, review: false, message: 'Disconnected. Local songs and progress kept.' })
    secret('')
  }
  return (
    <div style={{ display: 'grid', gap: 10, fontSize: 13 }}>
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
          Transfer MIDI only on confirmed Wi-Fi
        </label>
      )}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        <button
          style={input}
          disabled={running || !form.url}
          onClick={() => void run(form, token, true)}
        >{t`Preview`}</button>
        <button
          style={{ ...input, color: 'var(--text-amber)' }}
          disabled={running || !form.url}
          onClick={() => {
            void run(form, token)
            secret('')
          }}
        >
          {config.url ? (config.paused ? 'Resume sync' : 'Sync now') : 'Connect and sync'}
        </button>
        {config.url && isAndroidApp && (
          <button style={input} disabled={running} onClick={() => void local('repin').then(() => run(form, token))}>
            Restore removed downloads
          </button>
        )}
        {config.url && (
          <>
            <button
              style={input}
              disabled={config.paused && !running}
              onClick={() => {
                controller?.abort()
                void save({ ...config, paused: true })
              }}
            >
              Pause
            </button>
            <button
              style={input}
              disabled={running}
              onClick={() => void disconnect().catch(() => status('Could not disconnect.'))}
            >
              Disconnect
            </button>
          </>
        )}
      </div>
      <span>
        {config.url ? (config.paused ? 'Paused' : offline ? 'Offline' : error ? 'Sync error' : running ? 'Syncing' : pending ? 'Pending changes' : 'Connected') : 'Disconnected'}
        {config.last ? ' · Last sync ' + new Date(config.last).toLocaleString() : ''}
      </span>
      <span role="status" style={{ overflowWrap: 'anywhere' }}>
        {message}
      </span>
      <StorageCounts url={form.url} />
    </div>
  )
}

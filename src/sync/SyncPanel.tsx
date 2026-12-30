import { useEffect, useState } from 'react'
import { create } from 'zustand'
import { libraryRestored, useStore } from '../store'
import { editEntry, blank as blankItem } from '../store/curriculum'
import { linkLessons, useLessonIndex } from '../store/lessonIndex'
import { invalidateSyncedHistory } from '../practice/history'
import { sanitizeCorrections } from '../utils/tempoCorrection'
import { serverUrl, synchronize, type Options } from './client'
import { isAndroidApp } from '../platform/android/runtime'
import { t } from '../utils/i18n'

type Config = Omit<Options, 'token'> & { paused: boolean; wifi: boolean; last?: number }
const blank: Config = { url: '', folder: '', progressOnly: false, paused: false, wifi: isAndroidApp }
const useSync = create<{ config: Config; running: boolean; message: string }>(() => ({
  config: blank,
  running: false,
  message: '',
}))
const local = (action: string, input?: unknown) => window.electronAPI.syncLocal(action, input)
const status = (message: string) => useSync.setState({ message })
let controller: AbortController | undefined
async function save(config: Config) {
  await local('set', { key: 'config', value: JSON.stringify(config) })
  useSync.setState({ config })
}
async function run(config: Config, provided = '', preview = false, automatic = false) {
  if (controller) return
  const abort = (controller = new AbortController())
  useSync.setState({ running: true, message: 'Checking library…' })
  try {
    await libraryRestored
    const url = serverUrl(config.url)
    const stored = useSync.getState().config.url
    if (stored && stored !== url) throw Error('Disconnect before changing the server address.')
    const token = provided.trim() || (stored && (await local('credential')))
    if (!token) throw Error('Enter the server API token.')

    const root = useStore.getState().libraryFolder
    if (!root) throw Error('Library is still loading.')
    const mobileData = config.wifi && isAndroidApp && !(await local('wifi'))
    const prefix = root.replace(/[\\/]$/, '') + (root.includes('\\') ? '\\' : '/')
    if (useStore.getState().playbackState !== 'stopped') throw Error('Stop playback before syncing.')
    const result = await synchronize(
      { ...config, url, token, progressOnly: config.progressOnly || mobileData },
      {
        local,
        status,
        authenticated: async () => {
          if (!preview && !automatic) {
            await local('credential', token)
            await save({ ...config, url, paused: true })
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
        marks: async (song, value) => {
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
          const favourites = new Set(s.libraryFavourites)
          if (value.favourite) favourites.add(path)
          else favourites.delete(path)
          const tags: string[] = value.tags
          const corrections = { ...s.tempoCorrections }
          if (value.tempo) Object.assign(corrections, sanitizeCorrections({ [song.fingerprint]: value.tempo }))
          else delete corrections[song.fingerprint]
          useStore.setState({
            libraryFavourites: favourites,
            libraryTags: [...new Set([...s.libraryTags, ...tags])],
            songTags: { ...s.songTags, [path]: tags },
            tempoCorrections: corrections,
          })
          const target = value.pair && prefix + value.pair.split('/').join(prefix.at(-1))
          if (pair !== target && (pair || target) && (!target || s.libraryFiles.some((f) => f.path === target)))
            await linkLessons(path, target || undefined)
        },
      },
      preview,
      abort.signal,
    )
    if (!preview) {
      abort.signal.throwIfAborted()
      await save({ ...config, url, paused: false, last: Date.now() })
      useStore.getState().setLibraryFiles(await window.electronAPI.scanMidiFolder(root))
    }
    status(result + (mobileData ? ' MIDI transfers waiting for Wi-Fi.' : ''))
  } catch (error) {
    status(abort.signal.aborted ? 'Paused.' : error instanceof Error ? error.message : 'Unable to sync.')
  } finally {
    controller = undefined
    useSync.setState({ running: false })
  }
}
export function installSync() {
  if (!window.electronAPI?.syncLocal) return
  let stopped = false,
    timer: ReturnType<typeof setTimeout> | undefined,
    ready = false
  const schedule = () => {
    if (!ready || stopped || controller) return
    clearTimeout(timer)
    timer = setTimeout(() => {
      const { config } = useSync.getState()
      if (config.url && !config.paused && !document.hidden && useStore.getState().playbackState === 'stopped')
        void run(config, '', false, true)
    }, 3500)
  }
  void libraryRestored
    .then(async () => {
      const raw = await local('meta', { key: 'config' })
      if (stopped) return
      if (raw) useSync.setState({ config: JSON.parse(raw) })
      ready = true
      schedule()
    })
    .catch(() => status('Could not load sync settings.'))
  const unsubscribe = useStore.subscribe((s, old) => {
    if (s.playbackState !== 'stopped' && controller) controller.abort()
    if (
      s.playbackState !== old.playbackState ||
      s.libraryFiles !== old.libraryFiles ||
      s.libraryFavourites !== old.libraryFavourites ||
      s.songTags !== old.songTags ||
      s.midi !== old.midi
    )
      schedule()
  })
  window.addEventListener('online', schedule)
  window.addEventListener('praxiano-progress-saved', schedule)
  document.addEventListener('visibilitychange', schedule)
  const retry = setInterval(schedule, 300000)
  return () => {
    stopped = true
    unsubscribe()
    clearInterval(retry)
    clearTimeout(timer)
    window.removeEventListener('online', schedule)
    window.removeEventListener('praxiano-progress-saved', schedule)
    document.removeEventListener('visibilitychange', schedule)
  }
}
export function SyncPanel() {
  const { config, running, message } = useSync()
  const [form, edit] = useState(config)
  const [token, secret] = useState('')
  useEffect(() => edit(config), [config])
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
    useSync.setState({ config: blank, message: 'Disconnected. Local songs and progress kept.' })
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
        {config.url ? (config.paused ? 'Paused' : 'Connected') : 'Disconnected'}
        {config.last ? ' · Last sync ' + new Date(config.last).toLocaleString() : ''}
      </span>
      <span role="status" style={{ overflowWrap: 'anywhere' }}>
        {message}
      </span>
    </div>
  )
}

import { analysisKey, type Limits } from './handAnalysis'
import { songKey } from '../utils/songIdentity'
import { handPlanStamp } from './readPracticeSong'
import { useWaiting } from './waitState'
// ── Reading the library ahead, in the background ────────────────────────────
// The trained hand model is too slow to read a long song every time it opens,
// so Praxiano reads the whole library once, in the background, a few seconds
// after it starts: one song at a time on its own processor core
// (handPrescan.worker.ts), pausing while a song plays. What it reads is kept
// (handReadCache.ts) and saved with Praxiano's settings, so opening a song, its
// practice readiness and its lesson check use readings already made. A song
// is read again only when its file changes, the hand settings change, or a
// new model comes; a song opened before its turn is read on the spot, as
// before. Settings › Dev Tools › Hand reading shows how far it got.
import { create } from 'zustand'
import { useStore } from '../store'
import { cachedAnalysis, addReadings, takeFreshReadings, forgetReadings, readingStats, type StoredReadings } from '../utils/handReadCache'
import { handModelOn } from '../utils/handModelReader'
import { READY_RULES } from '../utils/practiceReadiness'
import { base64ToBytes } from '../utils/base64'
import type { SongKind } from '../utils/queueView'
import type { PrescanJob, PrescanReply } from './handPrescan.worker'

interface PrescanState {
  running: boolean
  /** songs looked at this round, of `total` */
  done: number
  total: number
  /** songs the model read this round (the rest were read before) */
  read: number
  /** the song being read */
  current: string
  /** when this round finished (ms), or null */
  finished: number | null
  seconds: number
  /** songs found ready to practise so far (the queue's Scan adds them at once) */
  readyCount: number
  /** goes up whenever a song's kind changes (the playlist's views follow it) */
  kinds: number
}
export const useHandPrescan = create<PrescanState>(() => ({ running: false, done: 0, total: 0, read: 0, current: '', finished: null, seconds: 0, readyCount: 0, kinds: 0 }))
// dev mode: live tests read the state the app itself uses (an import from
// outside gets its own copy of this module after a hot update)
if (import.meta.env?.DEV && typeof window !== 'undefined') (window as any).__handPrescan = { state: () => useHandPrescan.getState(), stats: () => readingStats() }

const START_AFTER = 6000      // ms after Praxiano opens: the window and the first song come first
const SAVE_EVERY = 10         // songs between saves to disk

let workerPromise: Promise<Worker> | null = null
// every song read: its key → ready to practise or not (kept on disk as "key|1" /
// "key|0"; a key from before readiness was kept has no answer and is read again)
// kind: lesson / can become one / can't (the playlist's views, utils/queueView.ts)
const KIND_OF: Record<string, SongKind> = { '1': 'lesson', '2': 'prepare', '0': 'cant' }
const CODE_OF: Record<SongKind, string> = { lesson: '1', prepare: '2', cant: '0' }
type Answer = { ready: boolean; kind: SongKind; fp: string; source?: string }   // fp: the piano part's fingerprint (sameSong.ts)
let readDone = new Map<string, Answer>()
// this session: a Library song → ready or not, once its turn has come
const readyByPath = new Map<string, Answer>()
type FileStamp = { size: number; mtime: number }
const stamps = new Map<string, FileStamp & { options: string; answer: Answer }>()
let generation = 0
const norm = (p: string) => p.replace(/\\/g, '/').toLowerCase()
/** Is the song at `path` ready to practise, as the background reading found? (undefined: not reached yet) */
export const prescanReady = (path: string): boolean | undefined => readyByPath.get(norm(path))?.ready
/** The song's piano fingerprint, when the background reading has read it ('' = none) */
/** What the song at `path` is for the playlist's views (undefined: not reached yet) */
export const prescanKind = (path: string): SongKind | undefined => readyByPath.get(norm(path))?.kind
export const prescanFingerprint = (path: string): string | undefined => readyByPath.get(norm(path))?.fp
/** Every Library song found ready so far (lower case, forward slashes) */
export function prescanReadyPaths(): string[] {
  const paths: string[] = []
  for (const [path, answer] of readyByPath) if (answer.ready) paths.push(path)
  return paths
}
/** A song whose file is gone: no lesson, and not counted as one */
export function forgetSong(path: string): void {
  stamps.delete(path)
  const key = norm(path)
  const previous = readyByPath.get(key)
  if (readyByPath.delete(key)) useHandPrescan.setState(s => ({
    kinds: s.kinds + 1, readyCount: s.readyCount - Number(previous?.ready ?? false),
  }))
}
let loadPromise: Promise<void> | null = null
let pending: { readings: StoredReadings; done: string[] } = { readings: [], done: [] }
let again = false
let forgetting: Promise<void> | null = null
let persistence: Promise<unknown> = Promise.resolve()

const api = () => (window as any).electronAPI

async function save(): Promise<void> {
  // readings made by opening songs here go to the disk as well
  const mine = takeFreshReadings()
  const out = { readings: [...pending.readings, ...mine], done: pending.done }
  pending = { readings: [], done: [] }
  if (!out.readings.length && !out.done.length) return
  const revision = generation
  const write = persistence.then(async () => {
    if (revision === generation) await api()?.handReadsAdd?.(out.readings, out.done)
  })
  persistence = write.catch(error => {
    if (revision === generation) {
      pending = { readings: out.readings.concat(pending.readings), done: out.done.concat(pending.done) }
    }
    console.error('[Praxiano] Could not save hand readings', error)
  })
  await persistence
}

function load(): Promise<void> {
  if (!loadPromise) {
    loadPromise = (async () => {
      const before = generation
      const r = await api()?.handReadsLoad?.()
      if (!r || before !== generation) return
      addReadings(r.readings ?? [])
      for (const d of (r.done ?? []) as string[]) {
        const m = /^(.*?)\|([012])\|(.*)$/.exec(d)
        if (m) readDone.set(m[1], { ready: m[2] === '1', kind: KIND_OF[m[2]], fp: m[3] })
      }
    })().catch(error => { loadPromise = null; console.error('[Praxiano] Could not load hand readings', error) })
  }
  return loadPromise
}

function getWorker(): Promise<Worker> {
  workerPromise ??= import('./handPrescanWorkerCtor').then(m => {
    const worker = new m.default()
    worker.addEventListener('error', () => {
      workerPromise = null
      worker.terminate()
    }, { once: true })
    return worker
  }).catch(error => {
    workerPromise = null
    throw error
  })
  return workerPromise
}

const busy = () => document.hidden || useStore.getState().playbackState === 'playing' || useWaiting.getState().holding
const sleep = (ms: number) => new Promise(res => setTimeout(res, ms))

// Opening the review twice (including React Strict Mode) shares one worker request.
const reviews = new Map<string, Promise<void>>()
export function requestHandReview(key: string, raw: ArrayBuffer, name: string, path: string, options: Limits) {
  const current = reviews.get(key)
  if (current) return current
  const request = load().then(async () => {
    if (cachedAnalysis(key)) return
    const out = await workerJob({ bytes: raw.slice(0), name, path, options, reviewOnly: true })
    if (!out.ok || !cachedAnalysis(key)) throw Error('Hand analysis unavailable')
    void save().catch(console.error)
  }).finally(() => reviews.delete(key))
  reviews.set(key, request)
  return request
}

let jobId = 0
/** One song through the background reader (its readings are kept here as well) */
export async function workerJob(job: Omit<PrescanJob, 'id'>): Promise<PrescanReply> {
  const before = generation
  const w = await getWorker()
  const id = ++jobId
  const out = await new Promise<PrescanReply>((resolve, reject) => {
    const cleanup = () => {
      w.removeEventListener('message', on)
      w.removeEventListener('error', onError)
    }
    const on = (e: MessageEvent) => {
      if (e.data?.id !== id) return
      cleanup()
      resolve(e.data)
    }
    const onError = (e: ErrorEvent) => {
      cleanup()
      reject(e.error ?? new Error(e.message))
    }
    w.addEventListener('message', on)
    w.addEventListener('error', onError)
    try { w.postMessage({ ...job, id }, [job.bytes]) }
    catch (error) { cleanup(); reject(error) }
  })
  if (before === generation) {
    addReadings(out.readings)
    for (const reading of out.readings) pending.readings.push(reading)
  }
  return out
}

/** A Library file's bytes, or null */
export async function songBytes(path: string): Promise<{ bytes: Uint8Array; fileName: string } | null> {
  const r = await api().loadMidiFromPath(path)
  if (!r?.base64) return null
  return { bytes: base64ToBytes(r.base64), fileName: r.fileName }
}

/** One round over the library: every song not read yet with this model and these settings */
export async function prescanLibrary(): Promise<void> {
  if (!handModelOn() || forgetting) return
  if (useHandPrescan.getState().running) { again = true; return }
  useHandPrescan.setState({ running: true, done: 0, total: 0 })   // before the first wait, so two calls at once never read side by side
  const revision = generation
  const t0 = performance.now()
  try {
    while (busy() && generation === revision && handModelOn()) await sleep(1000)
    if (generation !== revision || !handModelOn()) return
    await load()
    if (generation !== revision) return
    const { libraryFiles, handPlans, rhMaxFingers, lhMaxFingers, handSize } = useStore.getState()
    const options = { rhMaxFingers, lhMaxFingers, handSize }
    const optionKey = `${rhMaxFingers}/${lhMaxFingers}:${handSize}`
    const current = () => {
      const s = useStore.getState()
      return generation === revision && s.libraryFiles === libraryFiles && s.handPlans === handPlans &&
        s.rhMaxFingers === rhMaxFingers && s.lhMaxFingers === lhMaxFingers && s.handSize === handSize
    }
    const eligible = libraryFiles.filter(f => /\.(mid|midi|kar|musicxml|mxl|xml)$/i.test(f.path))
    const queued = new Set(useStore.getState().queue.paths.map(norm))
    const first: typeof eligible = [], later: typeof eligible = []
    const present = new Set<string>()
    for (const file of eligible) {
      const key = norm(file.path)
      present.add(key)
      const group = queued.has(key) ? first : later
      group.push(file)
    }
    const files = first.concat(later)
    let removed = 0, removedReady = 0
    for (const [path, answer] of readyByPath) {
      if (present.has(path)) continue
      readyByPath.delete(path)
      removed++
      removedReady += Number(answer.ready)
    }
    if (removed) useHandPrescan.setState(s => ({ kinds: s.kinds + 1, readyCount: s.readyCount - removedReady }))
    const exactPaths = new Set(files.map(file => file.path))
    for (const path of stamps.keys()) { if (!exactPaths.has(path)) stamps.delete(path) }
    useHandPrescan.setState({ total: files.length, read: 0, current: '', finished: null, seconds: 0 })
    let read = 0, sinceSave = 0
    let metadata = new Map<string, FileStamp>()
    const batchSize = 64
    for (let i = 0; i < files.length && current() && handModelOn(); i++) {
      while (busy() && current() && handModelOn()) await sleep(1000)
      if (!current() || !handModelOn()) break
      if (i % batchSize === 0) {
        const paths = files.slice(i, i + batchSize).map(file => file.path)
        const stats = await api()?.statFiles?.(paths).catch(() => []) ?? []
        metadata = new Map(stats.map((item: FileStamp & { path: string }) => [item.path, item]))
        if (!current()) break
      }
      const file = files[i]
      try {
        const stat = metadata.get(file.path)
        const stamp = stat && Number.isFinite(stat.mtime) && Number.isFinite(stat.size) ? stat : undefined
        const cached = stamps.get(file.path)
        let answer = stamp && cached && cached.size === stamp.size && cached.mtime === stamp.mtime && cached.options === optionKey
          ? cached.answer : undefined
        if (!answer) {
          const result = await songBytes(file.path)
          while (busy() && current() && handModelOn()) await sleep(1000)
          if (!current() || !handModelOn()) break
          if (result) {
            const raw = result.bytes.buffer as ArrayBuffer
            const source = songKey(raw)
            const plan = handPlans[source]
            const reading = analysisKey(source, options, result.fileName, file.path)
            const key = reading + ':r' + READY_RULES + handPlanStamp(plan)
            answer = readDone.get(key)
            if (!answer) {
              useHandPrescan.setState({ current: file.name })
              const out = await workerJob({
                bytes: raw, name: result.fileName, path: file.path, options, plan,
                skipAnalysis: !!cachedAnalysis(reading),
              })
              if (!current()) break
              if (!out.ok) throw Error('Hand scan failed')
              const kind: SongKind = out.kind ?? (out.ready ? 'lesson' : 'cant')
              answer = { ready: !!out.ready, kind, fp: out.fp ?? '' }
              pending.done.push(`${key}|${CODE_OF[kind]}|${answer.fp}`)
              readDone.set(key, answer)
              read++
              if (++sinceSave >= SAVE_EVERY) { sinceSave = 0; await save() }
            }
            answer = { ...answer, source }
            if (stamp && current()) stamps.set(file.path, { ...stamp, options: optionKey, answer })
          }
        }
        if (!current()) break
        const path = norm(file.path)
        const previous = readyByPath.get(path)
        if (answer) {
          readyByPath.set(path, answer)
          useHandPrescan.setState(s => ({
            done: i + 1, read,
            readyCount: s.readyCount + Number(answer.ready) - Number(previous?.ready ?? false),
            kinds: s.kinds + Number(previous?.kind !== answer.kind || previous.fp !== answer.fp),
          }))
        } else {
          forgetSong(file.path)
          useHandPrescan.setState({ done: i + 1, read })
        }
      } catch {
        useHandPrescan.setState({ done: i + 1, read })
      }
    }
    if (generation === revision) await save()
  } catch (error) {
    console.error('[Praxiano] Could not finish the background hand scan', error)
  } finally {
    useHandPrescan.setState({ running: false, current: '', finished: Date.now(), seconds: Math.round((performance.now() - t0) / 1000) })
    if (again) { again = false; void prescanLibrary() }
  }
}

/** Forget every reading (here, in the main process and on disk) and read the library again */
export async function forgetAndRescan(): Promise<void> {
  if (forgetting) return forgetting
  generation++
  forgetReadings()
  readDone = new Map()
  readyByPath.clear()
  stamps.clear()
  useHandPrescan.setState(s => ({ kinds: s.kinds + 1, readyCount: 0 }))
  pending = { readings: [], done: [] }
  forgetting = persistence.then(async () => { await api()?.handReadsForget?.() })
  persistence = forgetting.catch(error => console.error('[Praxiano] Could not clear hand readings', error))
  await persistence
  forgetting = null
  void prescanLibrary()
}

let started = false
/** Called once at start-up, after the model is switched on */
export function startHandPrescan(): void {
  if (started || typeof window === 'undefined') return
  started = true
  void load()    // what was read before: at once, a song opened now uses it
  setTimeout(() => {
    void prescanLibrary()
    // Invalidate only affected songs, including renamed copies. A running
    // scan notices changed inputs and cannot publish an obsolete worker reply.
    useStore.subscribe((s, prev) => {
      const settings = s.rhMaxFingers !== prev.rhMaxFingers || s.lhMaxFingers !== prev.lhMaxFingers ||
        s.handSize !== prev.handSize
      if (settings) {
        stamps.clear()
        readyByPath.clear()
        useHandPrescan.setState(p => ({ kinds: p.kinds + 1, readyCount: 0 }))
      } else if (s.handPlans !== prev.handPlans) {
        const changed = (a: Answer) => !!a.source && s.handPlans[a.source] !== prev.handPlans[a.source]
        for (const [path, stamp] of stamps) if (changed(stamp.answer)) stamps.delete(path)
        for (const [path, answer] of readyByPath) if (changed(answer)) forgetSong(path)
      } else if (s.libraryFiles === prev.libraryFiles) return
      void prescanLibrary()
    })
    // readings made by opening songs are saved now and then
    setInterval(() => { if (!useHandPrescan.getState().running) void save().catch(console.error) }, 60000)
  }, START_AFTER)
}

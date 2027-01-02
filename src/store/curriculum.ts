import { MIDI_STATS_BATCH } from '../practice/midiLibrarySql'
import { handPlanStamp } from '../practice/readPracticeSong'
import { songKey } from '../utils/songIdentity'
import { base64ToBytes } from '../utils/base64'
import { useWaiting } from '../practice/waitState'
import { syncChanged } from '../sync/changes'
import { create } from 'zustand'
import { useStore } from './index'
import { useLessonIndex } from './lessonIndex'
import {
  defaults,
  describe,
  fresh,
  type Item,
  type Override,
  type Analysis,
  type Rules,
} from '../practice/curriculum'
import type { Exercise } from '../practice/training'
import { dayOf } from '../practice/progress'

export type Block = {
  id: string
  songId?: number
  minutes: number
  path?: string
  revision?: string
  exercise?: Exercise
  bar?: number
  status?: 'done' | 'skip'
  left?: number
}
export type Schedule = { date: string; blocks: Block[]; active?: string }
export type Page = 'today' | 'learn' | 'practice' | 'exercises' | 'progress' | 'studio'
const rulesKey = 'curriculum.rules.v1',
  planKey = 'curriculum.plan.v1'
export const libraryFilterDefaults = {
  folder: '',
  tag: '',
  practisedOnly: false,
  orderBy: '',
  search: '',
  category: '',
  level: '',
  hands: '',
  status: '',
  fit: false,
  lyricsOnly: false,
  stars: false,
}
export const useCourse = create(() => ({
  page: 'today' as Page,
  libraryView: 'files' as 'files' | 'details' | 'queue',
  libraryReturn: 'files' as 'files' | 'queue',
  replacement: '',
  filesFolder: null as string | null,
  requestedExercise: null as Exercise | null,
  tool: '',
  drillBar: 0,
  items: [] as Item[],
  rules: defaults,
  schedule: null as Schedule | null,
  activeBar: 1,
  repair: null as null | { path: string; bar: number; after: number },
  selected: '',
  ...libraryFilterDefaults,
  busy: false,
  checked: 0,
  error: false,
  ready: false,
  paused: false,
  retryScan: 0,
}))
const set = useCourse.setState
let pending = Promise.resolve()
function persist(key: string, value: unknown) {
  pending = pending
    .then(() => window.electronAPI.setPrefs({ [key]: value }))
    .then(() => {})
    .catch(() => set({ error: true }))
  return pending
}
export async function readRules() {
  const before = useCourse.getState()
  if (before.ready || before.rules !== defaults) return
  const prefs = await window.electronAPI.getPrefs([rulesKey])
  if (useCourse.getState().rules === defaults) set({ rules: { ...defaults, ...prefs[rulesKey] } })
}
export function changeRules(patch: Partial<Rules>) {
  const rules = { ...useCourse.getState().rules, ...patch }
  set({ rules })
  return persist(rulesKey, rules)
}
export function savePlan(schedule: Schedule | null) {
  set({ schedule })
  return persist(planKey, schedule)
}
export function changeBlock(id: string, patch: Partial<Block>, active?: boolean) {
  const plan = useCourse.getState().schedule
  if (!plan || !plan.blocks.some((b) => b.id === id)) return
  return savePlan({
    ...plan,
    active: active === undefined ? plan.active : active ? id : plan.active === id ? undefined : plan.active,
    blocks: plan.blocks.map((b) => (b.id === id ? { ...b, ...patch } : b)),
  })
}
export function blockId() {
  return useCourse.getState().schedule?.active
}
export function blank(path: string): Item {
  return { ...describe({ path, stamp: '' }), progress: fresh() }
}
export function newPlan(blocks: Omit<Block, 'id'>[]): Schedule {
  return { date: dayOf(Date.now()), blocks: blocks.map((b) => ({ ...b, id: crypto.randomUUID() })) }
}
let seq = 0
const edited = new Map<string, Override>()
const collator = new Intl.Collator(undefined, { numeric: true })
export async function editEntry(item: Item, patch: Override) {
  try {
    const row = { ...item, edit: { ...(edited.get(item.path) ?? item.edit), ...patch } }
    edited.set(item.path, row.edit)
    const [next] = await window.electronAPI.catalogue({
      paths: [item.path],
      write: [row],
      rules: useCourse.getState().rules,
    })
    if (!next) throw Error()
    syncChanged()
    if (edited.get(item.path) === row.edit)
      set((s) => ({ items: s.items.map((i) => (i.path === item.path ? next : i)) }))
  } catch {
    set({ error: true })
  }
}
export async function registerCopy(source: string, target: string, level: number) {
  const api = window.electronAPI
  const [old] = await api.catalogue({ paths: [source] })
  const group = (old ?? blank(source)).group
  await api.catalogue({ paths: [], write: [{ path: target, stamp: '', edit: { group, level, source } }] })
  syncChanged()
}
export function scan(files: { path: string }[], retry = false) {
  const api = window.electronAPI,
    id = ++seq
  let worker: Worker | undefined, interrupt: (() => void) | undefined
  const current = () => id === seq
  const plans = useStore.getState().handPlans
  const hasPlans = Object.keys(plans).length > 0
  const handStamp = (revision?: string) => revision ? handPlanStamp(plans[revision]) : ''
  const read = (path: string, base64: string) =>
    new Promise<Analysis | undefined>((resolve, reject) => {
      worker ??= new Worker(new URL('../practice/catalog.worker.ts', import.meta.url), { type: 'module' })
      const { rhMaxFingers, lhMaxFingers } = useStore.getState()
      const timer = setTimeout(() => {
        worker?.terminate()
        worker = undefined
        resolve(undefined)
      }, 12000)
      interrupt = () => {
        clearTimeout(timer)
        resolve(undefined)
      }
      worker.onmessage = (e) => {
        clearTimeout(timer)
        resolve(e.data ?? undefined)
      }
      worker.onerror = () => {
        clearTimeout(timer)
        reject(Error('Analysis worker unavailable'))
      }
      const handPlan = hasPlans ? plans[songKey(base64ToBytes(base64).buffer as ArrayBuffer)] : undefined
      worker.postMessage({ base64, path, options: { rhMaxFingers, lhMaxFingers, handPlan } })
    })
  const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
  const blocked = () => document.hidden || useCourse.getState().paused ||
    useStore.getState().playbackState === 'playing' || useWaiting.getState().holding
  async function run() {
    const prefs = await api.getPrefs([rulesKey, planKey, 'lessons.links'])
    if (!current()) return
    const rules =
      useCourse.getState().rules !== defaults
        ? useCourse.getState().rules
        : { ...defaults, ...prefs[rulesKey] }
    const plan = prefs[planKey] as Schedule | undefined
    const links = prefs['lessons.links'] ?? {}

    set({ busy: true, checked: 0 })
    const selected = useStore.getState().midi?._filePath
    const planned = new Set((useCourse.getState().schedule ?? plan)?.blocks?.map((b) => b.path))
    const priority = (p: string) =>
      p === selected || planned.has(p)
        ? 0
        : /[\\/]Lessons[\\/]| - (Simple|Easy|Medium|Hard)\.midi?$/i.test(p)
          ? 1
          : 2
    const paths = [...new Set(files.map((f) => f.path).filter((p) => /\.(midi?|kar|musicxml|mxl|xml)$/i.test(p)))]
    if (selected && !paths.includes(selected) && /\.(midi?|kar|musicxml|mxl|xml)$/i.test(selected)) paths.unshift(selected)
    const priorities = new Map(paths.map((path) => [path, priority(path)]))
    paths.sort((a, b) => priorities.get(a)! - priorities.get(b)! || collator.compare(a, b))
    const previous = new Map(useCourse.getState().items.map((i) => [i.path, i]))
    const items: Item[] = []
    for (let i = 0; i < paths.length; i += 2000) {
      if (!current()) return
      for (const path of paths.slice(i, i + 2000)) items.push(previous.get(path) ?? blank(path))
      if (i === 0 && paths.length > 2000) set({ items: items.slice(), busy: true, checked: 0 })
      if (paths.length > 2000) await wait(0)
    }
    const positions = new Map(paths.map((path, n) => [path, n]))
    set({
      items: items.slice(),
      rules: useCourse.getState().rules === defaults ? rules : useCourse.getState().rules,
      busy: true,
      checked: 0,
      error: false,
      ready: true,
      ...(!useCourse.getState().ready
        ? { schedule: plan?.blocks ? { ...plan, active: undefined } : null }
        : {}),
    })
    let last = 0
    let dirty = false
    function publish(checked: number, force = false) {
      if (!force && performance.now() - last < (items.length > 10000 ? 3500 : 600)) return
      last = performance.now()
      if (!dirty && !edited.size) {
        if (checked !== useCourse.getState().checked) set({ checked })
        return
      }
      dirty = false
      for (const [path, edit] of edited) {
        const pos = positions.get(path)
        if (pos === undefined) continue
        const row = items[pos]
        items[pos] = { ...row, ...describe({ ...row, edit }) }
      }
      set({ items: items.slice(), checked })
    }
    const missing: number[] = []
    for (let i = 0; i < paths.length && current(); i += 100) {
      while (current() && blocked()) await wait(250)
      if (!current()) return
      const chunk = paths.slice(i, i + 100)
      const loaded = await api.catalogue({ paths: chunk, rules })
      if (!current()) return
      const cache = new Map(loaded.map((e) => [e.path, e]))
      for (let j = 0; j < chunk.length; j++) {
        const path = chunk[j],
          entry = cache.get(path) ?? blank(path)
        if (links[path] && !entry.edit?.group) entry.group = JSON.stringify([path, links[path]].sort())
        items[i + j] = entry
      }
      dirty = true
      publish(0)
    }
    if (!current()) return
    publish(0, true)
    useLessonIndex.setState({ links, ready: true })
    const saved = useCourse.getState().schedule
    if (saved) {
      const ids = new Map(items.filter((i) => i.id !== undefined).map((i) => [i.id, i]))
      // Build a revision lookup only if a scheduled path has gone missing.
      // Ambiguous copies must never silently inherit a scheduled block.
      let revisions: Map<string, Item | null> | undefined
      let moved = false
      const blocks = saved.blocks.map((b) => {
        if (!b.path || !b.revision) return b
        const same = ids.get(b.songId)
        if (same?.analysis?.revision === b.revision && same.path !== b.path) {
          moved = true
          return { ...b, path: same.path }
        }
        if (positions.has(b.path)) return b
        if (!revisions) {
          revisions = new Map()
          for (const item of items) {
            const revision = item.analysis?.revision
            if (revision) revisions.set(revision, revisions.has(revision) ? null : item)
          }
        }
        const candidate = revisions.get(b.revision)
        if (!candidate) return b
        moved = true
        return { ...b, path: candidate.path, songId: candidate.id }
      })
      if (moved) void savePlan({ ...saved, blocks })
    }
    for (let i = 0; i < paths.length && current(); i += MIDI_STATS_BATCH) {
      while (current() && blocked()) await wait(250)
      if (!current()) return
      const chunk = paths.slice(i, i + MIDI_STATS_BATCH)
      const stats = await api.statFiles(chunk)
      if (!current()) return
      const stamps = new Map(stats.map((s) => [s.path, '2/' + s.size + '/' + s.mtime]))
      for (let j = 0; j < chunk.length; j++) {
        const path = chunk[j],
          old = items[i + j]
        const stamp = stamps.get(path)
        if (!stamp || stamp + handStamp(old.analysis?.revision) !== old.stamp || (retry && old.error)) missing.push(i + j)
      }
      for (let k = 0; k < missing.length; k += 8) {
        const batch = missing.slice(k, k + 8),
          write = []
        for (const pos of batch) {
          while (current() && blocked()) await wait(250)
          if (!current()) return
          const path = paths[pos]
          const file = await api.loadMidiFromPath(path).catch(() => null)
          if (!current()) return
          const analysis = file ? await read(path, file.base64) : undefined
          if (!current()) return
          const edit = edited.get(path) ?? useCourse.getState().items[pos]?.edit
          write.push({ path, analysis, error: !analysis, stamp: (stamps.get(path) ?? '') + handStamp(analysis?.revision), edit })

          await wait(6)
        }
        if (!current()) return
        for (const entry of write) entry.edit = edited.get(entry.path) ?? entry.edit
        const result = await api.catalogue({ paths: write.map((x) => x.path), write, rules })
        if (!current()) return
        for (const row of result) {
          const pos = positions.get(row.path)
          if (pos === undefined) continue
          if (links[row.path] && !row.edit?.group)
            row.group = JSON.stringify([row.path, links[row.path]].sort())
          items[pos] = row
          dirty = true
        }
        publish(batch[batch.length - 1] + 1)
      }
      missing.length = 0
      publish(i + chunk.length)
    }
    if (current()) {
      publish(paths.length, true)
    }
  }
  void run()
    .catch((e) => {
      if (current()) {
        console.error(e)
        set({ error: true })
      }
    })
    .finally(() => {
      worker?.terminate()
      if (current()) set({ busy: false })
    })
  return () => {
    if (current()) {
      seq++
      edited.clear()
      set({ busy: false })
    }
    worker?.terminate()
    interrupt?.()
  }
}

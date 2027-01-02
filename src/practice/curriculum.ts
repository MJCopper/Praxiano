import type { TakeRecord } from './take'
import { noteAccuracy } from './take'
export const grades = ['Simple', 'Easy', 'Medium', 'Hard'] as const
export type Hand = 'R' | 'L' | 'B'
export type Reach = { low: number; high: number }
export type Analysis = Reach & {
  hands: number
  left?: Reach
  right?: Reach
  density: number
  span: number
  leaps: number
  chord: number
  seconds: number
  revision: string
  independence: number
  rhythm: number
  tempo: number
}
export type Override = {
  group?: string
  level?: number
  favorite?: boolean
  exclude?: boolean
  later?: number
  source?: string
}
export type Entry = {
  metadata?: import("./songImport").Lesson
  path: string
  stamp: string
  analysis?: Analysis
  error?: boolean
  edit?: Override
  since?: number
}
export type Piece = Entry & {
  title: string
  category: string
  group: string
  level: number
  order: number
  id?: number
}
export type Rules = {
  accuracy: number
  speed: number
  passes: number
  ability: number
  categories: string[]
  auto: boolean
}
export const defaults: Rules = {
  accuracy: 95,
  speed: 90,
  passes: 2,
  ability: 0,
  categories: [],
  auto: false,
}
export function describe(row: Entry): Piece {
  const parts = row.path.split(/[\\/]/),
    name = parts.pop()!.replace(/\.(midi?|kar|musicxml|mxl|xml)$/i, '')
  const custom = row.metadata
  const category = custom?.category || parts.at(-1) || 'MIDI'
  const suffix = / - (Simple|Easy|Medium|Hard|Lesson)$/i.exec(name)
  const title = custom?.workTitle || (custom?.title ? [custom.artist,custom.title].filter(Boolean).join(' - ') : suffix ? name.slice(0, suffix.index) : name)
  const group = row.edit?.group || custom?.workId || JSON.stringify([parts, title])
  const a = row.analysis
  const estimate = a
    ? Math.min(
        3,
        Number(a.hands !== 1 && a.hands !== 2) +
          Number(a.density >= 3 || a.chord >= 3) +
          Number(a.span >= 10 || a.density > 6 || a.leaps > 0.4),
      )
    : 1
  const grade = grades.findIndex((g) => g.toLowerCase() === (custom?.difficulty || suffix?.[1])?.toLowerCase())
  return {
    ...row,
    category,
    title,
    group,
    order: parseInt(title, 10) || 0,
    level: row.edit?.level ?? (grade < 0 ? estimate : grade),
  }
}
export function fits(a: Reach | undefined, range: Reach) {
  return !!a && a.low >= range.low && a.high <= range.high
}
export type Progress = {
  last: number
  count: number
  passes: number
  lastPass: number
  review: number
  due: number
  weak?: { bar: number; hand: Hand; wait: boolean; speed: number; reason: string; count: number }
  best?: number
}
export function fresh(): Progress {
  return { last: 0, count: 0, passes: 0, lastPass: 0, review: 0, due: 0 }
}
export function qualifies(k: TakeRecord, hands: number, r: Rules) {
  const c = k.counts,
    total = c.hit + c.missed + c.extra
  return (
    !k.wait &&
    k.way !== 'wait' &&
    !k.assisted &&
    !k.trial &&
    !k.unstable &&
    !k.ramp &&
    !k.input &&
    k.end === 'end' &&
    k.passage?.kind === 'song' &&
    k.from <= k.passage.from + 0.001 &&
    k.coverage?.complete &&
    k.coverage.unreachable === 0 &&
    k.coverage.expected > 0 &&
    c.hit + c.missed >= k.coverage.expected &&
    k.hand === (hands === 1 ? 'L' : hands === 2 ? 'R' : 'B') &&
    k.speed >= r.speed &&
    total > 0 &&
    100 * c.hit >= r.accuracy * total &&
    (!k.timing?.n || Math.abs(k.timing.mean) <= 150)
  )
}
// Fold takes in chronological order. Annual summaries need only the counters.
export function addProgressTake(p: Progress, k: TakeRecord, hands: number, r: Rules) {
  if (!k?.counts || k.trial || k.input || k.unstable) return
  p.count++
  p.last = Math.max(p.last, k.at)
  const pass = qualifies(k, hands, r)
  if (pass) {
    p.passes++
    p.best = Math.max(p.best ?? 0, noteAccuracy(k.counts) ?? 0)
    if (p.passes >= r.passes && (!p.due || k.at >= p.due)) {
      const d = new Date(k.at)
      d.setDate(d.getDate() + [1, 3, 7, 14, 30][Math.min(4, p.review++)])
      p.due = d.getTime()
    }
    p.lastPass = k.at
  } else if (
    p.passes >= r.passes &&
    k.end === 'end' &&
    !k.wait &&
    k.way !== 'wait' &&
    !k.assisted &&
    k.hand === (hands === 1 ? 'L' : hands === 2 ? 'R' : 'B') &&
    k.passage?.kind === 'song' &&
    k.coverage?.complete &&
    !k.coverage.unreachable &&
    (noteAccuracy(k.counts) ?? 100) < r.accuracy
  ) {
    p.review = 0
    p.due = Math.min(p.due, k.at + 86400000)
  }
}

// Only the last ten eligible takes contribute to the suggested repair bar.
// Keep this window across SQL pages, even when a song spans many pages.
export function progressReader(hands: number, rules: Rules) {
  const p = fresh()
  const recent: TakeRecord[] = []
  function add(k: TakeRecord) {
    if (!k || k.input || k.unstable || k.trial) return
    addProgressTake(p, k, hands, rules)
    if (recent.length === 10) recent.shift()
    recent.push(k)
  }
  function finish() {
    const issues = new Map<string, NonNullable<Progress['weak']>>()
    for (let i = recent.length - 1; i >= 0; i--) {
      const k = recent[i]
      for (const [bar, , m, x, w, sec] of k.bars ?? []) {
        if (!m && !x && (!w || sec / w < 2)) continue
        const key = [
          bar,
          k.hand,
          k.wait,
          k.speed,
          k.assisted,
          k.passage?.kind,
          k.passage?.fromBar,
          k.passage?.toBar,
          k.keyboard?.low,
          k.keyboard?.high,
        ].join('/')
        const issue = issues.get(key) ?? {
          bar,
          hand: k.hand,
          wait: k.wait,
          speed: k.speed,
          reason: m ? 'miss' : x ? 'extra' : 'delay',
          count: 0,
        }
        issues.set(key, issue)
        issue.count++
        if (issue.count >= 2 && issue.count > (p.weak?.count ?? 1)) p.weak = issue
      }
    }
    return p
  }
  return { add, finish }
}

export function progress(takes: TakeRecord[], hands: number, r: Rules) {
  const reader = progressReader(hands, r)
  for (const take of takes) reader.add(take)
  return reader.finish()
}
export function stateOf(p: Progress, r: Rules, now = Date.now()) {
  return p.passes >= r.passes ? (p.due <= now ? 'review' : 'mastered') : p.count ? 'learning' : 'new'
}
export type Item = Piece & { progress: Progress }
// Read legacy catalogue stars without copying library preferences into saved edits.
export function isFavourite(item: Item, favourites?: ReadonlySet<string>) {
  return !!item.edit?.favorite || !!favourites?.has(item.path)
}

type Recommendation = { i: Item; score: number; reason: string }

function compareRank(a: Recommendation, b: Recommendation) {
  return b.score - a.score || a.i.path.localeCompare(b.i.path)
}

function* candidates(
  items: Item[],
  range: Reach,
  r: Rules,
  now: number,
  favourites?: ReadonlySet<string>,
) {
  const done = new Map<string, number>()
  let ability = r.ability
  const itemsWithTrouble = new Set<ReturnType<typeof skill>>()
  for (const i of items) {
    if (!i.edit?.exclude && i.progress.weak) itemsWithTrouble.add(skill(i))
    if (i.progress.passes >= r.passes) {
      done.set(i.group, Math.max(done.get(i.group) ?? -1, i.level))
      ability = Math.max(ability, i.level)
    }
  }
  const next = new Map<string, Item>()
  for (const i of items) {
    if (i.edit?.exclude || i.error || !i.analysis || !fits(i.analysis, range) ||
        (i.edit?.later ?? 0) > now ||
        i.level <= (done.get(i.group) ?? -1)) continue
    const old = next.get(i.group)
    const target = done.has(i.group) ? 0 : ability
    const preference = (n: Item) =>
      Math.abs(n.level - target) + (n.level > target ? 2 : 0) - (n.progress.count ? 5 : 0)
    if (!old || preference(i) < preference(old)) next.set(i.group, i)
  }
  for (const i of next.values()) {
    const favourite = isFavourite(i, favourites)
    const preferred = r.categories.includes(i.category),
      continued = i.progress.count > 0,
      step = done.has(i.group)
    const matches = itemsWithTrouble.has(skill(i))
    const score =
      (matches ? 7 : 0) +
      (continued ? 50 : 0) +
      (step ? 18 : 0) +
      (preferred ? 14 : 0) +
      (favourite ? 20 : 0) -
      Math.abs(i.level - ability) * 9 -
      (i.level > ability + 1 ? 24 : 0) -
      (i.progress.last && now - i.progress.last < 86400000 ? 6 : 0)
    yield {
      i,
      score,
      reason: continued
        ? 'continue'
        : step
          ? 'next'
          : favourite
            ? 'favorite'
            : preferred
              ? 'category'
              : matches
                ? 'skill'
                : 'level',
    }
  }
}

export function recommend(items: Item[], range: Reach, r: Rules, now: number,
  favourites?: ReadonlySet<string>, limit = Infinity) {
  const choices = candidates(items, range, r, now, favourites)
  if (limit > 32) {
    const ranked = [...choices].sort(compareRank)
    return limit >= ranked.length ? ranked : ranked.slice(0, limit)
  }
  // Home displays six results. Keep only that prefix, preserving stable ties.
  const best: Recommendation[] = []
  for (const candidate of choices) {
    let at = best.length
    while (at && compareRank(candidate, best[at - 1]) < 0) at--
    if (at >= limit) continue
    best.splice(at, 0, candidate)
    if (best.length > limit) best.pop()
  }
  return best
}

export function minutesFor(total: number) {
  const raw = [0.1, 0.15, 0.25, 0.35, 0.15].map((n) => Math.round(n * total * 100) / 100)
  const times = raw.map(Math.floor)
  const order = times.map((_, i) => i).sort((a, b) => raw[b] - times[b] - (raw[a] - times[a]))
  for (let i = 0, left = total - times.reduce((a, b) => a + b); i < left; i++) times[order[i]]++
  return times
}

export function skill(item?: Item): import('./training').Exercise {
  const a = item?.analysis
  if (!a) return 'major'
  if (a.chord >= 3) return 'playTriad'
  if (a.leaps > 0.2) return 'interval'
  if (a.independence > 0.6) return 'independence'
  if (a.rhythm > 0.4) return 'rhythm'
  return a.span >= 7 ? 'majorArpeggio' : 'major'
}
export function daily(
  items: Item[],
  range: Reach,
  rules: Rules,
  total: number,
  now: number,
  favourites?: ReadonlySet<string>,
) {
  const mins = minutesFor(total)
  const eligible = items.filter(
    (i) => !i.edit?.exclude && !i.error && fits(i.analysis, range) && (i.edit?.later ?? 0) <= now,
  )
  // Each block needs just one winner. A tie keeps the first library entry.
  let choice: Recommendation | undefined
  for (const candidate of candidates(eligible, range, rules, now, favourites)) {
    if (!choice || (choice.i.progress.weak && !candidate.i.progress.weak) ||
        (!!choice.i.progress.weak === !!candidate.i.progress.weak && compareRank(candidate, choice) < 0))
      choice = candidate
  }
  const learn = choice?.i
  let repair: Item | undefined, review: Item | undefined
  for (const i of eligible) {
    const issue = i.progress.weak
    if (!issue) continue
    const best = repair?.progress.weak
    if (!best || issue.count > best.count || (issue.count === best.count && i.progress.last > repair!.progress.last))
      repair = i
  }
  for (const i of eligible)
    if (i.progress.passes >= rules.passes && i.progress.due <= now &&
        i.group !== learn?.group && i.group !== repair?.group &&
        (!review || i.progress.due < review.progress.due))
      review = i
  const technique = skill(learn)
  const fallback = technique === 'rhythm' ? 'interval' : 'rhythm'
  const song = (i: Item, n: number) => ({
    path: i.path,
    songId: i.id,
    revision: i.analysis?.revision,
    minutes: mins[n],
  })
  return [
    { exercise: 'major' as const, minutes: mins[0] },
    {
      exercise: technique === 'major' ? ('independence' as const) : technique,
      minutes: mins[1],
    },
    repair
      ? { ...song(repair, 2), bar: repair.progress.weak!.bar }
      : { exercise: fallback as 'interval' | 'rhythm', minutes: mins[2] },
    learn && learn.group !== repair?.group
      ? song(learn, 3)
      : { exercise: 'memory' as const, minutes: mins[3] },
    review ? song(review, 4) : { exercise: 'pitch' as const, minutes: mins[4] },
  ]
}

export function compareRepair(take: TakeRecord, earlier: TakeRecord[], bar: number, after: number) {
  const target = take.bars.find((b) => b[0] === bar)
  if (!target || take.at < after || !take.coverage?.complete || take.trial || take.input || take.unstable)
    return
  let previous: typeof target | undefined
  let latest = -Infinity
  for (const k of earlier) {
    if (k.at <= latest || k.at >= after || !k.coverage?.complete || k.unstable || k.trial || k.input ||
        k.hand !== take.hand || k.wait !== take.wait || k.speed !== take.speed ||
        !!k.assisted !== !!take.assisted || k.keyboard?.low !== take.keyboard?.low ||
        k.keyboard?.high !== take.keyboard?.high) continue
    const match = k.bars.find(b => b[0] === bar)
    if (match && match[1] + match[2] === target[1] + target[2]) {
      latest = k.at
      previous = match
    }
  }
  if (!previous) return
  return {
    before: previous[2] + previous[3],
    now: target[2] + target[3],
    beforeWait: previous[5],
    nowWait: target[5],
  }
}

export type LessonFilters = { level: string; hands: string; fit: boolean }
export function matchesLesson(
  path: string,
  grade: number | undefined,
  info: (Reach & { hands: number }) | undefined,
  { level, hands, fit }: LessonFilters,
  range: Reach,
) {
  if (level === 'lesson') {
    if (!/ - lesson\.midi?$/i.test(path)) return false
  } else if (level) {
    const suffix = grade === undefined && path.replace(/\.midi?$/i, '').toLowerCase()
    if (suffix ? !suffix.endsWith(' - ' + grades[Number(level)]?.toLowerCase()) : grade !== Number(level))
      return false
  }
  if (fit && !fits(info, range)) return false
  return !hands || (hands === 'unknown' ? !info : info?.hands === Number(hands))
}

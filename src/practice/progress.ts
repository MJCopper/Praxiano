import { t, currentLanguage } from '../utils/i18n'
import { levelName } from './levelNames'
import { CUE_GRACE_SEC, rightShare, type TakeRecord } from './take'
import type { SessionRecord } from './history'

// ── Progress over days and weeks (practice stage 6) ─────────────────────────
// Read from the numbers already kept (practice/history.ts), nothing new saved.
// Like is compared with like: the same way of playing, hand, level and
// whether the song waited. Each day you practised becomes one point: how many
// notes were right, how close to the tempo it flowed (when the song waited),
// the tempo you practised at, how steady the timing was. Then a few plain
// sentences, good news first; what still needs work is said gently, as a
// suggestion, never as a fault. Pure: no store.

export interface Kind { way: TakeRecord['way']; hand: TakeRecord['hand']; level: number; wait: boolean }
const waited = (k: TakeRecord) => k.wait || k.way === 'wait'
// Wait for me is now Play along with Wait on (25. 11.): its earlier takes count as that
export const kindOf = (k: TakeRecord): Kind => k.way === 'wait'
  ? { way: 'practise', hand: 'B', level: 0, wait: true }
  : ({ way: k.way, hand: k.way === 'practise' ? k.hand : 'B', level: k.way === 'perform' ? k.level : 0, wait: waited(k) })
export const kindKey = (k: Kind) => `${k.way}|${k.hand}|${k.level}|${k.wait ? 1 : 0}`

export function kindName(k: Kind): string {
  if (k.way === 'wait') return t`Wait for me`
  if (k.way === 'perform') return t`Spotlight, ${levelName(k.level)}`
  const hand = k.hand === 'L' ? t`left hand` : k.hand === 'R' ? t`right hand` : t`both hands`
  return k.wait ? t`Play along, ${hand}, waiting` : t`Play along, ${hand}`
}

export interface Day {
  date: string               // YYYY-MM-DD, local
  at: number                 // the day's last take
  takes: number
  minutes: number
  right: number | null       // % of notes right (when the song kept going)
  pace: number | null        // % of the tempo it flowed at (when the song waited): 100 = in tempo
  speed: number | null       // the fastest % of the tempo you practised at that day
  spread: number | null      // how much the timing wandered, ms
  bars: Map<number, { notes: number; trouble: number }>
}

const pad = (n: number) => String(n).padStart(2, '0')
export const dayOf = (at: number) => { const d = new Date(at); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` }

/** The takes of one kind, day by day, oldest first */
export function daysOf(takes: TakeRecord[]): Day[] {
  const by = new Map<string, TakeRecord[]>()
  for (const k of [...takes].sort((a, b) => a.at - b.at)) {
    const date = dayOf(k.at)
    const day = by.get(date)
    if (day) day.push(k)
    else by.set(date, [k])
  }
  return [...by.entries()].map(([date, ks]) => {
    let hit = 0, asked = 0, atTempo = 0, real = 0, timed = 0, spread = 0, speed = -Infinity
    const bars = new Map<number, { notes: number; trouble: number }>()
    for (const k of ks) {
      if(k.input!=='mic'){
      hit += k.counts.hit
      asked += k.counts.hit + k.counts.missed
      }
      atTempo += Math.max(0, k.to - k.from) * 100 / k.speed
      real += k.realSec
      speed = Math.max(speed, k.speed)
      if (!waited(k) && k.timing.n >= 4) {
        timed += k.timing.n
        spread += k.timing.spread * k.timing.n
      }
      for (const [bar, h, m, x, w] of k.bars) {
        const v = bars.get(bar) ?? { notes: 0, trouble: 0 }
        v.notes += h + m
        v.trouble += m + x + w
        bars.set(bar, v)
      }
    }
    const w = waited(ks[0])
    return {
      date, at: ks[ks.length - 1].at, takes: ks.length, minutes: Math.round(real / 6) / 10,
      right: !w && asked ? Math.round(hit / asked * 100) : null,
      pace: w && real > 0 ? Math.min(100, Math.round(atTempo / real * 100)) : null,
      speed,
      spread: timed ? Math.round(spread / timed) : null,
      bars,
    }
  })
}

/** Every kind of practice the song has, the most recent first */
export function kindsOf(takes: TakeRecord[]): { kind: Kind; takes: TakeRecord[] }[] {
  const by = new Map<string, { kind: Kind; takes: TakeRecord[]; latest: number }>()
  for (const take of takes) {
    const kind = kindOf(take), key = kindKey(kind)
    const group = by.get(key)
    if (group) {
      group.takes.push(take)
      group.latest = Math.max(group.latest, take.at)
    } else by.set(key, { kind, takes: [take], latest: take.at })
  }
  return [...by.values()].sort((a, b) => b.latest - a.latest).map(({ kind, takes }) => ({ kind, takes }))
}

// ── Bars: a stretch that used to trip you up and doesn't now, and one that
// still does ──────────────────────────────────────────────────────────────────
function stretch(bars: number[], score: (b: number) => number, min: number): { from: number; to: number } | null {
  let best: { from: number; to: number; s: number } | null = null
  for (const a of bars) {
    if (score(a) <= 0) continue   // a stretch starts on a bar that counts
    let s = 0, last = a
    for (let b = a; b < a + 4; b++) { const v = score(b); if (v > 0) { s += v; last = b } }
    if (s >= min && (!best || s > best.s)) best = { from: a, to: last, s }
  }
  return best && { from: best.from, to: best.to }
}

// ── The song as a whole (the Session panel's Progress, 20. 12.) ───────────────
const clock = (at: number) => new Date(at).toLocaleTimeString(currentLanguage, { hour: '2-digit', minute: '2-digit' })
/** "Today, 01:13 PM" or "18 Dec, 01:13 PM" */
export function whenText(at: number): string {
  if (dayOf(at) === dayOf(Date.now())) return t`Today, ${clock(at)}`
  return `${new Date(at).toLocaleDateString(currentLanguage, { day: 'numeric', month: 'short' })}, ${clock(at)}`
}
export function timeText(sec: number): string {
  const m = Math.max(1, Math.round(sec / 60))
  return m < 60 ? t`${m} min` : t`${Math.floor(m / 60)} h ${m % 60} min`
}

export interface SongTotals { seconds: number; sessions: number; bars: number }
export function totalsOf(sessions: SessionRecord[]): SongTotals {
  let seconds = 0, count = 0
  const bars = new Set<number>()
  for (const session of sessions) {
    if (session.takes.length) count++
    for (const take of session.takes) {
      seconds += take.realSec
      for (const [bar] of take.bars) bars.add(bar)
    }
  }
  return { seconds, sessions: count, bars: bars.size }
}

export interface SessionLine { at: number; seconds: number; from: number; to: number; right: number | null }
/** The last few sessions, newest first; right only where the song kept going */
export function recentSessions(sessions: SessionRecord[], n = 4): SessionLine[] {
  return sessions.filter(s => s.takes.length).map(s => {
    const sum = { hit: 0, missed: 0, extra: 0 }
    let at = -Infinity, seconds = 0, from = Infinity, to = -Infinity
    for (const take of s.takes) {
      at = Math.max(at, take.at)
      seconds += take.realSec
      from = Math.min(from, take.fromBar)
      to = Math.max(to, take.toBar)
      if (!waited(take)) {
        sum.hit += take.counts.hit
        sum.missed += take.counts.missed
      }
    }
    return { at, seconds, from, to, right: sum.hit + sum.missed ? Math.round(rightShare(sum) * 100) : null }
  }).sort((a, b) => b.at - a.at).slice(0, n)
}

export interface Section { from: number; to: number }
/** Up to `n` stretches of four bars at most, the strongest first, none overlapping */
function sections(bars: number[], score: (b: number) => number, n: number): Section[] {
  const left = new Map<number, number>(), out: Section[] = []
  for (const bar of bars) {
    const value = score(bar)
    if (value > 0) left.set(bar, value)
  }
  while (left.size && out.length < n) {
    let best: Section & { s: number } | null = null
    for (const a of left.keys()) {
      let s = 0, last = a
      for (let b = a; b < a + 4 && left.has(b); b++) { s += left.get(b)!; last = b }
      if (!best || s > best.s + 1e-9) best = { from: a, to: last, s }
    }
    if (!best) break
    out.push({ from: best.from, to: best.to })
    for (let b = best.from; b <= best.to; b++) left.delete(b)
  }
  return out
}

/** Where you spent the most rounds: bars played clearly more often than the rest
 *  (nothing to say for a song only ever played straight through) */
export function practisedMost(takes: TakeRecord[], n = 3): Section[] {
  const times = new Map<number, number>()
  for (const k of takes) for (const [b] of k.bars) times.set(b, (times.get(b) ?? 0) + 1)
  let least = Infinity, most = 0
  for (const count of times.values()) {
    least = Math.min(least, count)
    most = Math.max(most, count)
  }
  if (most < 3 || most < least * 1.5) return []
  const over = Math.max(3, most * 0.6)
  return sections([...times.keys()].sort((a, b) => a - b), b => (times.get(b)! >= over ? times.get(b)! : 0), n)
}

/** Bars that gave trouble on the last days you played them */
export function needAttention(takes: TakeRecord[], n = 3): Section[] {
  // Newest first, so after the second distinct day for each bar all
  // older days can be ignored. Include every take on both retained days.
  const byBar = new Map<number, { first: string; second?: string; notes: number; trouble: number; priorTrouble: number }>()
  for (const k of [...takes].sort((a, b) => b.at - a.at)) {
    const date = dayOf(k.at)
    for (const [b, h, m, x, w, seconds] of k.bars) {
      let v = byBar.get(b)
      if (!v) {
        v = { first: date, notes: 0, trouble: 0, priorTrouble: 0 }
        byBar.set(b, v)
      } else if (date !== v.first) {
        v.second ??= date
        if (date !== v.second) continue
      }
      v.notes += h + m + x
      const trouble = m + x + (k.delayedCues === undefined ? w : Math.max(0, seconds - w * CUE_GRACE_SEC))
      // Preserve per-day summation order near the 20% threshold.
      if (date === v.first) v.trouble += trouble
      else v.priorTrouble += trouble
    }
  }
  const rate = (b: number) => {
    const v = byBar.get(b)!
    const r = v.notes >= 2 ? (v.trouble + v.priorTrouble) / v.notes : 0
    return r >= 0.2 ? r : 0
  }
  return sections([...byBar.keys()].sort((a, b) => a - b), rate, n)
}

/** `short`: without the days and the bars, for a page that shows those itself */
export function progressWords(days: Day[], short = false): string[] {
  if (!days.length) return []
  if (days.length < 2) return [t`Play it again on another day to see how it's coming along.`]
  const first = days[0], last = days[days.length - 1]
  const since = new Date(first.at).toLocaleDateString(currentLanguage, { day: 'numeric', month: 'long' })
  const lines = short ? [] : [t`Practised on ${days.length} days since ${since}.`]
  let good = 0
  const firstOf = <K extends 'right' | 'pace' | 'speed' | 'spread'>(key: K) => days.find(d => d[key] !== null)?.[key] ?? null
  const r0 = firstOf('right'), p0 = firstOf('pace'), s0 = firstOf('speed'), t0 = firstOf('spread')
  if (r0 !== null && last.right !== null) {
    if (r0 >= 95 && last.right >= 95) { lines.push(t`Nearly every note has been right from the start.`); good++ }
    else if (last.right - r0 >= 5) { lines.push(t`The right notes went from ${r0} % to ${last.right} %.`); good++ }
  }
  if (p0 !== null && last.pace !== null && last.pace - p0 >= 5) { lines.push(t`It flows much closer to the tempo now: from ${p0} % of it to ${last.pace} %.`); good++ }
  if (s0 !== null && last.speed !== null && last.speed > s0) { lines.push(t`You practise it at ${last.speed} % of the tempo now, up from ${s0} %.`); good++ }
  if (t0 !== null && last.spread !== null && t0 >= 30 && last.spread <= t0 * 0.8) { lines.push(t`Your timing is steadier than when you started.`); good++ }

  if (short) return lines.length ? lines : [t`It's holding steady: keep going, it settles with time.`]

  // Only compare bars with enough notes on the latest practice day.
  const earlier = new Map<number, { notes: number; trouble: number }>()
  for (const [bar, value] of last.bars) {
    if (value.notes >= 2) earlier.set(bar, { notes: 0, trouble: 0 })
  }
  for (let i = 0; i < days.length - 1; i++) {
    for (const [bar, value] of days[i].bars) {
      const sum = earlier.get(bar)
      if (!sum) continue
      sum.notes += value.notes
      sum.trouble += value.trouble
    }
  }
  const cleaner = new Map<number, number>(), difficult = new Map<number, number>()
  for (const [bar, sum] of earlier) {
    if (sum.notes < 2) continue
    const before = sum.trouble / sum.notes
    if (before < 0.2) continue
    const now = last.bars.get(bar)!
    const rate = now.trouble / now.notes
    if (rate <= before / 2) cleaner.set(bar, before - rate)
    if (rate >= 0.2) difficult.set(bar, rate)
  }
  const allBars = [...earlier.keys()].sort((a, b) => a - b)
  const better = stretch(allBars, b => cleaner.get(b) ?? 0, 0.25)
  if (better) { lines.push(better.from === better.to ? t`Bar ${better.from} is much cleaner than it was.` : t`Bars ${better.from}–${better.to} are much cleaner than they were.`); good++ }
  if (!good) lines.push(t`It's holding steady: keep going, it settles with time.`)
  const still = stretch(allBars, b => difficult.get(b) ?? 0, 0.25)
  if (still && !(better && still.from <= better.to && still.to >= better.from)) {
    lines.push(still.from === still.to ? t`Bar ${still.from} still trips you up now and then: worth a loop.` : t`Bars ${still.from}–${still.to} still trip you up now and then: worth a loop.`)
  }
  return lines
}

/** What the picture shows for this kind: notes right, or (when the song
 *  waited) how close to the tempo it flowed */
export const measureOf = (k: Kind): 'right' | 'pace' => (k.wait ? 'pace' : 'right')

import { create } from 'zustand'
import { noteAccuracy, type TakeRecord } from './take'
import type { Outcome } from './matcher'

export type Verdict = 'hit' | 'early' | 'late' | 'miss' | 'wrong'
export const emptyLive = {
  hit: 0,
  missed: 0,
  extra: 0,
  streak: 0,
  best: 0,
  at: 0,
  verdict: null as Verdict | null,
}
export function nextLive(s: typeof emptyLive, o: Outcome, ms: number, wait: boolean, at: number) {
  const hit = o.kind === 'hit'
  const streak = hit ? s.streak + 1 : 0
  const verdict: Verdict = hit
    ? wait || Math.abs(ms) <= 50
      ? 'hit'
      : ms < 0
        ? 'early'
        : 'late'
    : o.kind === 'extra'
      ? 'wrong'
      : 'miss'
  return {
    hit: s.hit + Number(hit),
    missed: s.missed + Number(o.kind === 'missed'),
    extra: s.extra + Number(o.kind === 'extra'),
    streak,
    best: Math.max(s.best, streak),
    at,
    verdict,
  }
}
export function eligible(k: TakeRecord) {
  return (
    !k.trial &&
    k.input !== 'mic' &&
    !k.unstable &&
    k.coverage?.complete &&
    k.passage &&
    k.passage.kind !== 'section' &&
    k.from <= k.passage.from + 1e-6 &&
    k.end === (k.passage.kind === 'loop' ? 'loop' : 'end') &&
    noteAccuracy(k.counts) !== null
  )
}
function comparable(a: TakeRecord, b: TakeRecord) {
  return (
    a.hand === b.hand &&
    a.wait === b.wait &&
    a.way === b.way &&
    a.level === b.level &&
    a.speed === b.speed &&
    !!a.assisted === !!b.assisted &&
    a.keyboard?.low === b.keyboard?.low &&
    a.keyboard?.high === b.keyboard?.high &&
    a.passage?.kind === b.passage?.kind &&
    a.passage?.from === b.passage?.from &&
    a.passage?.to === b.passage?.to &&
    a.coverage?.expected === b.coverage?.expected &&
    a.coverage?.unreachable === b.coverage?.unreachable
  )
}
export function compareRound(k: TakeRecord, earlier: TakeRecord[]) {
  if (!eligible(k)) return null
  const score = noteAccuracy(k.counts)!
  let previous: number | undefined,
    best = -1,
    last = -Infinity
  for (const past of earlier) {
    if (past.at >= k.at || !eligible(past) || !comparable(k, past)) continue
    const value = noteAccuracy(past.counts)!
    best = Math.max(best, value)
    if (past.at > last) {
      last = past.at
      previous = value
    }
  }
  return { score, previous, best: Math.max(best, score), record: best >= 0 && score > best }
}
// Only drill a bar if it still causes errors and has done so on another recent pass.
export function difficultBar(k: TakeRecord, earlier: TakeRecord[]) {
  if (!eligible(k) || !k.counts.hit) return null
  const recent = earlier
    .filter((p) => p.at < k.at && eligible(p) && comparable(k, p))
    .sort((a, b) => b.at - a.at)
    .slice(0, 4)
  const past = new Map<number, number>()
  for (const p of recent)
    for (const [bar, , miss, extra] of p.bars) if (miss + extra) past.set(bar, (past.get(bar) ?? 0) + 1)
  let pick: number | null = null,
    weight = 0
  for (const [bar, , miss, extra] of k.bars) {
    const severity = (past.get(bar) ?? 0) * (miss + extra)
    if (severity > weight) {
      weight = severity
      pick = bar
    }
  }
  return pick
}
export const useFeedback = create(() => ({
  live: emptyLive,
  round: null as TakeRecord | null,
  autoBar: false,
  hud: true,
  drill: null as number | null,
}))

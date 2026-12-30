import { dayOf } from './progress'
import { noteAccuracy, type TakeRecord } from './take'

export type ProgressHand = TakeRecord['hand'] | 'unknown'
export type PassageKind = 'song' | 'section' | 'loop' | 'unknown'
export interface ProgressPassage {
  key: string
  kind: PassageKind
  fromBar: number
  toBar: number
}

export function progressHand(take: TakeRecord): ProgressHand {
  return take.hand === 'L' || take.hand === 'R' || take.hand === 'B' ? take.hand : 'unknown'
}

export const waitedForNotes = (take: TakeRecord) => take.wait || take.way === 'wait'

export function progressPassage(take: TakeRecord): ProgressPassage {
  const { fromBar, toBar } = take.passage ?? take
  // Older takes only know the part actually played. A take stopped near the
  // start could have been a loop or a full-song attempt, so keep it separate.
  const kind = take.passage?.kind ?? (take.end === 'loop' ? 'loop'
    : take.from > 0 || fromBar > 1 ? 'section' : take.end === 'end' ? 'song' : 'unknown')
  return { kind, fromBar, toBar, key: kind === 'song' || kind === 'unknown' ? kind : `${kind}:${fromBar}:${toBar}` }
}

export function completedTake(take: TakeRecord): boolean {
  return take.coverage?.complete ?? (take.end === 'end' || take.end === 'loop')
}

export interface ProgressDay {
  date: string
  at: number
  right: number | null
  minSpeed: number
  maxSpeed: number
  seconds: number
  takes: number
}

export function progressTotals(takes: readonly TakeRecord[]) {
  const counts = { hit: 0, missed: 0, extra: 0 }
  let seconds = 0, minSpeed = Infinity, maxSpeed = -Infinity
  let cues = 0, waitSeconds = 0, timing = 0, timed = 0, complete = 0
  for (const take of takes) {
    if(take.input!=='mic'){
    counts.hit += take.counts.hit
    counts.missed += take.counts.missed
    counts.extra += take.counts.extra
    }
    seconds += take.realSec
    minSpeed = Math.min(minSpeed, take.speed)
    maxSpeed = Math.max(maxSpeed, take.speed)
    cues += take.waits
    waitSeconds += take.waitSec
    if (!waitedForNotes(take)) {
      timing += take.timing.mean * take.timing.n
      timed += take.timing.n
    }
    if (completedTake(take)) complete++
  }
  return {
    ...counts, seconds, minSpeed, maxSpeed, cues, waitSeconds, complete,
    takes: takes.length, right: noteAccuracy(counts), timing: timed ? Math.round(timing / timed) : null,
  }
}

export function dailyProgress(takes: readonly TakeRecord[]): ProgressDay[] {
  const groups = new Map<string, TakeRecord[]>()
  for (const take of [...takes].sort((a, b) => a.at - b.at)) {
    const date = dayOf(take.at)
    const group = groups.get(date)
    if (group) group.push(take)
    else groups.set(date, [take])
  }
  return [...groups].map(([date, group]) => ({
    date, at: group[group.length - 1].at, ...progressTotals(group),
  }))
}

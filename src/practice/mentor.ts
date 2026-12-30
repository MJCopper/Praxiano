import { create } from 'zustand'
import type { TakeRecord } from './take'
export const useMentor = create(() => ({
  memory: false,
  stage: 0,
  adaptive: false,
  follow: false,
  ghost: 'off' as 'off' | 'previous' | 'best',
}))
export function adjustStage(stage: number, score: number) {
  return score >= 95 ? Math.min(3, stage + 1) : score < 80 ? Math.max(0, stage - 1) : stage
}
export function mistakes(take: Pick<TakeRecord, 'played' | 'wait'>) {
  const events = [...(take.played ?? [])].sort((a, b) => a[0] - b[0])
  const result = { chords: 0, leaps: 0, early: 0, late: 0, repeated: 0 }
  let lastError = -1
  for (let i = 0; i < events.length; i++) {
    const [time, key, , kind, ms] = events[i]
    if (kind === 0) {
      if (!take.wait && ms < -50) result.early++
      if (!take.wait && ms > 50) result.late++
      continue
    }
    if (lastError === key) result.repeated++
    lastError = key
    if ([events[i - 1], events[i + 1]].some((e) => e && Math.abs(time - e[0]) < 0.06)) result.chords++
    else if (i && Math.abs(events[i - 1][1] - key) >= 7) result.leaps++
  }
  return result
}
export function followRate(previous: number, seconds: number, elapsed: number) {
  if (elapsed < 0.06 || elapsed > 4 || seconds < 0.05) return previous
  return 0.65 * previous + 0.35 * Math.min(1.6, Math.max(0.45, seconds / elapsed))
}

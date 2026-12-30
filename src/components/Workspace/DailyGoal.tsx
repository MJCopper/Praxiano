import { useState, useEffect } from 'react'
import { dayOf } from '../../practice/progress'
import { waitedForNotes } from '../../practice/progressByHand'
import { Meter } from './Controls'
import { t } from '../../utils/i18n'
export type History = Awaited<ReturnType<Window['electronAPI']['practiceDashboard']>>
export function dateAgo(days: number) {
  const date = new Date()
  date.setDate(date.getDate() - days)
  return dayOf(date.getTime())
}
export function totals(rows: History['takes']) {
  let hit = 0,
    missed = 0,
    extra = 0,
    seconds = 0,
    timing = 0,
    timed = 0
  for (const { take } of rows) {
    if (take.input === 'mic') {
      seconds += take.realSec || 0
      continue
    }
    hit += take.counts.hit || 0
    missed += take.counts.missed || 0
    extra += take.counts.extra || 0
    seconds += take.realSec || 0
    if (!waitedForNotes(take) && take.timing?.n) {
      timed += take.timing.n
      timing += take.timing.mean * take.timing.n
    }
  }
  const total = hit + missed + extra
  return {
    minutes: Math.floor(seconds / 60),
    notes: hit + extra,
    accuracy: total ? Math.round((hit / total) * 100) + '%' : '–',
    timing: timed ? Math.round(timing / timed) + ' ms' : '–',
  }
}

export function DailyGoal() {
  const [summary, show] = useState<{
    minutes: number
    goal: number
    accuracy: string
    more: boolean
    streak: number
  }>()
  useEffect(() => {
    let live = true
    const api = window.electronAPI
    void Promise.all([api.practiceDashboard(), api.getPrefs(['goals.daily'])])
      .then(([history, prefs]) => {
        if (!live) return
        const today = dateAgo(0)
        const days = new Set(history.takes.map((row) => dayOf(row.take.at)))
        const start = days.has(today) ? 0 : 1
        let streak = 0
        while (days.has(dateAgo(start + streak))) streak++
        show({
          ...totals(history.takes.filter((row) => dayOf(row.take.at) === today)),
          streak,
          goal: Number(prefs['goals.daily']) || 15,
          more: history.more,
        })
      })
      .catch(() => {
        if (live) show(undefined)
      })
    return () => {
      live = false
    }
  }, [])
  if (!summary) return null
  const { minutes, goal, accuracy, streak, more } = summary
  return (
    <div className="ws-daily">
      <Meter value={minutes} max={goal} label={t`Today · ${minutes} / ${goal} min`} />
      <small>
        {t`${accuracy} accuracy`} · {t`${streak} day streak`} {more && t`· Loaded history`}
      </small>
    </div>
  )
}

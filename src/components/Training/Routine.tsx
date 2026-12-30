import { useState, useEffect } from 'react'
import { useCourse } from '../../store/curriculum'
import { t } from '../../utils/i18n'
import type { YearData } from '../../practice/catalogSql'
import type { Exercise } from '../../practice/training'
export function Routine({ modes }: { modes: Record<Exercise, string> }) {
  const now = new Date().getFullYear()
  const [year, setYear] = useState(now)
  const [data, show] = useState<YearData | null>()
  const [first, setFirst] = useState(now)
  const { rules, schedule } = useCourse()
  useEffect(() => {
    let live = true
    show(undefined)
    void window.electronAPI
      .courseYear(year, rules)
      .then((s) => {
        if (live) {
          show(s)
          setFirst(Math.max(1970, Math.min(now, s?.first ?? now)))
        }
      })
      .catch(() => {
        if (live) show(null)
      })
    return () => {
      live = false
    }
  }, [year, rules])
  return (
    <details className="course-card">
      <summary>{t`Year in review`}</summary>
      <div className="training-row">
        <select value={year} aria-label={t`Year`} onChange={(e) => setYear(+e.target.value)}>
          {Array.from({ length: now - first + 1 }, (_, i) => (
            <option key={i}>{now - i}</option>
          ))}
        </select>
        {data === undefined ? (
          t`Loading…`
        ) : data === null ? (
          t`History unavailable`
        ) : (
          <>
            <span>{t`${data.days} active days · ${data.songs} songs · ${data.minutes} minutes of song practice · ${data.attempts} exercises`}</span>
            <span>{t`${data.pieces} pieces · ${data.mastered} arrangements meeting the goal this year · ${data.blocks} routine blocks with activity`}</span>
            {data.improving.length > 0 && (
              <span>
                {t`Improving over the last ten rounds`} ·{' '}
                {data.improving.map((k) => modes[k as Exercise] ?? k).join(', ')}
              </span>
            )}
            {schedule && (
              <span>
                {schedule.date} · {schedule.blocks.filter((b) => b.status === 'done').length}/
                {schedule.blocks.length} {t`blocks complete`}
              </span>
            )}
          </>
        )}
      </div>
    </details>
  )
}

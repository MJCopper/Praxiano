import { t } from '../../utils/i18n'
import './feedback.css'

export function NoteMetrics({
  counts,
  accuracy,
  bestStreak,
}: {
  counts: { hit: number; missed: number; extra: number }
  accuracy: number | null
  bestStreak?: number | null
}) {
  return (
    <dl className="round-metrics" aria-label={t`Note results`}>
      <div>
        <dt>{t`Note accuracy`}</dt>
        <dd>{accuracy === null ? '–' : accuracy + '%'}</dd>
      </div>
      <div>
        <dt>{t`Correct`}</dt>
        <dd>{counts.hit}</dd>
      </div>
      <div>
        <dt>{t`Missed`}</dt>
        <dd>{counts.missed}</dd>
      </div>
      <div>
        <dt>{t`Extra notes`}</dt>
        <dd>{counts.extra}</dd>
      </div>
      {bestStreak != null && (
        <div>
          <dt>{t`Best streak`}</dt>
          <dd>{bestStreak}</dd>
        </div>
      )}
    </dl>
  )
}

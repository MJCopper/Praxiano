import { LessonNotice } from './LessonNotice'
import { useMemo } from 'react'
import { useStore } from '../../store'
import { t } from '../../utils/i18n'
import { usePractice, setTrialCard, prepareFromPractice } from '../../practice/practiceMode'
import { trialReport } from '../../practice/trialReport'
export default function PracticeTrialCard() {
  const open = usePractice((s) => s.trialCard && s.trial && s.active)
  const playing = useStore((s) => s.playbackState === 'playing')
  const midi = useStore((s) => s.midi)
  const report = useMemo(() => (open ? trialReport() : null), [open, midi]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!open || playing || !report) return null
  const close = () => setTrialCard(false)
  return (
    <LessonNotice
      placement="trial-card"
      title={t`Not a lesson yet`}
      close={close}
      actions={
        <>
          {report.action && (
            <button data-primary onClick={() => prepareFromPractice()}>{t`Make it a lesson`}</button>
          )}
          <button data-primary={!report.action} onClick={close}>{t`Play it as it is`}</button>
        </>
      }
    >
      <p>
        <strong>{report.why}</strong>
      </p>
      <p>{t`You can play with both hands. The score and individual hand practice are unavailable, and this take won't count towards your progress.`}</p>
      {report.found.length > 0 && (
        <div>
          <strong>{t`What Praxiano found`}</strong>
          <ul>
            {report.found.map((f, i) => (
              <li key={i}>{f}</li>
            ))}
          </ul>
        </div>
      )}
      <p>{report.todo}</p>
    </LessonNotice>
  )
}

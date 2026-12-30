import { Piano, Spotlight } from 'lucide-react'
import {
  automaticLeftAvailable,
  automaticLeftOn,
  toggleAutoLeft,
  usePractice,
} from '../../practice/practiceMode'
import { levelName, levelMood, levelTip } from '../../practice/levelNames'
import { RAMP_ROUNDS, RAMP_START, RAMP_STEP } from '../../practice/take'
import { useStore } from '../../store'
import { t } from '../../utils/i18n'
import './practiceModes.css'

export function PracticeModes({ close }: { close?: () => void }) {
  const p = usePractice()
  const available = useStore((s) => automaticLeftAvailable(s.tracks))
  useStore((s) => s.practiceAutoLeftHand)
  const performing = p.way === 'perform'
  const waiting = p.way === 'wait' || (p.way === 'practise' && p.waitOn)
  const rule = p.lesson?.step === 'ramp' ? p.lesson.tempoRule : p.tempoRule
  const rules = {
    1: t`25–200% tempo · optional metronome`,
    2: t`80–100% tempo · no metronome`,
    3: t`Original tempo · no metronome`,
  }
  function manual(patch: Partial<typeof p>) {
    usePractice.setState({ way: 'practise', lesson: null, guidedHand: null, ...patch })
  }
  return (
    <div className="practice-modes">
      <div className="mode-buttons" role="group" aria-label={t`How you play`}>
        <button
          aria-pressed={!performing}
          onClick={() => {
            if (performing) manual({})
          }}
        >
          <Piano size={16} />
          {t`Play along`}
        </button>
        <button
          disabled={p.trial}
          aria-pressed={performing}
          onClick={() => {
            if (!performing) manual({ way: 'perform' })
          }}
        >
          <Spotlight size={16} />
          {t`Spotlight`}
        </button>
      </div>
      {p.trial && <small>{t`Make this song a lesson to use Spotlight.`}</small>}
      {performing ? (
        <div className="spotlight-levels" role="group" aria-label={t`Spotlight level`}>
          <small>{t`Play continuously without Wait. Choose a level.`}</small>
          {([1, 2, 3] as const).map((level) => (
            <button
              key={level}
              title={`${levelMood(level)} · ${levelTip(level)}`}
              aria-pressed={level === p.level}
              onClick={() => {
                if (level !== p.level) manual({ way: 'perform', level })
                close?.()
              }}
            >
              <strong>{levelName(level)}</strong>
              <small>{rules[level]}</small>
            </button>
          ))}
        </div>
      ) : (
        <>
          <div className="mode-buttons" role="group" aria-label={t`Practice mode`}>
            <button aria-pressed={waiting} onClick={() => manual({ waitOn: !waiting })}>{t`Wait`}</button>
            <button
              disabled={!available}
              aria-pressed={automaticLeftOn()}
              onClick={toggleAutoLeft}
            >{t`Auto left`}</button>
            <button
              aria-pressed={p.ramp}
              disabled={p.trial}
              onClick={() => manual({ ramp: !p.ramp, waitOn: waiting })}
            >{t`Speed up`}</button>
          </div>
          {p.ramp && (
            <small>
              {rule
                ? t`${rule.start}% to ${rule.target}% · ${rule.threshold}% accuracy · ${rule.rounds} rounds`
                : t`Start at ${RAMP_START}%. Increase by ${RAMP_STEP} percentage points after ${RAMP_ROUNDS} clean rounds.`}
            </small>
          )}
        </>
      )}
    </div>
  )
}

import { useShallow } from 'zustand/react/shallow'
import { waitSelected } from '../../piano/mode'
import { PracticeToggles } from '../Workspace/PracticeToggles'
import { Piano, Spotlight } from 'lucide-react'
import { setHearMine, usePractice } from '../../practice/practiceMode'
import { levelName, levelMood, levelTip } from '../../practice/levelNames'
import { RAMP_ROUNDS, RAMP_START, RAMP_STEP } from '../../practice/take'
import { t } from '../../utils/i18n'
import './practiceModes.css'

export function PracticeModes({ close }: { close?: () => void }) {
  const p = usePractice(useShallow(({ way, level, waitOn, hearMine, trial, ramp, lesson, tempoRule }) =>
    ({ way, level, waitOn, hearMine, trial, ramp, rule: lesson?.step === 'ramp' ? lesson.tempoRule : tempoRule })))
  const performing = p.way === 'perform'
  const waiting = waitSelected(p)
  const rule = p.rule
  const rules = {
    1: t`25–200% tempo · optional metronome`,
    2: t`80–100% tempo · no metronome`,
    3: t`Original tempo · no metronome`,
  }
  function manual(patch: Partial<Pick<typeof p, 'way' | 'level' | 'ramp' | 'waitOn'>>) {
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
              data-hint={`${levelMood(level)} · ${levelTip(level)}`}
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
            <PracticeToggles placement="menu" />
            <button
              aria-pressed={p.ramp}
              disabled={p.trial}
              onClick={() => manual({ ramp: !p.ramp, waitOn: waiting })}
            >{t`Speed up`}</button>
          </div>
          {!waiting && p.way === 'practise' && (
            <label>
              <input type="checkbox" checked={p.hearMine} onChange={e => setHearMine(e.currentTarget.checked)} />
              {t`Guide audio`}
              <small>{t`Play my part quietly with me`}</small>
            </label>
          )}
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

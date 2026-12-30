import { PracticeNumber } from './PracticeNumber'
import { useSession } from '../../practice/session'
import { useState } from 'react'
import { usePractice } from '../../practice/practiceMode'
import { preset, validRule, type TempoRule } from '../../practice/tempoRule'
import { t } from '../../utils/i18n'

const limits: Record<keyof TempoRule, [number, number]> = {
  start: [25, 100],
  target: [25, 100],
  floor: [25, 100],
  threshold: [50, 100],
  increase: [1, 25],
  rounds: [1, 5],
  failures: [2, 5],
  decrease: [0, 25],
}
export function TempoOptions() {
  const rule = usePractice((p) => p.tempoRule)
  const ramp = usePractice((p) => p.ramp)
  const outcome = useSession((s) => s.ramp.outcome)
  const [draft, set] = useState(rule ?? preset)
  const labels: Record<keyof TempoRule, string> = {
    start: t`Start %`,
    target: t`Target %`,
    threshold: t`Accuracy %`,
    increase: t`Increase`,
    rounds: t`Passing rounds`,
    failures: t`Failed rounds before slowdown`,
    decrease: t`Decrease (0 disables)`,
    floor: t`Minimum %`,
  }
  return (
    <details className="tempo-options">
      <summary>
        {t`Speed up rule`} · {rule ? t`${rule.threshold}% accuracy` : t`Clean rounds`}
      </summary>
      {ramp && outcome && (
        <p>
          {outcome === 'slower'
            ? t`Slowed after repeated failed rounds.`
            : outcome === 'raised'
              ? t`Target met. Speed increased.`
              : outcome === 'qualified'
                ? t`Accuracy target met.`
                : outcome === 'below'
                  ? t`Below target accuracy.`
                  : outcome === 'delay'
                    ? t`Too much time at cues.`
                    : t`Use a full, unassisted keyboard take at steady speed.`}
        </p>
      )}
      {ramp ? (
        <p>{t`Finish or disable Speed up before changing its rule.`}</p>
      ) : (
        <>
          <p>{t`Applies to Speed up and the guided speed step. Use full unassisted takes. Wait delay limits still apply.`}</p>
          {(Object.keys(labels) as (keyof TempoRule)[]).map((k) => (
            <PracticeNumber
              key={k}
              label={labels[k]}
              min={limits[k][0]}
              max={limits[k][1]}
              value={draft[k]}
              change={(v) => set({ ...draft, [k]: v })}
            />
          ))}
          {!validRule(draft) && (
            <small role="alert">{t`Use whole numbers. Minimum ≤ start ≤ target within 25–100. Accuracy 50–100, steps 1–25, passing rounds 1–5, failed rounds 2–5.`}</small>
          )}
          <button
            data-primary
            disabled={!validRule(draft)}
            onClick={() => usePractice.setState({ tempoRule: draft })}
          >{t`Apply accuracy rule`}</button>
          <button
            onClick={() => {
              set(preset)
              usePractice.setState({ tempoRule: null })
            }}
          >{t`Reset to clean rounds`}</button>
        </>
      )}
    </details>
  )
}

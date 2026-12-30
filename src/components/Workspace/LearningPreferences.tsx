import { useEffect, useMemo, useState } from 'react'
import { useCourse, changeRules, readRules } from '../../store/curriculum'
import { grades } from '../../practice/curriculum'
import { t } from '../../utils/i18n'

export function LearningPreferences() {
  const rules = useCourse((s) => s.rules)
  const items = useCourse((s) => s.items)
  const categories = useMemo(
    () => [...new Set([...rules.categories, ...items.map((i) => i.category)])].sort(),
    [items, rules.categories],
  )
  const [status, setStatus] = useState('loading')
  useEffect(() => {
    let current = true
    void readRules()
      .then(() => {
        if (current) setStatus('ready')
      })
      .catch(() => {
        if (current) setStatus('error')
      })
    return () => {
      current = false
    }
  }, [])
  if (status !== 'ready') return <span>{status === 'loading' ? t`Loading…` : t`Settings unavailable`}</span>
  return (
    <div className="ws-learning">
      <div className="training-row">
        <label>
          {t`Starting level`}{' '}
          <select value={rules.ability} onChange={(e) => changeRules({ ability: +e.target.value })}>
            {grades.map((g, n) => (
              <option key={g} value={n}>
                {g}
              </option>
            ))}
          </select>
        </label>
        <label>
          <input
            type="checkbox"
            checked={rules.method}
            onChange={() => changeRules({ method: !rules.method })}
          />
          {t`Follow Clementi in order`}
        </label>
        <label>
          <input type="checkbox" checked={rules.auto} onChange={() => changeRules({ auto: !rules.auto })} />
          {t`Automatically advance guided steps`}
        </label>
      </div>
      {categories.length > 0 && (
        <fieldset>
          <legend>{t`Preferred categories`}</legend>
          <div className="training-row">
            {categories.map((c) => (
              <button
                key={c}
                aria-pressed={rules.categories.includes(c)}
                onClick={() =>
                  changeRules({
                    categories: rules.categories.includes(c)
                      ? rules.categories.filter((x) => x !== c)
                      : [...rules.categories, c],
                  })
                }
              >
                {c}
              </button>
            ))}
          </div>
        </fieldset>
      )}
      <fieldset>
        <legend>{t`Mastery targets`}</legend>
        <div className="training-row">
          {(['accuracy', 'speed', 'passes'] as const).map((k, n) => (
            <label key={k}>
              {[t`Accuracy %`, t`Speed %`, t`Passes`][n]}{' '}
              <select value={rules[k]} onChange={(e) => changeRules({ [k]: +e.target.value })}>
                {[
                  [80, 85, 90, 95, 98, 100],
                  [50, 60, 70, 80, 90, 100],
                  [1, 2, 3, 4, 5],
                ][n].map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
          ))}
        </div>
      </fieldset>
    </div>
  )
}

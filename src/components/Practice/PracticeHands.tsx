import { useStore } from '../../store'
import { useListen } from '../../practice/listen'
import { automaticLeftOn, practisedHand, usePractice, choosePracticeHand } from '../../practice/practiceMode'
import { t } from '../../utils/i18n'
import { getNoteName } from '../../utils/noteNames'
import { HandMarks } from './practiceBar'
import './practiceHands.css'

export function HandChoice({ close }: { close?: () => void }) {
  const only = usePractice((p) => p.onlyHand)
  const trial = usePractice((p) => p.trial)
  const hand = usePractice(() => practisedHand())
  usePractice((p) => p.guidedHand)
  useStore((s) => s.practiceAutoLeftHand)
  useStore((s) => s.tracks)
  const auto = automaticLeftOn()
  return (
    <div className="hand-choice">
      <div role="group" aria-label={t`Hands`}>
        {(['L', 'R', 'B'] as const).map((h) => (
          <button
            key={h}
            disabled={trial || !!only}
            aria-pressed={hand === h}
            onClick={() => {
              choosePracticeHand(h)
              close?.()
            }}
          >
            <HandMarks hand={h} />
            {h === 'L' ? t`Left` : h === 'R' ? t`Right` : t`Both`}
          </button>
        ))}
      </div>
      {auto && <small>{t`You play right. Praxiano sustains the left hand.`}</small>}
    </div>
  )
}

export function useHandRange() {
  // a song Praxiano rebuilt: the hands can be moved apart where they meet (practice/handsApart.ts)
  const rebuilt = useStore((s) => !!s.midi?._arranged)
  // notes of your part beyond your keyboard's keys (practice/listen.ts)
  const reach = useListen((s) => s.reach)
  const octaveIn = useStore((s) => s.octaveIn)
  const movedIn = useStore((s) => s.midi?._octaveIn ?? 0)
  const beyond = reach ? reach.L.below + reach.L.above + reach.R.below + reach.R.above : 0
  return { rebuilt, reach, octaveIn, movedIn, beyond }
}

export function HandRange({ compact = false }: { compact?: boolean }) {
  const { rebuilt, reach, octaveIn, movedIn, beyond } = useHandRange()
  const apart = useStore((s) => s.handsApart)
  const moved = useStore((s) => s.midi?._handsApart ?? 0)
  const naming = useStore((s) => s.noteNaming)
  const accidentals = useStore((s) => s.accidentals)
  const keyName = (m: number) =>
    getNoteName(m, naming === 'sargam' || naming === 'hidden' ? 'english' : naming, accidentals) +
    (Math.floor(m / 12) - 1)
  const reachLines = !reach
    ? []
    : (
        [
          [reach.L.below, t`left-hand`, 'below'],
          [reach.L.above, t`left-hand`, 'above'],
          [reach.R.below, t`right-hand`, 'below'],
          [reach.R.above, t`right-hand`, 'above'],
        ] as [number, string, 'below' | 'above'][]
      )
        .filter(([n]) => n > 0)
        .map(([n, hand, where]) =>
          where === 'below'
            ? n === 1
              ? t`1 ${hand} note is below it.`
              : t`${n} ${hand} notes are below it.`
            : n === 1
              ? t`1 ${hand} note is above it.`
              : t`${n} ${hand} notes are above it.`,
        )

  const showRange = beyond > 0 || movedIn > 0
  if (!showRange && !rebuilt) return null
  const body = (
    <div className="hand-range">
      {showRange && (
        <>
          {reach && (
            <small>
              {t`Your keyboard goes from ${keyName(reach.low)} to ${keyName(reach.high)}.`}{' '}
              {reachLines.join(' ')}
            </small>
          )}
          <label>
            <input
              type="checkbox"
              checked={octaveIn}
              onChange={(e) => useStore.getState().setOctaveIn(e.target.checked)}
            />
            {t`Play them an octave in`}
          </label>
          <small>{t`Move out-of-range notes by an octave during practice. With this off, Wait skips unreachable notes.`}</small>
          {octaveIn && movedIn > 0 && (
            <small>
              {movedIn === 1 ? t`1 note moved an octave in.` : t`${movedIn} notes moved an octave in.`}
            </small>
          )}
        </>
      )}
      {rebuilt && (
        <>
          <label>
            <input
              type="checkbox"
              checked={apart}
              onChange={(e) => useStore.getState().setHandsApart(e.target.checked)}
            />
            {t`Hands apart`}
          </label>
          <small>{t`When both hands need the same keys, move one hand an octave away during practice.`}</small>
          {apart && (
            <small>
              {moved === 0
                ? t`The hands never meet in this song: nothing to move.`
                : moved === 1
                  ? t`1 note moved.`
                  : t`${moved} notes moved.`}
            </small>
          )}
        </>
      )}
    </div>
  )
  return compact ? (
    <details>
      <summary>
        {t`Keyboard range`}
        {beyond > 0 && !octaveIn ? t` · ${beyond} out of range` : null}
      </summary>
      {body}
    </details>
  ) : (
    body
  )
}

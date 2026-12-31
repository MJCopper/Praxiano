import { useCallback, useEffect, useRef, useState } from 'react'
import { playPracticeAccompaniment } from '../../hooks/useAudioEngine'
import { onPlayedKey } from '../../piano/noteLifecycle'
import { triads, useTraining, type Quiz } from '../../practice/training'
import { useStore } from '../../store'
import { getNoteName } from '../../utils/noteNames'
import { t } from '../../utils/i18n'

export function useRoundTimer(seconds: number, running: boolean, done: boolean) {
  const [deadline, setDeadline] = useState(0)
  const [remaining, setRemaining] = useState(seconds)
  useEffect(() => {
    if (!seconds || done || !remaining) return
    if (!deadline) {
      if (running) setDeadline(performance.now() + seconds * 1000)
      return
    }
    const tick = () => setRemaining(Math.max(0, Math.ceil((deadline - performance.now()) / 1000)))
    tick()
    const id = window.setInterval(tick, 100)
    return () => clearInterval(id)
  }, [deadline, seconds, running, done, remaining])
  return {
    expired: seconds > 0 && remaining === 0,
    late: useCallback(() => deadline > 0 && performance.now() >= deadline, [deadline]),
    display: seconds && !done ? <span>{remaining ? t`${remaining} s left` : t`Time’s up`}</span> : null,
  }
}

function question(mode: Quiz, notes: number[]) {
  if (mode === 'nameInterval') {
    const choices = [t`Minor second`, t`Major second`, t`Minor third`, t`Major third`, t`Perfect fourth`, t`Tritone`,
      t`Perfect fifth`, t`Minor sixth`, t`Major sixth`, t`Minor seventh`, t`Major seventh`, t`Octave`]
    const answer = Math.abs(notes[1] - notes[0]) - 1
    return { title: t`Which interval did you hear?`, choices, answer }
  }
  const span = notes[2] - notes[0]
  if (mode === 'quality') {
    const answer = triads.findIndex(pattern => pattern[1] === notes[1] - notes[0] && pattern[2] === span)
    return { title: t`Which chord did you hear?`, choices: [t`Major`, t`Minor`, t`Diminished`, t`Augmented`], answer }
  }
  return { title: t`Which position did you hear?`, choices: [t`Root position`, t`First inversion`, t`Second inversion`],
    answer: span === 7 ? 0 : notes[1] - notes[0] === 5 ? 2 : 1 }
}

export function Recognition({ mode, notes, seconds, next }: {
  mode: Quiz | 'playTriad'; notes: number[]; seconds: number; next: (success: boolean) => void
}) {
  const naming = useStore(s => s.noteNaming)
  const accidentals = useStore(s => s.accidentals)
  const [demo, setDemo] = useState(0)
  const [listening, setListening] = useState(true)
  const held = useRef(new Map<string, number>())
  const [pressed, setPressed] = useState<number[]>([])
  const [misses, setMisses] = useState<number[]>([])
  const [correct, setCorrect] = useState(false)
  const [revealed, setRevealed] = useState(false)
  const timer = useRoundTimer(seconds, !listening, correct || revealed)
  const finished = correct || revealed || timer.expired
  useEffect(() => {
    if (!notes.length) return
    setListening(true)
    const interval = mode === 'nameInterval'
    let voices = (interval ? notes.slice(0, 1) : notes).map(n => playPracticeAccompaniment(n, 82))
    function release() { voices.forEach(stop => stop()); voices = [] }
    const timers: number[] = []
    if (interval) {
      timers.push(window.setTimeout(release, 430))
      timers.push(window.setTimeout(() => { voices = [playPracticeAccompaniment(notes[1], 82)] }, 550))
    }
    timers.push(window.setTimeout(() => { release(); setListening(false) }, interval ? 1000 : 900))
    return () => { timers.forEach(id => clearTimeout(id)); release() }
  }, [mode, notes, demo])
  const { late } = timer
  useEffect(() => {
    if (mode !== 'playTriad' || finished || listening) return
    return onPlayedKey(key => {
      if (late() || !useTraining.getState().open) return
      const id = key.device + '/' + key.note
      if (key.on) {
        held.current.set(id, key.note)
        if (!notes.includes(key.note)) setMisses(old => [...old, key.note])
      } else held.current.delete(id)
      const pitches = [...new Set(held.current.values())]
      setPressed(pitches)
      if (pitches.length === notes.length && notes.every(n => pitches.includes(n))) setCorrect(true)
    })
  }, [mode, finished, listening, notes, late])
  if (!notes.length) return <p>{mode === 'nameInterval' ? t`Select at least two keys.` :
    mode === 'inversion' ? t`Select at least ten keys for inversions.` : t`Select at least nine keys for triads.`}</p>
  const label = (n: number) => getNoteName(n, naming === 'hidden' ? 'english' : naming, accidentals) + (Math.floor(n / 12) - 1)
  const play = mode === 'playTriad'
  const { title, choices, answer } = question(mode === 'playTriad' ? 'quality' : mode, notes)
  return <>
    <div role="status">{finished ? <strong>{correct ? t`Correct` : t`Answer`} · {choices[answer]}</strong>
      : listening ? t`Listen…` : play ? t`Hold all three notes together` : misses.length ? t`Try again` : title} {timer.display}</div>
    {play && !finished && <>
      <strong>{label(notes[0])} · {choices[answer]}</strong>
      <div className="training-row">
        {notes.map(n => <span key={n} aria-current={pressed.includes(n) ? 'step' : undefined}>
          {pressed.includes(n) ? '✓ ' : ''}{label(n)}
        </span>)}
        {pressed.filter(n => !notes.includes(n)).map(n => <span key={n}>{t`Release ${label(n)}`}</span>)}
      </div>
    </>}
    {!play && !finished && <div className="training-row training-choices">
      {choices.map((choice, i) => <button key={i} disabled={listening || misses.includes(i)} onClick={() => {
        if (timer.late()) return
        if (i === answer) setCorrect(true)
        else setMisses(previous => [...previous, i])
      }}>{choice}</button>)}
    </div>}
    {finished && <small>{mode === 'nameInterval' ? (notes[1] > notes[0] ? t`Ascending` : t`Descending`) : t`Low to high`}
      {' · '}{notes.map(label).join(' · ')}</small>}
    <div className="training-row">
      <button disabled={listening || (play && !finished && pressed.length > 0)} onClick={() => setDemo(d => d + 1)}>{t`Hear it`}</button>
      {!play && !finished && <button onClick={() => setRevealed(true)}>{t`Show answer`}</button>}
      <button onClick={() => next(correct && !misses.length)}>{finished ? t`Next` : t`Skip`}</button>
    </div>
  </>
}

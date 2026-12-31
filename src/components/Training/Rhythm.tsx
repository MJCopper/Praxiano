import type { TrainingAttempt } from '../../practice/historySql'
import { useEffect, useState } from 'react'
import { metronomeContext, scheduleMetronomeClick } from '../../hooks/useMetronome'
import { onPlayedKey } from '../../piano/noteLifecycle'
import { useTraining } from '../../practice/training'
import { t } from '../../utils/i18n'

interface RhythmProps {
  slots: number[]
  bpm: number
  offset: number
  next: (clean: boolean, timing: TrainingAttempt['timing']) => void
}

export function Rhythm({ slots, bpm, offset, next }: RhythmProps) {
  const [attempt, setAttempt] = useState(0)
  const [step, setStep] = useState(-1)
  const [errors, setErrors] = useState<number[]>([])
  const [extra, setExtra] = useState(0)
  useEffect(() => {
    if (!attempt) return
    const ctx = metronomeContext()
    const half = 30 / bpm
    const start = ctx.currentTime + 0.2
    const clicks: OscillatorNode[] = []
    // One bar to listen, one to echo. Schedule the entire grid on the audio clock.
    for (let i = 0; i < 16; i++) {
      const accent = i < 8 && slots.includes(i)
      if (accent || i % 2 === 0) clicks.push(scheduleMetronomeClick(start + i * half, accent))
    }
    const latency = ctx.outputLatency || ctx.baseLatency || 0
    const elapsed = () => (ctx.currentTime - start - latency) / half
    const hits = new Map<number, number>()
    const unsubscribe = onPlayedKey(key => {
      if (!key.on || !useTraining.getState().open) return
      const position = elapsed() - 8 - (offset + performance.now() - key.at) / (1000 * half)
      if (position < -0.45 || position >= 8) return
      const slot = Math.round(position)
      const delta = Math.round((position - slot) * 1000 * half)
      if (!slots.includes(slot) || hits.has(slot) || Math.abs(delta) > 100) {
        setExtra(n => n + 1)
        return
      }
      hits.set(slot, delta)
      setErrors([...hits.values()])
    })
    const id = window.setInterval(() => {
      const current = elapsed()
      if (current >= 16 + Math.max(offset, 0) / (1000 * half)) {
        setStep(16)
        clearInterval(id)
        unsubscribe()
      } else setStep(Math.min(15, Math.floor(current)))
    }, 25)
    return () => {
      clearInterval(id)
      unsubscribe()
      for (const click of clicks) click.stop()
    }
  }, [attempt, bpm, offset, slots])
  const done = step === 16
  const clean = done && errors.length === slots.length && !extra
  const last = errors.at(-1)
  function start() {
    metronomeContext()
    setStep(-1)
    setErrors([])
    setExtra(0)
    setAttempt(n => n + 1)
  }
  return <>
    <strong role="status">{done ? t`Matched ${errors.length} of ${slots.length} · ${extra} extra`
      : !attempt ? t`Listen for the high clicks, then echo them on any key.`
      : step < 8 ? t`Listen · four beats` : t`Your turn · tap any key`}</strong>
    <div className="training-row training-pulses">
      {Array.from({ length: 8 }, (_, i) => <span key={i} data-target={slots.includes(i)}
        aria-current={!done && step % 8 === i ? 'step' : undefined}>
        {i % 2 ? '&' : i / 2 + 1} {slots.includes(i) ? '●' : '–'}
      </span>)}
    </div>
    {last !== undefined && <small>{last < 0 ? t`${-last} ms early` : last > 0 ? t`${last} ms late` : t`On time`}</small>}
    <div className="training-row">
      {(!attempt || done) && <button onClick={start}>{attempt ? t`Retry` : t`Start`}</button>}
      <button onClick={() => next(clean && attempt === 1, {errors,extra,targets:slots.length,offset,attempt,done})}>{done ? t`Next` : t`Skip`}</button>
    </div>
  </>
}

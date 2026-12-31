import { useEffect, useState } from 'react'
import { metronomeContext, scheduleMetronomeClick } from '../../hooks/useMetronome'
import { onPlayedKey } from '../../piano/noteLifecycle'
import { t } from '../../utils/i18n'

function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b)
  return (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2
}

export function Calibration({ apply, close }: { apply: (ms: number) => void; close: () => void }) {
  const [run, setRun] = useState(0)
  const [count, setCount] = useState(0)
  const [result, setResult] = useState<number | null>()
  useEffect(() => {
    if (!run) return
    const ctx = metronomeContext()
    const start = ctx.currentTime + 0.4
    const latency = ctx.outputLatency || ctx.baseLatency || 0
    const clicks = Array.from({ length: 12 }, (_, i) => scheduleMetronomeClick(start + i * 0.6, i === 4))
    const samples = new Map<number, number>()
    const off = onPlayedKey(key => {
      if (!key.on) return
      const ms = (ctx.currentTime - latency - start) * 1000 - (performance.now() - key.at)
      const beat = Math.round(ms / 600)
      if (beat < 4 || beat >= 12 || samples.has(beat)) return
      samples.set(beat, ms - beat * 600)
      setCount(samples.size)
    })
    const timer = window.setInterval(() => {
      if (ctx.currentTime < start + latency + 7) return
      clearInterval(timer)
      off()
      const values = [...samples.values()]
      if (values.length < 5) { setResult(null); return }
      const center = median(values)
      const stable = values.filter(v => Math.abs(v - center) <= 60)
      if (stable.length < 5) { setResult(null); return }
      const estimate = Math.round(median(stable))
      setResult(stable.length >= 5 && estimate >= -150 && estimate <= 250 ? estimate : null)
    }, 50)
    return () => { clearInterval(timer); off(); clicks.forEach(click => click.stop()) }
  }, [run])
  return <>
    <strong>{t`Timing calibration`}</strong>
    <span>{t`Listen for four clicks. Starting on the high click, tap any key on each of the next eight beats.`}</span>
    <span role="status">{result === null ? t`Timing was inconsistent or outside the supported range. Try again.`
      : result !== undefined ? t`Suggested offset · ${result} ms` : run ? t`Taps · ${count} of 8` : t`Use the input and speakers you plan to practise with.`}</span>
    <div className="training-row">
      {result != null && <button onClick={() => apply(result)}>{t`Apply offset`}</button>}
      {(!run || result !== undefined) && <button onClick={() => {
        metronomeContext()
        setResult(undefined)
        setCount(0)
        setRun(n => n + 1)
      }}>{run ? t`Retry` : t`Start`}</button>}
      <button onClick={close}>{t`Cancel`}</button>
    </div>
  </>
}

import type { TrainingAttempt } from '../../practice/historySql'
import { useEffect, useRef, useState } from 'react'
import { metronomeContext, scheduleMetronomeClick } from '../../hooks/useMetronome'
import { onPlayedKey } from '../../piano/noteLifecycle'
import { useStore } from '../../store'
import { getNoteName } from '../../utils/noteNames'
import { t } from '../../utils/i18n'

export function Lanes({ keys, targets, bpm, offset, next }: {
  keys: number[]; targets: number[]; bpm: number; offset: number; next: (clean: boolean, timing: TrainingAttempt['timing']) => void
}) {
  const [depth,setDepth]=useState(false)
  const naming = useStore(s => s.noteNaming)
  const accidentals = useStore(s => s.accidentals)
  const errors=useRef<number[]>([])
  const track = useRef<HTMLDivElement>(null)
  const [attempt, setAttempt] = useState(0)
  const [score, setScore] = useState({ hits: 0, extra: 0, done: false })
  useEffect(() => {
    const el = track.current
    if (!attempt || !el) return
    const ctx = metronomeContext()
    const beat = 60 / bpm
    const start = ctx.currentTime + 0.15
    const latency = ctx.outputLatency || ctx.baseLatency || 0
    const elapsed = () => ctx.currentTime - start - latency - 4 * beat
    const clicks = Array.from({ length: targets.length + 4 }, (_, i) => scheduleMetronomeClick(start + i * beat, i % 4 === 0))
    errors.current=[]
    const hits = new Set<number>()
    const bars = Array.from(el.querySelectorAll<HTMLElement>('i'))
    const off = onPlayedKey(key => {
      if (!key.on) return
      const time = elapsed() - (offset + performance.now() - key.at) / 1000
      if (time < -0.15 || time > (targets.length - 1) * beat + 0.15) return
      const index = Math.round(time / beat)
      if (Math.abs(time - index * beat) <= 0.12 && targets[index] === key.note && !hits.has(index)) {
        hits.add(index)
        errors.current.push(Math.round(1000*(time-index*beat)))
        bars[index].style.visibility = 'hidden'
        setScore(s => ({ ...s, hits: s.hits + 1 }))
      } else setScore(s => ({ ...s, extra: s.extra + 1 }))
    })
    let frame: number
    function draw() {
      const time = elapsed()
      // Move one layer using the same audio clock as scoring.
      el!.style.transform = 'translateY(' + (time / (4 * beat) * 100) + '%)'
      if (time < targets.length * beat) frame = requestAnimationFrame(draw)
      else {
        off()
        setScore(s => ({ ...s, done: true }))
      }
    }
    draw()
    return () => { cancelAnimationFrame(frame); off(); clicks.forEach(click => click.stop()) }
  }, [attempt, targets, bpm, offset])
  if (!targets.length) return <p>{t`Choose fewer lanes or a wider keyboard range.`}</p>
  return <>
    <small role="status">{!attempt ? t`Play each key when its block reaches the line.`
      : t`Hits ${score.hits}/${targets.length} · Extra ${score.extra}`}</small>
    <details><summary>{t`Show target sequence`}</summary>
      <p>{targets.map(n=>getNoteName(n,'english',accidentals)+(Math.floor(n/12)-1)).join(' · ')}</p>
    </details>
    <button aria-pressed={depth} onClick={()=>setDepth(!depth)}>{t`3D lanes`}</button>
    <div className={depth?'training-lanes lanes-depth':'training-lanes'}>
      <div className="training-runway">
        <div key={attempt} ref={track} className="training-blocks">
          {targets.map((note, i) => <i key={i} style={{ left: (keys.indexOf(note) + 0.1) * 100 / keys.length + '%',
            width: 80 / keys.length + '%', bottom: i * 25 + '%',color:'#12151d',textAlign:'center',fontStyle:'normal' }}>{keys.indexOf(note)+1}</i>)}
        </div>
      </div>
      <div className="training-keynames">{keys.map(n => <span key={n}>
        {keys.indexOf(n)+1} · {getNoteName(n, naming === 'hidden' ? 'english' : naming, accidentals)}{Math.floor(n / 12) - 1}
      </span>)}</div>
    </div>
    <div className="training-row">
      {(!attempt || score.done) && <button onClick={() => {
        metronomeContext()
        setScore({ hits: 0, extra: 0, done: false })
        setAttempt(n => n + 1)
      }}>{attempt ? t`Retry` : t`Start`}</button>}
      <button onClick={() => next(score.done && attempt === 1 && score.hits === targets.length && !score.extra, {errors:errors.current,extra:score.extra,targets:targets.length,offset,attempt,done:score.done})}>
        {score.done ? t`Next` : t`Skip`}
      </button>
    </div>
  </>
}

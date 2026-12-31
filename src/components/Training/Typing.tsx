import { setTypingShift } from '../../hooks/useComputerPiano'
import { useEffect, useMemo, useRef, useState } from 'react'
import { parseLetters, recommendedShift } from '../../practice/typing'
import { playPracticeAccompaniment } from '../../hooks/useAudioEngine'
import { onPlayedKey } from '../../piano/noteLifecycle'
import { useComputerPiano, computerPianoBase } from '../../store/computerPiano'
import { t } from '../../utils/i18n'
import { isTextEntry } from '../../utils/keyTarget'
export function Typing({ sheet, size }: { sheet: string; size: number }) {
  const { layout, octave, shiftLayer, enabled, smartKey } = useComputerPiano()
  const base = computerPianoBase(octave)
  const [bpm, tempo] = useState(90)
  const [at, seek] = useState(0)
  const [manual, transpose] = useState(0)
  const [mode, run] = useState('')
  const [auto, smart] = useState(true)
  const [errors, wrong] = useState(0)
  const [pressed, mark] = useState<number[]>([])
  const [opacity, fade] = useState(75)
  const [modifiers, highlight] = useState(false)
  const stops = useRef(new Set<() => void>())
  const { cues, invalid } = useMemo(() => parseLetters(sheet, layout, base, bpm), [sheet, layout, base, bpm])
  const shifts = useMemo(() => {
    let s = 0
    return cues.map((c) => (s = recommendedShift(c.keys, base, layout.length, shiftLayer, s)))
  }, [cues, base, layout, shiftLayer])
  const shift = auto ? (shifts[at] ?? 0) : manual
  const current = cues[at]
  useEffect(() => {
    if (mode !== 'practice' || !current) return
    setTypingShift(shift)
    return () => setTypingShift(null)
  }, [mode, current, shift])
  const started = useRef(0)
  useEffect(() => {
    seek(0)
    run('')
    wrong(0)
    mark([])
  }, [cues])
  useEffect(() => {
    if (!mode) return
    const stop = () => run('')
    window.addEventListener('blur', stop)
    return () => {
      window.removeEventListener('blur', stop)
      for (const release of stops.current) release()
      stops.current.clear()
    }
  }, [mode])
  useEffect(() => {
    if (mode && !current) {
      const timer = setTimeout(() => run(''), 600)
      return () => clearTimeout(timer)
    }
    if (!mode || !current) return
    const remaining = new Set(current.keys.filter((k) => !pressed.includes(k)))
    const sound = () => {
      for (const n of current.keys) {
        const release = playPracticeAccompaniment(n, 84)
        stops.current.add(release)
        setTimeout(
          () => {
            if (stops.current.delete(release)) release()
          },
          Math.min(600, 45000 / bpm),
        )
      }
    }
    const next = () => {
      mark([])
      seek(at + 1)
    }
    if (mode === 'auto') {
      const id = setTimeout(
        () => {
          sound()
          next()
        },
        Math.max(0, started.current + current.time * 1000 - performance.now()),
      )
      return () => clearTimeout(id)
    }
    function key(e: KeyboardEvent) {
      if (e.repeat || e.isComposing || isTextEntry(e.target) || e.ctrlKey || e.metaKey || e.altKey) return
      if (e.code === smartKey) {
        e.preventDefault()
        e.stopImmediatePropagation()
        transpose(shifts[at])
        return
      }
      if (mode === 'step' && e.code === 'Space') {
        e.preventDefault()
        e.stopImmediatePropagation()
        sound()
        next()
      }
    }
    window.addEventListener('keydown', key, true)
    const off = onPlayedKey((k) => {
      if (!k.on || mode !== 'practice') return
      if (!remaining.delete(k.note)) {
        wrong((v) => v + 1)
        return
      }
      mark((v) => [...v, k.note])
      if (!remaining.size) next()
    })
    return () => {
      off()
      window.removeEventListener('keydown', key, true)
    }
  }, [at, mode, current, shift, bpm, shifts, smartKey])
  function start(value: string) {
    seek(0)
    wrong(0)
    mark([])
    started.current = performance.now() - (cues[0]?.time ?? 0) * 1000
    run(value)
  }
  function label(keys: number[], s: number) {
    const allUp =
      shiftLayer && keys.some((n) => n - base - s >= layout.length) && keys.every((n) => n - base - s >= 12)
    return keys
      .map((n) => {
        const index = n - base - s
        const up = shiftLayer && (index >= layout.length || allUp)
        return (up ? '↑' : '') + (layout[index - (up ? 12 : 0)] ?? '?' + n)
      })
      .join('+')
  }
  if (!sheet.trim()) return null
  return (
    <div style={{ width: '96%', background: 'rgba(10,15,24,' + opacity / 100 + ')', padding: 8 }}>
      <div className="training-row">
        <label>
          BPM{' '}
          <input
            type="number"
            style={{ width: 60 }}
            min="25"
            max="250"
            value={bpm}
            onChange={(e) => tempo(Math.min(250, Math.max(25, +e.target.value)))}
          />
        </label>
        {!enabled && (
          <button
            onClick={() => useComputerPiano.setState({ enabled: true })}
          >{t`Enable computer keyboard`}</button>
        )}
        {mode && current ? (
          <button onClick={() => run('')}>{t`Stop`}</button>
        ) : (
          <>
            <button disabled={!cues.length} onClick={() => start('auto')}>{t`Auto-play`}</button>
            <button disabled={!cues.length} onClick={() => start('step')}>{t`Step with Space`}</button>
            <button disabled={!cues.length} onClick={() => start('practice')}>{t`Typing practice`}</button>
          </>
        )}
        <label>
          <input type="checkbox" checked={auto} onChange={() => smart(!auto)} />
          {t`Smart transpose`}
        </label>
        {!auto && (
          <label>
            {smartKey}{' '}
            <input
              style={{ width: 55 }}
              type="number"
              min="-60"
              max="60"
              value={manual}
              onChange={(e) => transpose(Math.round(+e.target.value))}
            />
          </label>
        )}
        <label>
          <input type="checkbox" checked={modifiers} onChange={() => highlight(!modifiers)} />
          {t`Highlight Shift chords`}
        </label>
        <label>
          {t`Background`}
          <input type="range" value={opacity} onChange={(e) => fade(+e.target.value)} />
        </label>
      </div>
      <small>
        {at}/{cues.length} · {t`Wrong keys`} {errors} · {t`Position`} {shift} · {pressed.length}/
        {current?.keys.length ?? 0}
        {invalid > 0 && t` · ${invalid} unrecognised characters`}
      </small>
      <div style={{ fontSize: size, display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        {cues.slice(at, at + 16).map((c, i) => {
          const text = label(c.keys, auto ? shifts[at + i] : shift)
          const gap = (cues[at + i + 1]?.time ?? Infinity) - c.time
          return (
            <span
              key={at + i}
              style={{
                borderBottom: i ? '' : '3px solid var(--text-amber)',
                color: gap < 0.25 ? 'var(--accent-amber-hover)' : gap < 0.5 ? '#9fe5ff' : '#e2efdc',
                background: modifiers && text.includes('↑') ? '#643b79' : '',
              }}
            >
              {text}
            </span>
          )
        })}
      </div>
      <small>{t`Play the displayed keys. Smart transpose moves the typing position. In step mode press Space for each chord.`}</small>
    </div>
  )
}

import { syncAfterWrite } from '../../sync/changes'
import { useEffect, useState, useRef } from 'react'
import { onPlayedKey } from '../../piano/noteLifecycle'
import { playPracticeAccompaniment } from '../../hooks/useAudioEngine'
import { getNoteName } from '../../utils/noteNames'
import { t } from '../../utils/i18n'
import { base64ToBytes } from '../../utils/base64'
import { useStore } from '../../store'
import { applyPlan } from '../../practice/handPlan'
import { parseMidiBuffer } from '../../utils/midiParser'
import { songKey } from '../../utils/songIdentity'
import { passage, type Cue } from '../../practice/analyseLesson'
import { blockId } from '../../store/curriculum'
import type { Hand, Item } from '../../practice/curriculum'

export function PassageDrill({
  item,
  bar,
  back,
  repair,
}: {
  item: Item
  bar: number
  back: () => void
  repair: (hand: Hand) => void
}) {
  const [hand, choose] = useState<Hand>(
    item.progress.weak?.hand ?? (item.analysis?.hands === 2 ? 'R' : item.analysis?.hands === 1 ? 'L' : 'B'),
  )
  const [cues, setCues] = useState<Cue[]>([])
  const [error, failed] = useState('')
  const [speed, tempo] = useState(70)
  const [mode, setMode] = useState('notes')
  const [index, seek] = useState(0)
  const [errors, wrong] = useState(0)
  const [playing, listen] = useState(false)
  const [run, restart] = useState(0)
  const [ready, setReady] = useState(false)
  const [pressed, mark] = useState<number[]>([])
  const saved = useRef(false)
  const handPlan = useStore(s => item.analysis ? s.handPlans[item.analysis.revision] : undefined)
  useEffect(() => {
    let live = true
    setReady(false)
    failed('')
    setCues([])
    void window.electronAPI
      .loadMidiFromPath(item.path)
      .then((file) => {
        if (!live) return
        if (!file) throw Error()
        const raw = base64ToBytes(file.base64).buffer
        if (songKey(raw) !== item.analysis?.revision) throw Error()
        const song = applyPlan(parseMidiBuffer(raw, file.fileName, file.filePath), handPlan)
        const bars = (song as typeof song & { _barStarts?: number[] })._barStarts ?? [0]
        const notes = song.tracks.filter((t) => !t.isDrum).flatMap((t) => t.notes)
        const next = passage(notes, bars[bar - 1] ?? Infinity, bars[bar] ?? song.duration, hand)
        if (!next.length) {
          failed(t`No notes for this hand in the selected bar.`)
          return
        }
        setCues(next)
        setReady(true)
      })
      .catch(() => {
        if (live) failed(t`File changed or missing. Refresh the library.`)
      })
    return () => {
      live = false
    }
  }, [item.path, item.analysis?.revision, bar, hand, handPlan])
  useEffect(() => {
    seek(0)
    wrong(0)
    mark([])
    saved.current = false
    if (!ready || !cues.length) return
    const start = performance.now()
    if (playing) {
      const stops = new Set<() => void>()
      const timers = cues.map((c, i) =>
        window.setTimeout(
          () => {
            for (const stop of stops) stop()
            stops.clear()
            seek(i)
            for (const n of c.keys) stops.add(playPracticeAccompaniment(n, 80))
          },
          ((c.time - cues[0].time) * 100000) / speed,
        ),
      )
      timers.push(
        window.setTimeout(() => listen(false), ((cues.at(-1)!.time - cues[0].time) * 100000) / speed + 500),
      )
      return () => {
        timers.forEach(clearTimeout)
        for (const stop of stops) stop()
      }
    }
    let pos = 0,
      miss = 0,
      origin = 0
    const held = new Set<number>()
    return onPlayedKey((k) => {
      if (!k.on || pos >= cues.length || document.hidden) return
      const c = cues[pos]
      if (mode !== 'rhythm' && (!c.keys.includes(k.note) || held.has(k.note))) {
        wrong(++miss)
        return
      }
      if (!pos) origin = k.at
      if (mode === 'rhythm' && Math.abs(k.at - origin - ((c.time - cues[0].time) * 100000) / speed) > 180)
        wrong(++miss)
      held.add(k.note)
      mark([...held])
      if (mode !== 'rhythm' && held.size < c.keys.length) return
      held.clear()
      mark([])
      seek(++pos)
      if (pos === cues.length && !saved.current) {
        saved.current = true
        const at = Date.now()
        const attempt = {
          id: crypto.randomUUID(),
          at,
          exercise:
            mode === 'rhythm' ? 'rhythm' : cues.some((c) => c.keys.length > 1) ? 'progression' : 'interval',
          seed: 0,
          low: item.analysis!.low,
          high: item.analysis!.high,
          length: pos,
          bpm: Math.round((item.analysis!.tempo * speed) / 100),
          seconds: Math.round((performance.now() - start) / 1000),
          clean: !miss,
          hand,
          source: { path: item.path, bar, revision: item.analysis!.revision, speed, errors: miss, mode },
          blockId: blockId(),
        }
        void syncAfterWrite(window.electronAPI.saveTrainingAttempt(attempt)).catch(() => failed(t`Could not save the exercise.`))
      }
    })
  }, [ready, cues, mode, speed, playing, run])
  return (
    <div className="course course-card">
      <strong>
        {item.title} · {t`Bar ${bar}`}
      </strong>
      <div className="training-row">
        <button onClick={back}>{t`Back`}</button>
        <select
          disabled={playing}
          aria-label={t`Hand`}
          value={hand}
          onChange={(e) => choose(e.target.value as Hand)}
        >
          <option value="B">{t`Both hands`}</option>
          <option value="L">{t`Left hand`}</option>
          <option value="R">{t`Right hand`}</option>
        </select>
        <select disabled={playing} value={mode} onChange={(e) => setMode(e.target.value)}>
          <option value="notes">{t`Intervals and chords`}</option>
          <option value="rhythm">{t`Tap rhythm on one key`}</option>
        </select>
        <label>
          {speed}%{' '}
          <input
            disabled={playing}
            type="range"
            min="30"
            max="100"
            step="5"
            value={speed}
            onChange={(e) => tempo(+e.target.value)}
          />
        </label>
      </div>
      {error && <span role="alert">{error}</span>}
      {ready && (
        <>
          <div className="training-row">
            {cues.slice(index, index + 6).map((c, j) => (
              <span style={{ color: j ? 'inherit' : 'var(--text-amber)', fontSize: j ? 16 : 22 }} key={j}>
                {mode === 'rhythm'
                  ? (((c.time - cues[0].time) * 100) / speed).toFixed(2) + 's'
                  : c.keys
                      .map(
                        (k) =>
                          (!j && pressed.includes(k) ? '✓' : '') +
                          getNoteName(k, 'english') +
                          (Math.floor(k / 12) - 1),
                      )
                      .join(' + ')}
              </span>
            ))}
          </div>
          <div>
            {index}/{cues.length} · {t`Errors ${errors}`}
          </div>
          <div className="training-row">
            <button onClick={() => listen(!playing)}>{playing ? t`Stop` : t`Listen`}</button>
            <button disabled={playing} onClick={() => restart(run + 1)}>{t`Retry`}</button>
            <button disabled={playing} onClick={() => repair(hand)}>{t`Return to the song`}</button>
          </div>
        </>
      )}
    </div>
  )
}

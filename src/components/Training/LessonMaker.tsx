import { KEYBOARD_SIZES, PIANO_RANGES } from '../../utils/keyLayout'
import { registerCopy } from '../../store/curriculum'
import { useState } from 'react'
import { t } from '../../utils/i18n'
import { useStore } from '../../store'
import { openSongByPath } from '../../utils/queueControl'
import { loadHistory, allTakes } from '../../practice/history'
import { levels, makeLesson } from '../../practice/lessonMaker'
import { applyFingerModel, learned } from '../../practice/fingerHints'
import { learnTransitions, type FingerModel } from '../../practice/fingerLearning'
import { enterPractice } from '../../practice/practiceMode'
import { targetRange } from '../../utils/keyView'

export function LessonMaker() {
  const song = useStore((s) => s.midi)
  const [fit, setFit] = useState(0)
  const [base, setBase] = useState(48)
  const [level, setLevel] = useState(1)
  const [lead, setLead] = useState(-1)
  const [adaptive, setAdaptive] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, report] = useState('')
  if (!song) return null
  const source = song
  async function generate(open: boolean) {
    setBusy(true)
    try {
      const s = useStore.getState()
      const takes =
        adaptive && source._filePath
          ? allTakes(await loadHistory(source._filePath))
              .filter((k) => k.input !== 'mic' && k.coverage?.complete && k.passage?.kind === 'song')
              .sort((a, b) => b.at - a.at)
              .slice(0, 4)
          : []
      const totals = new Map<number, number>()
      for (const k of takes)
        for (const [bar, , m, x] of k.bars) if (m + x) totals.set(bar, (totals.get(bar) ?? 0) + 1)
      const weak = [...totals].filter(([, v]) => v >= 2).map(([bar]) => bar)
      const range = fit < 0 ? targetRange(s) : fit ? { min: base, max: base + fit - 1 } : null
      const files: string[] = []
      const stamp = Date.now()
      for (const index of level === 4 ? [0, 1, 2, 3] : [level]) {
        const lesson = makeLesson(source, index, range, lead, s.handSize, weak, s.barStarts, learned)
        const path = await window.electronAPI.saveExport(
          '',
          s.libraryFolder,
          'Lesson-' + stamp + ' - ' + levels[index] + '.mid',
          lesson.bytes,
        )
        if (source._filePath)
          await registerCopy(source._filePath, path, index).catch(() =>
            files.push(t`Saved, but automatic linking failed.`),
          )
        files.push(t`${path} · ${lesson.count} notes · ${lesson.shifted} octave changes`)
        report(files.join('\n'))
        if (open && source === useStore.getState().midi && (await openSongByPath(path, false)) === 'opened')
          enterPractice()
      }
    } catch {
      report(t`Could not create the lesson. Check the selected tracks and range.`)
    } finally {
      setBusy(false)
    }
  }
  async function train(reset: boolean) {
    try {
      const model: FingerModel = reset ? {} : structuredClone(learned ?? {})
      let n = 0
      if (!reset)
        for (const track of source.tracks)
          for (const hand of ['L', 'R'] as const)
            n += learnTransitions(
              track.notes.filter((v) => v.hand === hand),
              hand,
              model,
            )
      if (!reset && !n) {
        report(t`Add finger numbers to consecutive notes first.`)
        return
      }
      await window.electronAPI.setPrefs({ 'fingers.learned': reset ? null : model })
      applyFingerModel(reset ? undefined : model)
      report(t`Learned finger transitions: ${n}`)
    } catch {
      report(t`Could not save finger preferences.`)
    }
  }
  return (
    <fieldset disabled={busy} className="ws-tool-panel">
      <legend>{t`Create piano lessons`}</legend>
      <div className="training-row">
        <select aria-label={t`Difficulty`} value={level} onChange={(e) => setLevel(+e.target.value)}>
          {[...levels, t`All four copies`].map((v, i) => (
            <option key={v} value={i}>
              {v}
            </option>
          ))}
        </select>
        <select aria-label={t`Melody`} value={lead} onChange={(e) => setLead(+e.target.value)}>
          <option value="-1">{t`Detect melody`}</option>
          {song.tracks
            .filter((tr) => !tr.isDrum)
            .map((tr) => (
              <option key={tr.index} value={tr.index}>
                {tr.index + 1} · {tr.name}
              </option>
            ))}
        </select>
        <select
          aria-label={t`Keyboard fit`}
          value={fit}
          onChange={(e) => {
            setFit(+e.target.value)
            setBase(PIANO_RANGES[+e.target.value]?.min ?? 48)
          }}
        >
          <option value="0">{t`Original octaves`}</option>
          <option value="-1">{t`Current keyboard`}</option>
          {KEYBOARD_SIZES.map((n) => (
            <option key={n} value={n}>{t`${n} keys`}</option>
          ))}
        </select>
        {fit > 0 && (
          <label>
            {t`Lowest MIDI key`}{' '}
            <input
              type="number"
              min={0}
              max={128 - fit}
              value={base}
              onChange={(e) => setBase(Math.max(0, Math.min(128 - fit, Math.round(+e.target.value))))}
            />
          </label>
        )}
        <label>
          <input type="checkbox" checked={adaptive} onChange={() => setAdaptive(!adaptive)} />
          {t`Thin recurring difficult bars using practice history`}
        </label>
      </div>
      <div className="training-row">
        <button
          data-primary={level === 4 || undefined}
          onClick={() => generate(false)}
        >{t`Save copies`}</button>
        {level !== 4 && <button data-primary onClick={() => generate(true)}>{t`Save and practise`}</button>}
      </div>
      <small>{t`Creates a new piano arrangement. Check the melody, hand assignments and suggested fingers before practising.`}</small>
      <details>
        <summary>{t`Finger preferences`}</summary>
        <div className="training-row">
          <button onClick={() => train(false)}>{t`Learn finger preferences from this song`}</button>
          <button onClick={() => train(true)}>{t`Reset finger learning`}</button>
        </div>
      </details>
      <div role="status" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
        {message}
      </div>
    </fieldset>
  )
}

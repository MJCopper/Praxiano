import { ScoreScan } from './ScoreScan'
import { ReferenceMidi, pianoNotes } from './ReferenceMidi'
import { withHandSuffix } from '../../utils/handMetadata'
import { fingerMeta } from '../../utils/fingering'
import { VideoKeys } from './VideoKeys'
import { RecognitionImport } from './RecognitionImport'
import { useEffect, useRef, useState } from 'react'
import { Midi } from '@tonejs/midi'
import { useStore } from '../../store'
import { getNoteName } from '../../utils/noteNames'
import { t } from '../../utils/i18n'

interface Pitch {
  midi: number
  time: number
  duration: number
  confidence?: number
  hand?: 'L' | 'R'
  finger?: number
  velocity?: number
}

export function Transcribe() {
  const [file, setFile] = useState<File>()
  const [chords, setChords] = useState(false)
  const [start, setStart] = useState(0)
  const [length, setLength] = useState(30)
  const [progress, setProgress] = useState<number>()
  const [notes, setNotes] = useState<Pitch[]>([])
  const [status, setStatus] = useState('')
  const [page, setPage] = useState(0)
  const [undo, setUndo] = useState<Pitch[][]>([])
  function replace(next: Pitch[]) {
    cancel()
    setPage(0)
    setUndo([])
    setStatus('')
    setNotes(next)
  }
  function edit(next: Pitch[]) {
    setUndo((previous) => [...previous.slice(-19), notes])
    setNotes(next)
    setPage(Math.min(page, Math.max(0, Math.ceil(next.length / 10) - 1)))
    setStatus('')
  }
  function change(n: Pitch, patch: Partial<Pitch>) {
    edit(notes.map((item) => (item === n ? { ...item, ...patch } : item)))
  }
  const work = useRef<Worker | null>(null)
  function cancel() {
    work.current?.terminate()
    work.current = null
    setProgress(undefined)
  }
  useEffect(
    () => () => {
      work.current?.terminate()
      work.current = null
    },
    [],
  )
  async function analyse() {
    if (!file || work.current) return
    const worker = new Worker(new URL('../../audio/pitch.worker.ts', import.meta.url), { type: 'module' })
    work.current = worker
    setProgress(0)
    setPage(0)
    setUndo([])
    setNotes([])
    setStatus('')
    worker.onmessage = ({ data }) => {
      if (worker !== work.current) return
      if (data.notes) {
        setNotes(data.notes)
        if (!data.notes.length) setStatus(t`No steady pitches detected.`)
        cancel()
      } else setProgress(data.progress)
    }
    worker.onerror = () => {
      cancel()
      setStatus(t`Pitch analysis failed.`)
    }
    try {
      const ctx = new OfflineAudioContext(1, Math.floor(length * 8000), 8000)
      const buffer = await ctx.decodeAudioData(await file.arrayBuffer())
      if (worker !== work.current) return
      if (start >= buffer.duration) throw Error()
      const source = ctx.createBufferSource()
      source.buffer = buffer
      source.connect(ctx.destination)
      source.start(0, start, length)
      const samples = (await ctx.startRendering()).getChannelData(0)
      if (worker === work.current) worker.postMessage(chords ? { samples } : samples, [samples.buffer])
    } catch {
      if (worker === work.current) {
        cancel()
        setStatus(t`Check the audio format and start time.`)
      }
    }
  }
  async function save() {
    try {
      const midi = new Midi()
      for (const hand of ['R', 'L', undefined] as const) {
        const part = notes.filter((n) => n.hand === hand).sort((a, b) => a.time - b.time)
        if (!part.length) continue
        const index = midi.tracks.length
        const track = midi.addTrack()
        track.channel = index
        track.name = hand ? withHandSuffix('Piano', hand) : 'Piano'
        for (const n of part)
          track.addNote({ midi: n.midi, time: n.time, duration: n.duration, velocity: n.velocity ?? 0.75 })
        const meta = fingerMeta(index, part)
        if (meta) midi.header.meta.push(meta)
      }
      const path = await window.electronAPI.saveExport(
        '',
        useStore.getState().libraryFolder,
        'Transcription-' + Date.now() + '.mid',
        midi.toArray(),
      )
      setStatus(path)
    } catch {
      setStatus(t`Could not save MIDI.`)
    }
  }
  return (
    <>
      <RecognitionImport onReview={(midi) => replace(pianoNotes(midi))} />
      <ScoreScan review={replace} />
      <VideoKeys onResult={replace} />
      <details className="ws-tool-panel" open>
        <summary>{t`Audio to MIDI · experimental`}</summary>
        <small>{t`Use a clear recording of one note at a time. Chords and repeated pitches may be missed. Review before saving.`}</small>
        <div className="training-row">
          <label>
            <input
              type="checkbox"
              checked={chords}
              disabled={progress !== undefined}
              onChange={(e) => setChords(e.target.checked)}
            />
            {t`Detect chords (experimental, best for sustained piano)`}
          </label>
          <input
            disabled={progress !== undefined}
            type="file"
            aria-label={t`Audio file`}
            accept="audio/*"
            onChange={(e) => {
              setFile(e.target.files?.[0])
              replace([])
            }}
          />
          <label>
            {t`Start (s)`}{' '}
            <input
              type="number"
              min={0}
              value={start}
              style={{ width: 70 }}
              onChange={(e) => setStart(Math.max(0, +e.target.value))}
            />
          </label>
          <select aria-label={t`Duration`} value={length} onChange={(e) => setLength(+e.target.value)}>
            {[10, 30, 60, 120, 300].map((n) => (
              <option key={n} value={n}>
                {n} s
              </option>
            ))}
          </select>
          {progress === undefined ? (
            <button data-primary disabled={!file} onClick={analyse}>{t`Analyse locally`}</button>
          ) : (
            <button onClick={cancel}>
              {t`Cancel`} · {Math.round(progress * 100)}%
            </button>
          )}
        </div>
      </details>
      {!!undo.length && (
        <button
          onClick={() => {
            const previous = undo[undo.length - 1]
            setNotes(previous)
            setUndo(undo.slice(0, -1))
            setStatus('')
            setPage(Math.min(page, Math.max(0, Math.ceil(previous.length / 10) - 1)))
          }}
        >{t`Undo edit`}</button>
      )}
      {notes.length > 0 && (
        <>
          <ReferenceMidi notes={notes} />
          <small>{t`Review creates a new piano arrangement in seconds. Tempo maps, pedal and backing tracks are omitted. Use Save and open above to keep the complete import.`}</small>
          <div className="training-row">
            <button disabled={!page} onClick={() => setPage(page - 1)}>{t`Previous`}</button>
            <button
              disabled={(page + 1) * 10 >= notes.length}
              onClick={() => setPage(page + 1)}
            >{t`Next`}</button>
            <button
              onClick={() => {
                edit(notes.map((n) => ({ ...n, hand: n.midi < 60 ? 'L' : 'R' })))
              }}
            >{t`Split hands at middle C`}</button>
            <button
              onClick={() => {
                edit([...notes].sort((a, b) => (a.confidence ?? 1) - (b.confidence ?? 1)))
                setPage(0)
              }}
            >{t`Lowest confidence first`}</button>
            <button
              onClick={() => {
                edit([...notes].sort((a, b) => a.time - b.time))
                setPage(0)
              }}
            >{t`Time order`}</button>
            <button data-primary onClick={save}>{t`Export ${notes.length} notes`}</button>
          </div>
          {notes.slice(page * 10, page * 10 + 10).map((n, i) => (
            <div className="training-row" key={page * 10 + i}>
              <span>
                {n.time.toFixed(2)} s · {getNoteName(n.midi, 'english')}
                {Math.floor(n.midi / 12) - 1} ·{' '}
                {n.confidence === undefined ? t`Confidence unknown` : Math.round(n.confidence * 100) + '%'}
              </span>
              <label>
                {t`Start`}{' '}
                <input
                  type="number"
                  min={0}
                  step={0.01}
                  style={{ width: 78 }}
                  value={+n.time.toFixed(3)}
                  onChange={(e) => change(n, { time: Math.max(0, +e.target.value) })}
                />
              </label>
              <label>
                {t`Length`}{' '}
                <input
                  type="number"
                  min={0.01}
                  step={0.01}
                  style={{ width: 68 }}
                  value={+n.duration.toFixed(3)}
                  onChange={(e) => change(n, { duration: Math.max(0.01, +e.target.value) })}
                />
              </label>
              <select
                aria-label={t`Hand`}
                value={n.hand ?? ''}
                onChange={(e) => change(n, { hand: (e.target.value || undefined) as Pitch['hand'] })}
              >
                <option value="">{t`Auto`}</option>
                <option value="L">{t`Left`}</option>
                <option value="R">{t`Right`}</option>
              </select>
              <select
                aria-label={t`Finger`}
                value={n.finger ?? 0}
                onChange={(e) => change(n, { finger: +e.target.value || undefined })}
              >
                <option value={0}>{t`Finger`}</option>
                {[1, 2, 3, 4, 5].map((f) => (
                  <option key={f}>{f}</option>
                ))}
              </select>
              {[-1, 1].map((delta) => (
                <button
                  key={delta}
                  disabled={n.midi + delta < 0 || n.midi + delta > 127}
                  onClick={() => change(n, { midi: n.midi + delta })}
                >
                  {delta > 0 ? '+1' : '−1'}
                </button>
              ))}
              <button onClick={() => edit(notes.filter((item) => item !== n))}>{t`Remove`}</button>
            </div>
          ))}
        </>
      )}
      <span role="status" style={{ overflowWrap: 'anywhere' }}>
        {status}
      </span>
    </>
  )
}

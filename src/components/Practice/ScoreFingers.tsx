import { useMemo, useState } from 'react'
import { Midi } from '@tonejs/midi'
import { parseMidi, writeMidi } from 'midi-file'
import { useStore } from '../../store'
import { fingerMeta } from '../../utils/fingering'
import { getNoteName } from '../../utils/noteNames'
import { t } from '../../utils/i18n'
import type { ParsedMidi } from '../../types'

type Change = { track: number; index: number; finger: number }

function copyWithFingers(source: ParsedMidi, changes: Change[]) {
  const song = source._unmoved ?? source
  const raw = song._origRaw ?? song._raw
  if (!raw) throw Error()
  const file = parseMidi(new Uint8Array(raw))
  const tracks = new Midi(raw).tracks.filter((track) => track.notes.length)
  for (const index of new Set(changes.map((change) => change.track))) {
    const track = tracks[index]
    const original = song.tracks.find((tr) => tr.index === index)
    if (
      !track ||
      !original ||
      original.notes.length !== track.notes.length ||
      track.notes.some(
        (n, i) =>
          n.midi !== original.notes[i].midi ||
          Math.abs(n.time - (song._leadSec ?? 0) - original.notes[i].time) > 0.002,
      )
    )
      throw Error()
    const notes = original.notes.map((n) => ({ finger: n.finger }))
    for (const change of changes)
      if (change.track === index) notes[change.index].finger = change.finger || undefined
    const tag = fingerMeta(index, notes)
    // Leave delta times intact even if old tags were placed after the lead-in.
    for (const events of file.tracks)
      for (const event of events) {
        if (event.type === 'text' && event.text.startsWith('PRAXIANO_FINGERS:' + index + ':')) event.text = ''
      }
    if (tag) file.tracks[0].unshift({ type: 'text', meta: true, text: tag.text, deltaTime: 0 })
  }
  return new Uint8Array(writeMidi(file))
}

export function ScoreFingers({ time, hidden, close }: { time: number; hidden: boolean; close: () => void }) {
  const midi = useStore((s) => s.midi)
  const tracks = useStore((s) => s.tracks)
  const shift = useStore((s) => s.detectedKey?.transpose ?? 0)
  const [edits, setEdits] = useState<Change[]>([])
  const [saved, setSaved] = useState<Map<string, number>>(new Map())
  const assignments = useMemo(() => {
    const result = new Map<string, number>()
    const source = midi?._unmoved ?? midi
    const notes = new Map(source?.tracks.map((tr) => [tr.index, tr.notes]))
    for (const { track, index, finger } of edits) {
      const id = track + '/' + index
      if (finger === (notes.get(track)?.[index]?.finger ?? 0)) result.delete(id)
      else result.set(id, finger)
    }
    return result
  }, [edits, midi])
  const [confirming, confirm] = useState(false)
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState(false)
  const chord = useMemo(() => {
    const source = midi?._unmoved ?? midi
    if (!source) return []
    const candidates = source.tracks.flatMap((tr) => {
      if (!tracks.some((ts) => ts.index === tr.index && ts.practicePart && ts.practiceHand)) return []
      let lo = 0,
        hi = tr.notes.length
      while (lo < hi) {
        const mid = (lo + hi) >>> 1
        if (tr.notes[mid].time < time - 0.12) lo = mid + 1
        else hi = mid
      }
      const result = []
      for (let i = lo; i < tr.notes.length && tr.notes[i].time <= time + 0.12; i++) {
        const note = tr.notes[i]
        result.push({ track: tr.index, index: i, note })
      }
      return result
    })
    if (!candidates.length) return []
    const nearest = candidates.reduce((a, b) =>
      Math.abs(a.note.time - time) <= Math.abs(b.note.time - time) ? a : b,
    )
    return candidates.filter((c) => Math.abs(c.note.time - nearest.note.time) < 0.035)
  }, [midi, tracks, time])
  if (!midi) return null
  const dirty =
    assignments.size > 0 &&
    (assignments.size !== saved.size || [...assignments].some(([id, finger]) => saved.get(id) !== finger))
  return (
    <div className="score-tools finger-editor" hidden={hidden} role="region" aria-label={t`Finger editor`}>
      <div className="finger-actions">
        {confirming ? (
          <>
            <span>{t`Discard unsaved fingerings?`}</span>
            <button onClick={() => confirm(false)}>{t`Keep editing`}</button>
            <button onClick={close}>{t`Discard`}</button>
          </>
        ) : (
          <>
            <button
              disabled={!edits.length || saving}
              onClick={() => {
                setEdits(edits.slice(0, -1))
                setMessage('')
              }}
            >{t`Undo`}</button>
            <button
              data-primary
              disabled={!dirty || saving}
              onClick={async () => {
                setSaving(true)
                try {
                  const bytes = copyWithFingers(midi, edits)
                  const path = await window.electronAPI.saveExport(
                    '',
                    useStore.getState().libraryFolder,
                    'Fingering-' + Date.now() + '.mid',
                    bytes,
                  )
                  if (path) {
                    setSaved(assignments)
                    setMessage(t`Saved a MIDI copy to ${path}`)
                  }
                } catch {
                  setMessage(
                    t`Could not safely save this copy. Check the original track and export location.`,
                  )
                } finally {
                  setSaving(false)
                }
              }}
            >
              {saving ? t`Saving…` : t`Save fingerings`}
            </button>
            <button
              aria-label={t`Close finger editor`}
              disabled={saving}
              onClick={() => (dirty ? confirm(true) : close())}
            >{t`Close`}</button>
          </>
        )}
      </div>
      {!confirming && (
        <>
          <small role="status">
            {message ||
              (chord.length
                ? t`Save your fingerings as a new MIDI file.`
                : t`Tap a note or chord to edit its fingering.`)}
          </small>
          <div className="finger-fields">
            {chord.map(({ track, index, note }) => {
              const edit = assignments.get(track + '/' + index)
              const pitch = note.midi + shift
              const hint = (note as { fingerHint?: number }).fingerHint
              const hand = tracks.find((tr) => tr.index === track)?.practiceHand
              return (
                <label key={track + '/' + index}>
                  {hand === 'L' ? t`Left` : t`Right`} · {getNoteName(pitch, 'english')}
                  {Math.floor(pitch / 12) - 1}
                  <select
                    disabled={saving}
                    value={edit ?? note.finger ?? 0}
                    onChange={(e) => {
                      setEdits([...edits, { track, index, finger: +e.target.value }])
                      setMessage('')
                    }}
                  >
                    <option value={0}>{hint ? t`Suggested ${hint}` : t`Auto`}</option>
                    {[1, 2, 3, 4, 5].map((n) => (
                      <option key={n}>{n}</option>
                    ))}
                  </select>
                </label>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}

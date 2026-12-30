import { Typing } from './Typing'
import { RecognitionImport } from './RecognitionImport'
import { useEffect, useMemo, useState } from 'react'
import { useComputerPiano, computerPianoBase } from '../../store/computerPiano'
import { useStore } from '../../store'
import { t } from '../../utils/i18n'

export function LetterSheet() {
  const midi = useStore((s) => s.midi)
  const song = useStore((s) => s.songKey)
  const { layout, octave, shiftLayer } = useComputerPiano()
  const [scanning, busy] = useState(false)
  const [reading, setReading] = useState(false)
  const [offset, setOffset] = useState(0)
  const [size, setSize] = useState(18)
  const [sheet, setSheet] = useState('')
  const [message, setMessage] = useState('')
  const [track, setTrack] = useState(midi?.tracks[0]?.index ?? 0)
  const storage = 'letters.' + song + '.' + layout + '.' + octave + '.' + Number(shiftLayer)
  const lines = useMemo(() => sheet.split(/\r?\n/), [sheet])
  const page = Math.min(offset, Math.max(0, Math.floor((lines.length - 1) / 80) * 80))
  const [edited, setEdited] = useState(false)
  useEffect(() => {
    if (!song || edited) return
    let live = true
    void window.electronAPI
      .getPrefs([storage])
      .then((values) => {
        if (live) setSheet(values[storage] ?? '')
      })
      .catch(() => setMessage(t`Sheet unavailable`))
    return () => {
      live = false
    }
  }, [storage, song, edited])
  const [transpose, setTranspose] = useState(0)
  const suggestion = useMemo(() => {
    const notes = midi?.tracks.find((tr) => tr.index === track)?.notes ?? []
    const pitches = new Map<number, number>()
    for (const n of notes) pitches.set(n.midi, 1 + (pitches.get(n.midi) ?? 0))
    let best = 0,
      cost = Infinity
    for (let delta = -24; delta <= 24; delta++) {
      let score = Math.abs(delta)
      for (const [pitch, count] of pitches) {
        const index = pitch + delta - computerPianoBase(octave)
        if (!layout[index])
          score += count * (shiftLayer && index >= layout.length && layout[index - 12] ? 2 : notes.length * 2 + 30)
      }
      if (score < cost) {
        best = delta
        cost = score
      }
    }
    return best
  }, [midi, track, layout, octave, shiftLayer])
  function generate() {
    const groups = new Map<number, string[]>()
    let outside = 0
    for (const note of midi?.tracks.find((tr) => tr.index === track)?.notes ?? []) {
      const index = note.midi + transpose - computerPianoBase(octave)
      const label =
        layout[index] ??
        (shiftLayer && index >= layout.length && layout[index - 12] ? '↑' + layout[index - 12] : null)
      if (!label) outside++
      const ms = Math.round(note.time * 1000)
      const chord = groups.get(ms) ?? []
      chord.push(label ?? '?' + (note.midi + transpose))
      groups.set(ms, chord)
    }
    setEdited(true)
    setSheet(
      [...groups]
        .sort(([a], [b]) => a - b)
        .map(([at, keys]) => (at / 1000).toFixed(3) + '  ' + keys.join('+'))
        .join('\n'),
    )
    setMessage(t`${outside} notes outside the current layout`)
  }
  return (
    <>
      <label>
        {t`Scan printed letters · spaced uppercase characters only`}
        <input
          type="file"
          disabled={scanning}
          accept="image/*"
          onChange={async (e) => {
            const file = e.target.files?.[0]
            if (!file) return
            e.target.value = ''
            busy(true)
            try {
              const { scanLetters } = await import('../../practice/letterScan')
              const text = await scanLetters(file, layout)
              if (!text) throw Error()
              setSheet(text)
              setEdited(true)
              setReading(false)
              setOffset(0)
              setMessage(t`Check letters and chord brackets. Replace unrecognised characters before playing.`)
            } catch {
              setMessage(t`Could not read letters. Try a crop with a plain background.`)
            } finally {
              busy(false)
            }
          }}
        />
      </label>
      <RecognitionImport
        onText={(text) => {
          setEdited(true)
          setSheet(text)
          setMessage(t`Review recognised letters before saving.`)
        }}
      />
      <div className="training-row">
        {midi && (
          <>
            <select value={track} aria-label={t`Track`} onChange={(e) => setTrack(Number(e.target.value))}>
              {midi.tracks.map((tr) => (
                <option key={tr.index} value={tr.index}>
                  {tr.index + 1} · {tr.name}
                </option>
              ))}
            </select>
            <label>
              {t`Sheet shift (semitones)`}{' '}
              <input
                type="number"
                min={-24}
                max={24}
                style={{ width: 60 }}
                value={transpose}
                onChange={(e) => setTranspose(Math.max(-24, Math.min(24, Math.round(+e.target.value))))}
              />
            </label>
            <button onClick={() => setTranspose(suggestion)}>{t`Suggested shift ${suggestion}`}</button>
            <button onClick={() => setTranspose(0)}>{t`Original pitch`}</button>
            <button onClick={generate}>{t`Generate from track`}</button>
          </>
        )}
        <label>
          {t`Import text`}{' '}
          <input
            type="file"
            accept=".txt,text/plain"
            onChange={async (e) => {
              const file = e.target.files?.[0]
              if (!file) return
              if (file.size > 2000000) {
                setMessage(t`Choose a file under 2 MB.`)
                return
              }
              try {
                setSheet(await file.text())
                setEdited(true)
                setMessage('')
              } catch {
                setMessage(t`Could not read text.`)
              }
            }}
          />
        </label>
        <label>
          {t`Font size`}{' '}
          <input type="range" min={12} max={36} value={size} onChange={(e) => setSize(Number(e.target.value))} />
        </label>
      </div>
      <Typing sheet={sheet} size={size} />
      <small>{t`Seconds · + means together · ↑ means Shift · ? means outside the layout`}</small>
      <button
        onClick={() => {
          setReading(!reading)
          setOffset(0)
        }}
      >
        {reading ? t`Edit sheet` : t`Reading view`}
      </button>
      {reading ? (
        <div
          style={{
            width: '94%',
            textAlign: 'left',
            fontFamily: 'monospace',
            fontSize: size,
            overflowWrap: 'anywhere',
            whiteSpace: 'pre-wrap',
          }}
        >
          <small>{t`Fast changes under 250 ms are marked ⚡. Shift chords are marked ↑. Mixed Shift chords may need a new layout.`}</small>
          {lines.slice(page, page + 80).map((line, i) => {
            const stamp = /^(\d+\.\d+)\s+/.exec(line)
            const next = /^(\d+\.\d+)\s+/.exec(lines[page + i + 1] ?? '')
            const gap = stamp && next ? Number(next[1]) - Number(stamp[1]) : Infinity
            const fast = gap > 0 && gap < 0.25
            const keys = line
              .slice(stamp?.[0].length ?? 0)
              .trim()
              .split('+')
            const shifted = keys.filter((k) => k.startsWith('↑')).length
            const mixed = shifted > 0 && shifted < keys.length
            return (
              <div
                key={i}
                style={{
                  minHeight: '1.3em',
                  color: fast ? 'var(--text-amber)' : undefined,
                  background: shifted ? 'var(--accent-amber-subtle)' : undefined,
                }}
              >
                {fast ? '⚡ ' : ''}
                {line}
                {mixed && <small> · {t`Mixed Shift`}</small>}
              </div>
            )
          })}
          <button disabled={!page} onClick={() => setOffset(page - 80)}>{t`Previous`}</button>
          <button disabled={page + 80 >= lines.length} onClick={() => setOffset(page + 80)}>{t`Next`}</button>
        </div>
      ) : (
        <textarea
          style={{ width: '94%', minHeight: 100, flex: 1, fontSize: size, fontFamily: 'monospace' }}
          aria-label={t`Letter sheet`}
          value={sheet}
          onChange={(e) => {
            setSheet(e.target.value)
            setEdited(true)
            setMessage('')
          }}
        />
      )}
      {song && (
        <button
          onClick={async () => {
            try {
              await window.electronAPI.setPrefs({ [storage]: sheet })
              setMessage(t`Saved with this song and layout`)
            } catch {
              setMessage(t`Could not save sheet`)
            }
          }}
        >{t`Save sheet`}</button>
      )}
      <span role="status">{message}</span>
    </>
  )
}

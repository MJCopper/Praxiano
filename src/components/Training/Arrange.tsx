import { Stepper } from '../Workspace/Controls'
import { LessonMaker } from './LessonMaker'
import { fingerMeta } from '../../utils/fingering'
import { encodeHandMapMeta } from '../../utils/handMetadata'
import type { ParsedMidi, ParsedNote, Hand } from '../../types'
import { useMemo, useState } from 'react'
import { parseMidi, writeMidi, type MidiEvent } from 'midi-file'
import { Midi } from '@tonejs/midi'
import { useStore } from '../../store'
import { t } from '../../utils/i18n'

type Attack = Extract<MidiEvent, { type: 'noteOn' }>

// Keep timing of untouched events, including tempo changes and controller data.
// Pair each attack with its release before dropping any chord voices.
function thin(song: ParsedMidi, raw: ArrayBuffer, from: number, to: number, limit: number) {
  const file = parseMidi(new Uint8Array(raw))
  const header = new Midi(raw).header
  let removed = 0
  let tagged = false
  const examples: string[] = []
  for (const track of file.tracks) {
    const attacks = new Map<string, Attack[]>()
    const release = new Map<Attack, MidiEvent>()
    const groups = new Map<string, Attack[]>()
    const drop = new Set<MidiEvent>()
    let ticks = 0
    for (const e of track) {
      ticks += e.deltaTime
      if (e.type !== 'noteOn' && e.type !== 'noteOff') continue
      if (e.channel === 9) continue
      const id = e.channel + '/' + e.noteNumber
      if (e.type === 'noteOff' || !e.velocity) {
        const attack = attacks.get(id)?.shift()
        if (attack) release.set(attack, e)
        continue
      }
      const held = attacks.get(id) ?? []
      held.push(e)
      attacks.set(id, held)
      const time = header.ticksToSeconds(ticks)
      if (time < from || time >= to) continue
      const key = e.channel + '/' + ticks
      const chord = groups.get(key) ?? []
      chord.push(e)
      groups.set(key, chord)
    }
    for (const chord of groups.values()) {
      if (chord.length <= limit || chord.some((n) => !release.has(n))) continue
      chord.sort((a, b) => a.noteNumber - b.noteNumber)
      const cut = chord.slice(limit === 1 ? 0 : 1, chord.length - Math.max(1, limit - 1))
      if (examples.length < 5)
        examples.push(
          chord.map((n) => n.noteNumber).join(' ') +
            ' → ' +
            chord
              .filter((n) => !cut.includes(n))
              .map((n) => n.noteNumber)
              .join(' '),
        )
      for (const n of cut) {
        drop.add(n)
        drop.add(release.get(n)!)
        removed++
      }
    }
    let carry = 0
    let i = 0
    for (const e of track) {
      if (drop.has(e)) {
        carry += e.deltaTime
        continue
      }
      e.deltaTime += carry
      carry = 0
      track[i++] = e
    }
    track.length = i
  }
  // Praxiano positional hints must not be attached to a different note after removal.
  if (removed)
    for (const track of file.tracks) {
      for (const e of track) {
        if (e.type === 'text' && /^PRAXIANO_(HAND_MAP:|FINGERS:|HANDS_APPROVED)/.test(e.text)) {
          tagged = true
          e.text = 'PRAXIANO_HANDS_UNCHECKED'
        }
      }
    }
  function bytes() {
    const output = new Midi(new Uint8Array(writeMidi(file)))
    // Track indices can change when a channel becomes empty. Only restore unique matches.
    const byKey = new Map<string, ParsedNote | null>()
    const key = (channel: number, pitch: number, ticks: number, duration: number) =>
      [channel, pitch, ticks, duration].join('/')
    for (const track of song.tracks)
      for (const n of track.notes) {
        const start = header.secondsToTicks(n.time)
        const id = key(track.channel, n.midi, start, header.secondsToTicks(n.time + n.duration) - start)
        byKey.set(id, byKey.has(id) ? null : n)
      }
    const hints: string[] = ['PRAXIANO_HANDS_UNCHECKED']
    output.tracks
      .filter((track) => track.notes.length)
      .forEach((track, index) => {
        if (track.channel === 9) return
        const notes = track.notes.map((n) => byKey.get(key(track.channel, n.midi, n.ticks, n.durationTicks)))
        const fingers = fingerMeta(
          index,
          notes.map((n) => ({ finger: n?.finger })),
        )
        if (fingers) hints.push(fingers.text)
        if (notes.every((n) => n?.hand) && notes.some((n) => n?.handSource === 'manual')) {
          hints.push(
            encodeHandMapMeta(
              index,
              notes.map((n) => n!.hand as Hand),
              notes.map((n) => n?.handSource ?? 'computed'),
            ).text,
          )
        }
      })
    const meta: MidiEvent[] = hints.map((text) => ({ deltaTime: 0, meta: true, type: 'text', text }))
    return new Uint8Array(
      writeMidi({ ...file, tracks: [[...meta, ...file.tracks[0]], ...file.tracks.slice(1)] }),
    )
  }
  return { removed, tagged, examples, bytes }
}

export function Arrange() {
  const song = useStore((s) => s.midi)
  const starts = useStore((s) => s.barStarts)
  const [expanded, setExpanded] = useState(false)
  const [from, setFrom] = useState(1)
  const last = Math.max(1, starts.filter((time) => time < (song?.duration ?? 0)).length)
  const [to, setTo] = useState(last)
  const [limit, setLimit] = useState(2)
  const [status, setStatus] = useState('')
  const preview = useMemo(() => {
    if (
      !expanded ||
      !song ||
      !Number.isInteger(from) ||
      !Number.isInteger(to) ||
      from < 1 ||
      to < from ||
      to > last
    )
      return null
    const raw = song._unmovedRaw ?? song._raw
    if (!raw) return null
    try {
      return thin(song, raw, starts[from - 1] ?? 0, starts[to] ?? Infinity, limit)
    } catch {
      return null
    }
  }, [expanded, song, from, to, limit, starts, last])
  return (
    <>
      <LessonMaker />
      <details className="ws-tool-panel" onToggle={(e) => setExpanded(e.currentTarget.open)}>
        <summary>{t`Simplify chords`}</summary>
        <small>{t`Keep the highest note of each simultaneous chord per track and channel. With two or more voices, also keep the bass. Drums are unchanged.`}</small>
        <div className="training-row">
          <div>
            <small>{t`First bar`}</small>
            <Stepper label={t`First bar`} min={1} max={to} value={from} change={setFrom} />
          </div>
          <div>
            <small>{t`Last bar`}</small>
            <Stepper label={t`Last bar`} min={from} max={last} value={to} change={setTo} />
          </div>
          <select aria-label={t`Chord size`} value={limit} onChange={(e) => setLimit(+e.target.value)}>
            {[1, 2, 3, 4].map((n) => (
              <option key={n} value={n}>{t`Maximum ${n} notes`}</option>
            ))}
          </select>
        </div>
        {preview ? (
          <>
            <small>
              {preview.removed
                ? t`${preview.removed} notes removed in the copy`
                : t`These chords already fit the selected limit.`}
            </small>
            {preview.examples.map((text, i) => (
              <code key={i}>{text}</code>
            ))}
            {preview.removed > 0 && (
              <strong>{t`Review hand and finger assignments in the copy. Ambiguous matches are left unassigned. Your original keeps its annotations.`}</strong>
            )}
            {preview.removed > 0 && (
              <div className="training-row">
                <button
                  data-primary
                  onClick={async () => {
                    try {
                      setStatus(
                        await window.electronAPI.saveExport(
                          '',
                          useStore.getState().libraryFolder,
                          'Arrangement-' + Date.now() + '.mid',
                          preview.bytes(),
                        ),
                      )
                    } catch {
                      setStatus(t`Could not save the arrangement.`)
                    }
                  }}
                >{t`Export a new arrangement`}</button>
              </div>
            )}
          </>
        ) : (
          <span>{t`Open a MIDI file and choose a valid bar range.`}</span>
        )}
        <span role="status" style={{ overflowWrap: 'anywhere' }}>
          {status}
        </span>
      </details>
    </>
  )
}

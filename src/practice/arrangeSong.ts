// ── The arranger on a whole MIDI file: bytes in, the rebuilt version out ────
// Reads the song as Praxiano does (midiParser.ts), finds its piano part as the
// Lesson check does (songCheckOf.ts: the piano tracks that remain after copies
// and colour are left out) with each note's hand (the file's own two hands, or
// Praxiano's reading across the piano, as Prepare does), and the parts' jobs (with
// the lyrics' syllable times when the file has words). arranger.ts rebuilds it;
// the new file keeps the song's tempo map, metre and resolution, and its band
// (7. 12.), with two new tracks, Piano Right Hand and Piano Left Hand, marked
// "not checked yet"
// (handMetadata.ts › HANDS_UNCHECKED), so it is never ready to practise before
// someone listens and approves it.
import { Midi } from '@tonejs/midi'
import { arrange, type Arrangement, type ArrangeMode, type PianoBase } from './arranger'
import { songCheckOf } from './songCheckOf'
import { lyricTicks } from '../utils/lyricsCheck'
import { HANDS_UNCHECKED } from '../utils/handMetadata'
import { arrangedText } from './arrangedMark'
import { midiBytes, readMidi } from '../utils/midiBytes'
import { parseMidiBuffer } from '../utils/midiParser'
import { assignHands, type HandAssignOptions } from '../utils/handAssignment'
import { nameHand } from '../utils/practiceReadiness'
import { getGMGroup } from '../utils/gmInstruments'
import type { PartRole } from './partRoles'
import { heldNotes } from '../utils/choppedNotes'

/** What the Lesson arranger chose in step 1, before anything is saved: a new
 *  sound per track (by track number), tracks left out, a job per track */
export interface ArrangeChoices { programs?: Record<number, number>; leaveOut?: number[]; roles?: Record<number, PartRole>; asWritten?: boolean }

/** `names`: the song's track names, by track number. The new version keeps the
 *  band (7. 12.: you practise with the song, not alone): every track but the
 *  old piano part and the tracks left out, with their sounds fixed, then the
 *  two hands on a channel of their own */
export function arrangeBytes(raw: ArrayBuffer | Uint8Array, o: { mode?: ArrangeMode; options?: HandAssignOptions; original?: string } & ArrangeChoices = {}): { bytes: Uint8Array; arrangement: Arrangement; duration: number; names: Record<number, string>; chopped: number[] } {
  const u8 = raw instanceof Uint8Array ? raw : new Uint8Array(raw)
  const ab = u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength) as ArrayBuffer
  const m: any = parseMidiBuffer(ab, 'song.mid', '')
  const src = readMidi(u8)
  const programs = o.programs ?? {}
  const leaveOut = new Set(o.leaveOut ?? [])
  // long notes chopped into short ones are arranged as the held notes they are;
  // the band's own tracks, copied below, stay as the file has them
  const chopped = new Set<number>()
  const notesOf = (t: any) => {
    const held = t.isDrum ? null : heldNotes(t.notes)
    if (held) chopped.add(t.index)
    return held && !o.asWritten ? held : t.notes
  }
  const tracks = m.tracks.filter((t: any) => !leaveOut.has(t.index)).map((t: any) => {
    const program = !t.isDrum && programs[t.index] !== undefined ? programs[t.index] : t.program
    return { index: t.index, isDrum: !!t.isDrum, program, notes: notesOf(t), name: t.name ?? '', group: program !== t.program ? getGMGroup(program, false) : (t.group ?? '') }
  })
  const lyricTimes = lyricTicks(u8).map(t => src.header.ticksToSeconds(t))
  const piano = pianoBase(m, tracks, o.options ?? {}, !!o.asWritten)
  const arrangement = arrange(tracks, { duration: m.duration, lyricTimes, piano, mode: o.mode, roles: o.roles })
  const out = new Midi()
  out.fromJSON({ header: src.header.toJSON(), tracks: [] })
  // the parser numbers only the tracks with notes: its track n is the file's fileOf[n]
  const fileOf: number[] = []
  src.tracks.forEach((t, i) => { if (t.notes.length) fileOf.push(i) })
  const oldPiano = new Set(arrangement.base === 'piano' ? piano?.tracks ?? [] : [])
  const kept = tracks.filter((t: any) => !oldPiano.has(t.index) && fileOf[t.index] !== undefined)
  for (const t of kept) {
    const nt = out.addTrack()
    nt.fromJSON(src.tracks[fileOf[t.index]].toJSON())
    if (t.isDrum || programs[t.index] === undefined) continue
    // a track sharing its channel with one that sets the sound plays that sound:
    // one channel has one sound (Everywhere's second flute is on the flute's channel)
    const mate = kept.find((k: any) => k !== t && programs[k.index] === undefined && !k.isDrum && src.tracks[fileOf[k.index]].channel === nt.channel)
    nt.instrument.number = mate ? src.tracks[fileOf[mate.index]].instrument.number : programs[t.index]
  }
  // the hands on the lowest channel no kept track uses (never the drums' 10th)
  const busy = new Set(out.tracks.map(t => t.channel))
  const channel = [...Array(16).keys()].find(c => c !== 9 && !busy.has(c)) ?? 0
  for (const [name, hand] of [['Piano Right Hand', 'R'], ['Piano Left Hand', 'L']] as const) {
    const t = out.addTrack(); t.name = name; t.channel = channel; t.instrument.number = 0
    for (const n of arrangement.notes) if (n.hand === hand) t.addNote({ midi: n.midi, time: n.time, duration: n.duration, velocity: n.velocity })
  }
  out.header.meta = [...out.header.meta.filter(x => !String(x.text ?? '').startsWith('PRAXIANO_')), { type: 'text', text: HANDS_UNCHECKED, ticks: 0 },
    ...(o.original !== undefined ? [{ type: 'text' as const, text: arrangedText({ mode: o.mode ?? 'easier', original: o.original }), ticks: 0 }] : [])]
  const names: Record<number, string> = {}
  for (const t of m.tracks) names[t.index] = String(t.name).replace(/[\x00-\x1f]+/g, '').trim()
  const used = new Set([...arrangement.used.map(u => u.track), ...arrangement.notes.map(n => n.from)])
  return { bytes: midiBytes(out), arrangement, duration: m.duration, names, chopped: [...chopped].filter(i => used.has(i)) }
}

/** The song's piano part as Prepare takes it: the Lesson check's piano tracks,
 *  each note's hand from the file's own two hands or Praxiano's reading across them */
function pianoBase(m: any, tracks: any[], options: HandAssignOptions, asWritten: boolean): PianoBase | null {
  const pairs: [number, number][] = m._stavePairs ?? []
  const check = songCheckOf(tracks, pairs, options, m._source, null, asWritten)
  const pianos = check.pianos
  if (!pianos.length) return null
  const ts = tracks.filter(t => pianos.includes(t.index))
  const hands = new Map<number, 'L' | 'R'>()
  for (const [r, l] of pairs) { hands.set(r, 'R'); hands.set(l, 'L') }
  if (!hands.size) for (const t of ts) { const h = nameHand({ name: t.name }); if (h) hands.set(t.index, h) }
  // tracks carrying the hands on in later sections join their hand (songCheck.ts › continuations)
  for (const j of check.joins ?? []) hands.set(j.track, j.hand)
  const own = ts.length >= 2 && ts.every(t => hands.has(t.index)) && ts.some(t => hands.get(t.index) === 'R') && ts.some(t => hands.get(t.index) === 'L')
  const all = ts.flatMap(t => t.notes.map((n: any) => ({ midi: n.midi, time: n.time, duration: n.duration, velocity: n.velocity, track: t.index })))
  if (own) return { tracks: pianos, notes: all.map(n => ({ ...n, hand: hands.get(n.track)! })) }
  const sorted = all.sort((a, b) => a.time - b.time || a.midi - b.midi)
  const read = assignHands(sorted, options).assignments
  return { tracks: pianos, notes: read.map(a => ({ ...a.note, hand: a.hand })) }
}

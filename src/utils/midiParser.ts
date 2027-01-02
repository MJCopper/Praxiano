import { firstSounding, soundsUntil } from './rollGeometry'
import { buildFileGrid } from './beatGridBuild'
import { arrangedIn } from '../practice/arrangedMark'
import { keyFromBroken } from './midiBytes'
import { Midi } from '@tonejs/midi'
import type { ParsedMidi, ParsedTrack, ParsedNote } from '../types'
import { getGMName, getGMGroup } from './gmInstruments'
import { n } from '../i18n/mark'
import { HANDS_VERIFIED, restoreHandTagsFromHints, handsUncheckedIn, handsApprovedIn } from './handMetadata'
import { restoreFingers } from './fingering'
import { assignHandsByTrack, findStavePairs } from './handAssignment'
import { useStore } from '../store'
import { HAND_ASSIGN_GROUPS } from './keyboardGroups'
import { SEMITONE_TO_KEY_NAME } from './keyDetection'
import { createTrackColorPicker, pianoFamilyColor } from './colors'
import { drumHoldLength, songEnd } from './drumHold'

/** `handOptions`: the hand reading's settings (otherwise the player's, from
 *  the store; the background reader passes them, having no store of its own) */
export function parseMidiBuffer(buffer: ArrayBuffer, fileName: string, filePath = '', handOptions?: { rhMaxFingers?: number; lhMaxFingers?: number }): ParsedMidi {
  // FUTURE: KAR lyric events (meta type 0x05 = lyrics, 0x01 = text) could
  // be extracted here for a karaoke display overlay. Not in scope currently.
  // @tonejs/midi v2.x handles these silently via the underlying midi-file parser.
  const midi = new Midi(buffer)
  const metaEvents = midi.header.meta ?? []
  // Imported lessons from the previous five-letter metadata namespace.
  // Limit conversion to known lesson fields and leave the original bytes intact.
  for (const meta of metaEvents) {
    if (typeof meta.text === 'string') {
      meta.text = meta.text.replace(/^[A-Z]{5}_(?=HAND_MAP:|HANDS_APPROVED$|HANDS_UNCHECKED$|FINGERS:|ARRANGED|KEY:|SOURCE:|TRACK_(?:NAME|COLOR|VISIBLE|KEYBOARD|MUTED):)/, 'PRAXIANO_')
    }
  }

  const bpm = midi.header.tempos.length > 0 ? midi.header.tempos[0].bpm : 120
  // Full tempo map: [{bpm, time}] sorted by time — for tempo-change support
  const tempoMap = midi.header.tempos
    .map((t: any) => ({ bpm: t.bpm, time: t.time ?? 0 }))
    .sort((a: any, b: any) => a.time - b.time)
  const timeSig = midi.header.timeSignatures.length > 0
    ? midi.header.timeSignatures[0].timeSignature
    : [4, 4]
  // Full time-signature map: [{num, den, time}] sorted by time — lets the
  // TopBar's live time-signature readout track every change in the file,
  // not just the first (same pattern as tempoMap above for live BPM).
  const timeSigMap = midi.header.timeSignatures
    .map((s: any) => ({ num: s.timeSignature[0], den: s.timeSignature[1], time: midi.header.ticksToSeconds(s.ticks) }))
    .sort((a: any, b: any) => a.time - b.time)

  // Extract key signature from MIDI metadata. PRAXIANO_KEY (see
  // electron/main.ts's tempoKey:save) takes priority over the native
  // key-signature meta event — verified directly that @tonejs/midi's own
  // encoder silently drops that value on any re-save regardless of what's
  // written into it (a pure library bug, unrelated to transpose math), so
  // any file Praxiano has saved through the tempo/key feature needs its own
  // reliable custom meta instead, same pattern as PRAXIANO_TRACK_NAME/COLOR.
  let keySignature: { key: number | string; scale: string } | null = null
  try {
    for (const meta of metaEvents) {
      if (typeof meta.text !== 'string' || !meta.text.startsWith('PRAXIANO_KEY:')) continue
      const rest = meta.text.slice('PRAXIANO_KEY:'.length)
      const [semitoneStr, scale] = rest.split(':')
      const semitone = parseInt(semitoneStr, 10)
      if (!isNaN(semitone) && SEMITONE_TO_KEY_NAME[semitone]) {
        keySignature = { key: SEMITONE_TO_KEY_NAME[semitone], scale: scale === 'minor' ? 'minor' : 'major' }
      }
      break
    }
    if (!keySignature) {
      const ks = (midi.header as any).keySignatures
      if (ks && ks.length > 0) {
        // a version saved before 5. 12. 2026 carries its key written wrong (utils/midiBytes.ts)
        keySignature = ks[0].key != null ? { key: ks[0].key, scale: ks[0].scale ?? 'major' } : keyFromBroken(new Uint8Array(buffer)) ?? { key: 0, scale: ks[0].scale ?? 'major' }
      }
    }
  } catch {}

  const tracks: ParsedTrack[] = []
  // each parsed track's name as written in the file ('' when none), for hand pairing
  const fileTrackNames = new Map<number, string>()
  let pianoFamilyIndex = 0
  let colorPicker: ReturnType<typeof createTrackColorPicker> | undefined

  // ── A channel's mix belongs to the channel, not to one track: MIDI files often
  // set a channel's volume, pan, reverb and chorus once — in the part's first
  // track, or in a track with no notes at all — and later tracks on the same
  // channel just play on. So every track takes its channel's controller moves
  // from the whole file, earliest first (the Console fader starts at the
  // channel's first volume, and both engines play its later moves).
  const channelCC = new Map<number, Map<number, { time: number; value: number }[]>>()
  midi.tracks.forEach((track, i) => {
    const ch = track.channel ?? i
    const ccs = (track as any).controlChanges
    if (!ccs) return
    for (const n of [7, 10, 11, 91, 93]) {
      const arr = ccs[n]
      if (!Array.isArray(arr) || arr.length === 0) continue
      const byCC = channelCC.get(ch) ?? new Map()
      const list = byCC.get(n) ?? []
      for (const e of arr) list.push({ time: e.time ?? 0, value: e.value })
      byCC.set(n, list)
      channelCC.set(ch, byCC)
    }
  })
  for (const byCC of channelCC.values()) {
    for (const [n, list] of byCC) {
      list.sort((a, b) => a.time - b.time)
      byCC.set(n, list.filter((e, i) => i === 0 || e.value !== list[i - 1].value))
    }
  }

  midi.tracks.forEach((track, i) => {
    if (track.notes.length === 0) return
    const isDrum = track.channel === 9
    const program = isDrum ? -1 : (track.instrument?.number ?? 0)
    const gmName = isDrum ? n('Standard Drum Kit') : getGMName(program)
    const group = getGMGroup(program, isDrum)
    // HAND_ASSIGN_GROUPS (piano+organ), not the broader KEYBOARD_GROUPS —
    // a chromatic-percussion track (vibraphone etc, see keyboardGroups.ts)
    // consuming a piano-family slot here shifted the REAL piano track into
    // PIANO_FAMILY_COLORS[1], which is the exact literal hex
    // behind --hand-rh. That track's own default color then looked
    // identical to "all notes assigned right hand" any time hand-tag data
    // was momentarily absent (e.g. Note Editor open, before its Hand
    // toggle is on) — not a coloring bug at all, just an unlucky palette
    // collision caused by miscounting a mallet instrument as piano-family.
    let color: string
    if (HAND_ASSIGN_GROUPS.has(group)) {
      color = pianoFamilyColor(pianoFamilyIndex++)
    } else {
      if (!colorPicker) {
        colorPicker = createTrackColorPicker()
        for (const existing of tracks) colorPicker.add(existing.color)
      }
      color = colorPicker.next()
    }
    colorPicker?.add(color)

    const trackIndex = tracks.length
    const notes: ParsedNote[] = track.notes.map(note => {
      const time = note.time
      const duration = midi.header.ticksToSeconds(note.ticks + note.durationTicks) - time
      return {
        midi: note.midi,
        time,
        // Drum hits use their sounding length for the grid and song end.
        duration: isDrum ? drumHoldLength(duration) : duration,
        velocity: note.velocity,
        trackIndex,
      }
    })

    // ── The channel's first value of a controller, for the mixer's starting point
    // @tonejs/midi normalizes CC values to 0–1. CC10 pan: 0.5 = center.
    const channel = track.channel ?? i
    const channelEvents = (n: number) => channelCC.get(channel)?.get(n)
    const parseCC = (n: number): number | undefined => channelEvents(n)?.[0]?.value

    // ── Sustain pedal (CC64) — full transition list, not just the first value.
    // MIDI: value ≥ 64 = down; @tonejs/midi normalizes to 0–1, so ≥ 0.5.
    // Collapse runs of the same state so we only schedule real transitions.
    const rawSustain = (track as any).controlChanges?.[64]
    const sustainEvents = Array.isArray(rawSustain) && rawSustain.length > 0
      ? rawSustain
          .map((e: any) => ({ time: e.time ?? 0, down: e.value >= 0.5 }))
          .sort((a: { time: number }, b: { time: number }) => a.time - b.time)
          .filter((e: { down: boolean }, i: number, arr: { down: boolean }[]) => i === 0 || e.down !== arr[i - 1].down)
      : undefined


    const parsedTrack: any = {
      index: tracks.length,
      // score exports often end a name with an invisible character ("Piano\0"): never shown
      name: cleanName(track.name) || gmName,
      gmName,
      program,
      group,
      isDrum,
      color,
      notes,
      channel,
      _cc7:  parseCC(7),
      _cc10: parseCC(10),
      _cc91: parseCC(91),
      _cc93: parseCC(93),
      sustainEvents,
      // the channel's volume (CC7) and expression (CC11) through the song
      volumeEvents: channelEvents(7),
      expressionEvents: channelEvents(11),
    }

    fileTrackNames.set(parsedTrack.index, cleanName(track.name))
    tracks.push(parsedTrack)
  })

  // the end of the last note, as the file library counts it, but with drum hits
  // counted at their sounding length (drumHold.ts)
  const duration = songEnd(tracks)

  // ── Beat + bar grid honouring the FULL tempo map AND every time-signature
  // change — single source of truth for PianoRoll/TopBar/LoopRegionStrip's
  // bar lines (via `barStarts` below) and the live chord detector (which
  // windows on `_beatTimes` directly). Computed against the live `midi`
  // object so ticksToSeconds() is exact. ──────────────────────────────────
  const { barTimes: _barTimes, beatTimes: _beatTimes } = buildFileGrid(midi.header, duration)
  const barStarts = _barTimes

  // Praxiano's track settings are stored as PRAXIANO_TRACK_<FIELD>:<index>:<value>.
  const praxianoTrackNames: Record<number, string> = {}
  const praxianoTrackColors: Record<number, string> = {}
  const praxianoTrackVisible: Record<number, boolean> = {}
  const praxianoTrackKeyboard: Record<number, boolean> = {}
  const praxianoTrackMuted: Record<number, boolean> = {}
  let source: string | undefined
  for (const { text } of metaEvents) {
    if (typeof text !== 'string') continue
    if (source === undefined && text.startsWith('PRAXIANO_SOURCE:')) source = text.slice('PRAXIANO_SOURCE:'.length)
    const match = /^PRAXIANO_TRACK_(NAME|COLOR|VISIBLE|KEYBOARD|MUTED):([^:]+):([\s\S]*)$/.exec(text)
    if (!match) continue
    const [, field, rawIndex, value] = match
    const index = parseInt(rawIndex, 10)
    if (isNaN(index)) continue
    if (field === 'NAME') {
      if (value) praxianoTrackNames[index] = value
    } else if (field === 'COLOR') {
      if (/^#[0-9a-fA-F]{6}$/.test(value)) praxianoTrackColors[index] = value
    } else if (value === '0' || value === '1') {
      const flag = value === '1'
      if (field === 'VISIBLE') praxianoTrackVisible[index] = flag
      else if (field === 'KEYBOARD') praxianoTrackKeyboard[index] = flag
      else praxianoTrackMuted[index] = flag
    }
  }

  // ── Restore hand tags from an Praxiano export hint, if this file has one ───────
  // Track-name " RH"/" LH" suffix or PRAXIANO_HAND_MAP text meta — see
  // utils/handMetadata.ts. Neither is real MIDI clef data, just a breadcrumb.
  // When this returns false, no hint was found (or it was stale) and the
  // assignment engine still needs to run — that happens where the split/
  // color/merge UI actually calls it, not here in the parser.
  const handTagsRestored = restoreHandTagsFromHints(tracks, metaEvents)
  // the player's fingering, kept in the file like the hands
  restoreFingers(tracks, metaEvents)

  // ── Tag whatever a hint didn't already cover — same engine as split/merge ──
  // Every keyboard-group track's notes end up carrying a `hand` tag by the
  // time this function returns, either restored above or freshly computed
  // here. This is what lets the keyboard's L/R indicator just read the tag
  // instead of inferring it live every frame.
  // Instrument by instrument, never pooled: a piano's two staves give its
  // hands directly, every other keyboard track (an organ, a chord-symbol
  // track) gets its own. Pairing reads the names written in the file, not
  // the display fallback or Praxiano's own renames.
  const kbTracks = tracks.filter(t => HAND_ASSIGN_GROUPS.has(t.group) && !t.isDrum)
  const staves = kbTracks.map(t => ({ name: fileTrackNames.get(t.index) ?? '', channel: t.channel ?? -1, group: t.group, notes: t.notes }))
  const stavePairs = findStavePairs(staves)
  if (kbTracks.some(t => t.notes.some(n => n.hand === undefined))) {
    const { rhMaxFingers, lhMaxFingers } = handOptions ?? useStore.getState()
    const assignments = assignHandsByTrack(
      staves,
      { rhMaxFingers, lhMaxFingers },
      n => n.hand !== undefined,
      stavePairs,
    )
    for (const a of assignments) { a.note.hand = a.hand; a.note.handConfidence = a.confidence }
  }
  // The two hand colours go by the hand each piano track plays, not by track
  // order: a score usually writes the upper staff first, and it came out in
  // the left hand's colour with the lower staff in the right's (25. 11., the user)
  {
    const [first, second] = kbTracks
    const lh = pianoFamilyColor(0), rh = pianoFamilyColor(1)
    if (first && second && first.color === lh && second.color === rh) {
      const rightShare = (track: ParsedTrack) => {
        let right = 0
        for (const note of track.notes) if (note.hand === 'R') right++
        return right / Math.max(1, track.notes.length)
      }
      const avg = (t: ParsedTrack) => t.notes.reduce((a, n) => a + n.midi, 0) / Math.max(1, t.notes.length)
      const firstShare = rightShare(first), secondShare = rightShare(second)
      const firstIsRight = firstShare !== secondShare ? firstShare > secondShare : avg(first) > avg(second)
      if (firstIsRight) { first.color = rh; second.color = lh }
    }
  }
  const result: any = {
    fileName,
    duration,
    bpm,
    timeSignatureNumerator: timeSig[0],
    timeSignatureDenominator: timeSig[1],
    tracks,
    noteCount: tracks.reduce((sum, t) => sum + t.notes.length, 0),
    _raw: buffer,
    _keySignature: keySignature,
    _filePath: filePath,
    _stavePairs: stavePairs.map(({ upper, lower }) => [kbTracks[upper].index, kbTracks[lower].index]),
    _handsUnchecked: handsUncheckedIn(metaEvents),
    _arranged: arrangedIn(metaEvents) ?? undefined,
    _handsVerified: metaEvents.some(e => e.text === HANDS_VERIFIED),
    _handsApproved: handsApprovedIn(metaEvents, filePath || fileName, tracks.filter(t => t.notes.length).map(t => t.name ?? '')),
    _rawMidiTracks: midi.tracks,
    _tempoMap: tempoMap,
    _timeSigMap: timeSigMap,
    _barStarts: barStarts,
    _barTimes,
    _beatTimes,
    _praxianoTrackNames: Object.keys(praxianoTrackNames).length > 0 ? praxianoTrackNames : undefined,
    _praxianoTrackColors: Object.keys(praxianoTrackColors).length > 0 ? praxianoTrackColors : undefined,
    _praxianoTrackVisible: Object.keys(praxianoTrackVisible).length > 0 ? praxianoTrackVisible : undefined,
    _praxianoTrackKeyboard: Object.keys(praxianoTrackKeyboard).length > 0 ? praxianoTrackKeyboard : undefined,
    _praxianoTrackMuted: Object.keys(praxianoTrackMuted).length > 0 ? praxianoTrackMuted : undefined,
    _handTagsRestored: handTagsRestored,
    // where a converted file came from (foreignFormatImport.ts writes
    // PRAXIANO_SOURCE:guitarpro …; saves keep it): 'guitarpro', 'musicxml', 'capella'
    _source: source,
  }

  return result
}

/** A track name without control characters (score exports pad names with NUL), trimmed */
export function cleanName(name: string | undefined): string {
  return (name ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim()
}

/** Last event at or before the playhead, with the first event as a preroll fallback. */
export function playbackEventAt<Event extends { time: number }>(events: readonly Event[] | undefined, time: number): Event | undefined {
  if (!events?.length) return undefined
  let lo = 0
  let hi = events.length - 1
  while (lo < hi) {
    const middle = Math.floor((lo + hi + 1) / 2)
    if (events[middle].time <= time) lo = middle
    else hi = middle - 1
  }
  return events[lo]
}

export function formatTime(seconds: number): string {
  const m = Math.floor(seconds / 60)
  const s = Math.floor(seconds % 60)
  return `${m}:${s.toString().padStart(2, '0')}`
}

export { isBlackKey } from './keyLayout'


// ── Notes actually sounding at a given playback time ──────────────────────────
// Every note whose [onset, onset+duration) window contains `time`, across every
// non-drum track, transpose-adjusted the same way chord detection is
// (detectedKey.transpose). Used by the paused chord-display context menu so
// "Show on keyboard" / "Open in Chord Explorer" reflect the real voicing,
// register AND source-track colors under the playhead — not a thin snapshot
// taken when the chord name last changed. One entry per distinct MIDI number
// (lowest-onset note wins the tie), ascending by pitch.
export interface SoundingNote {
  midi: number         // already transpose-adjusted
  trackIndex: number
  hand?: ParsedNote['hand']
}
// Notes starting this close after each other are one chord. Step Through groups
// by it and the playhead reads by it, so a step always lights its whole chord.
export const CHORD_GRACE_SEC = 0.03

// Parsed tracks keep the same note array throughout playback. The edit buffer
// owns its own notes, so it never needs to invalidate this index.
const soundingIndex = new WeakMap<ParsedTrack['notes'], number[] | null>()

export function notesSoundingAt(tracks: ParsedTrack[], time: number, transpose = 0, previous?: SoundingNote[]): SoundingNote[] {
  const END_EPS = 0.02   // a note ending right on the playhead is over
  const byMidi = new Map<number, SoundingNote>()
  for (const track of tracks) {
    if (track.isDrum) continue
    const notes = track.notes
    let until = soundingIndex.get(notes)
    if (until === undefined) {
      // Keep caller order for unsorted note collections, including which
      // voice wins if two overlapping notes share a pitch.
      until = notes.every((note, i) => i === 0 || notes[i - 1].time <= note.time) ? soundsUntil(notes) : null
      soundingIndex.set(notes, until)
    }
    const start = until ? firstSounding(until, time) : 0
    for (let i = start; i < notes.length; i++) {
      const n = notes[i]
      if (until && n.time - time > CHORD_GRACE_SEC) break
      if (n.time - time <= CHORD_GRACE_SEC && (time <= n.time || time < n.time + n.duration - END_EPS)) {
        const midi = n.midi + transpose
        if (!byMidi.has(midi)) byMidi.set(midi, { midi, trackIndex: n.trackIndex, hand: n.hand })
      }
    }
  }
  // Scrubbing within a held chord or rest should not invalidate the keyboard.
  if (previous && previous.length === byMidi.size && previous.every(note => {
    const current = byMidi.get(note.midi)
    return current && current.trackIndex === note.trackIndex && current.hand === note.hand
  })) return previous
  return Array.from(byMidi.values()).sort((a, b) => a.midi - b.midi)
}
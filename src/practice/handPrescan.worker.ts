import { applyPlan, type HandPlan } from './handPlan'
import { analyseHands, type Limits } from './handAnalysis'
import { songKey } from '../utils/songIdentity'
// ── The background reader, on its own processor core ───────────────────────
// Reads one song at a time the way Praxiano reads a song it opens (the hands,
// the practice readiness, the lesson check), with the trained model switched
// on, and sends back every model reading it made (handReadCache.ts). The song
// itself is thrown away: only the readings matter. handPrescan.ts drives it.
// A 'share' job also sends back the song's hands as anonymous numbers
// (handShareRecord.ts, Share my hands for improving Praxiano: shareHands.ts).
import { installHandModel } from '../utils/handModelReader'
import { takeFreshReadings } from '../utils/handReadCache'
import { parseMidiBuffer } from '../utils/midiParser'
import { songPracticeState, lessonKind } from '../utils/practiceReadiness'
import { songCheckOf } from './songCheckOf'
import { sharedSong, type SharedSong } from './handShareRecord'
import { pianoFingerprint } from './sameSong'

installHandModel(true)

export interface PrescanJob { id: number; bytes: ArrayBuffer; name: string; path: string; options: Limits; plan?: HandPlan; skipAnalysis?: boolean; share?: boolean; reviewOnly?: boolean }
export interface PrescanReply { id: number; ok: boolean; readings: [string, string][]; shared?: SharedSong | null; ready?: boolean; kind?: 'lesson' | 'prepare' | 'cant'; fp?: string }

self.onmessage = (e: MessageEvent<PrescanJob>) => {
  const { id, bytes, name, path, options, share } = e.data
  let ok = true
  let shared: SharedSong | null = null
  let ready = false
  let kind: 'lesson' | 'prepare' | 'cant' = 'cant'
  let fp = ''
  try {
    const source = parseMidiBuffer(bytes, name, path, options)
    const pairs = source._stavePairs ?? []
    if (share) shared = sharedSong(source, options)
    else if (e.data.reviewOnly) analyseHands(source, songKey(bytes), options)
    else {
      // The model must see the source before any saved decisions are applied.
      if (!e.data.skipAnalysis) analyseHands(source, songKey(bytes), options)
      const m = applyPlan(source, e.data.plan)
      const st = songPracticeState(m.tracks, { stavePairs: pairs, options, unchecked: !!m._handsUnchecked, approved: !!m._handsApproved })
      // ready to practise, as the queue's scan counts it (scanReady.ts)
      ready = st.state === 'ready' || st.state === 'one-hand'
      kind = lessonKind(st)
      fp = pianoFingerprint(m.tracks)
      songCheckOf(m.tracks.map((t: any) => ({ index: t.index, name: t.name ?? '', group: t.group ?? '', isDrum: !!t.isDrum, notes: t.notes, program: t.program })), pairs, options, (m as any)._source)
    }
  } catch { ok = false }
  const reply: PrescanReply = { id, ok, readings: takeFreshReadings(), ...(share ? { shared } : { ready, kind, fp }) }
  self.postMessage(reply)
}

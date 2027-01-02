// Shared, source-neutral musical coordinates. Measure and event indexes are
// zero based. Durations and offsets are quarter notes, independent of tempo.
export interface MusicalDocument {
  format: string
  title: string
  composer: string
  credits: string
  parts: { id: string; name: string }[]
  measures: { part: string; index: number; label: string; length: number }[]
  events: {
    part: string; measure: number; order: number; kind: string; onset: number; duration: number
    voice: string | null; staff: string | null; pitch: number | null; fingers: string | null
    channel?: number; velocity?: number
    lyrics: string | null; harmony: string | null; markings: string | null
  }[]
}

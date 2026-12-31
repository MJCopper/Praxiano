import { parseMidiBuffer } from '../utils/midiParser'
import { songKey } from '../utils/songIdentity'
import { applyPlan, type HandPlan, type HandPlans } from './handPlan'

// Standalone readers bypass store.setMidi. Keep their score in sync with the
// open song without changing the source used for review, editing or identity.
export function readPracticeSong(
  raw: ArrayBuffer, name: string, path: string, plans: HandPlans, revision = songKey(raw),
) {
  return applyPlan(parseMidiBuffer(raw, name, path), plans[revision])
}

// Cache invalidation only. A plan never changes the song's history key.
export function handPlanStamp(plan?: HandPlan) {
  return plan ? '/' + songKey(new TextEncoder().encode(JSON.stringify(plan)).buffer) : ''
}

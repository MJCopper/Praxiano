import { validPlan, type HandPlans } from '../practice/handPlan'
import { sanitizeCorrections, type SongTempoCorrection } from '../utils/tempoCorrection'

interface LibraryMarks {
  libraryFavourites: Set<string>
  libraryTags: string[]
  songTags: Record<string, string[]>
  handPlans?: HandPlans
  tempoCorrections: Record<string, SongTempoCorrection>
}

// Each changed collection triggers persistence and UI subscriptions. A grade
// or lesson-link change alone should leave all four collections untouched.
export function marksPatch(state: LibraryMarks, path: string, fingerprint: string,
  value: { favourite: boolean; tags: string[]; tempo?: unknown; hands?: unknown }): Partial<LibraryMarks> {
  const patch: Partial<LibraryMarks> = {}
  if (state.libraryFavourites.has(path) !== !!value.favourite) {
    patch.libraryFavourites = new Set(state.libraryFavourites)
    if (value.favourite) patch.libraryFavourites.add(path)
    else patch.libraryFavourites.delete(path)
  }
  const { tags } = value
  const prior = state.songTags[path] ?? []
  if (tags.length !== prior.length || tags.some((tag, i) => tag !== prior[i])) {
    patch.songTags = { ...state.songTags }
    if (tags.length) patch.songTags[path] = tags
    else delete patch.songTags[path]
  }
  if (tags.some(tag => !state.libraryTags.includes(tag)))
    patch.libraryTags = [...new Set([...state.libraryTags, ...tags])]

  const priorPlan = state.handPlans?.[fingerprint]
  if (value.hands === null && priorPlan) {
    patch.handPlans = { ...state.handPlans }
    delete patch.handPlans[fingerprint]
  } else if (validPlan(value.hands) && JSON.stringify(priorPlan) !== JSON.stringify(value.hands)) {
    patch.handPlans = { ...state.handPlans, [fingerprint]: value.hands }
  }
  const old = state.tempoCorrections[fingerprint]
  if (value.tempo) {
    const next = sanitizeCorrections({ [fingerprint]: value.tempo })[fingerprint]
    if (next && (!old || JSON.stringify(old) !== JSON.stringify(next)))
      patch.tempoCorrections = { ...state.tempoCorrections, [fingerprint]: next }
  } else if (old) {
    patch.tempoCorrections = { ...state.tempoCorrections }
    delete patch.tempoCorrections[fingerprint]
  }
  return patch
}

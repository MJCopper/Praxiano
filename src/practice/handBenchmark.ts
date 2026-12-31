import type { Hand, ParsedNote } from '../types'
import type { Choices, HandPlans } from './handPlan'
import { analysisKey, type Limits } from './handAnalysis'
import { cachedAnalysis } from '../utils/handReadCache'

// The reader's inputs exclude track IDs and hand labels. Score its frozen
// predictions before user decisions are overlaid. A player can deliberately
// prefer a different split, so report agreement rather than claiming accuracy.
export function compareHandReadings(
  notes: ParsedNote[],
  bytes: Uint8Array,
  manual: Choices,
  verified = false,
) {
  let reviewed = 0,
    ruleMatches = 0,
    modelMatches = 0,
    strongMisses = 0
  let smartFixes = 0,
    smartRegressions = 0,
    missedFixes = 0
  function compare(i: number, hand: Hand) {
    const b = bytes[3 * i],
      right = hand === 'R'
    reviewed++
    if (!!(b & 2) === right) ruleMatches++
    if (!!(b & 4) === right) modelMatches++
    else if (bytes[3 * i + 1] >= 230) strongMisses++
    // Only a separate decision on the original file can evaluate a correction.
    if (verified || notes[i].handSource === 'manual') return
    const original = !!(b & 1) === right,
      smart = !!(b & 8) === right
    if (!original && smart) smartFixes++
    if (original && !smart) smartRegressions++
    if (!original && !smart) missedFixes++
  }
  for (const [i, n] of notes.entries()) {
    const hand = manual[i] ?? (verified || n.handSource === 'manual' ? n.hand : undefined)
    if (hand) compare(i, hand)
  }
  return { reviewed, ruleMatches, modelMatches, strongMisses, smartFixes, smartRegressions, missedFixes }
}

// Only count explicit decisions for which the current reader has a cached
// prediction. File-level approvals and automatic assignments never enter this sample.
export function libraryAgreement(plans: HandPlans, limits: Limits) {
  let songs = 0,
    missing = 0,
    reviewed = 0,
    rules = 0,
    model = 0,
    strongMisses = 0
  for (const [key, plan] of Object.entries(plans)) {
    const choices = Object.entries(plan.manual)
    if (!choices.length) continue
    const bytes =
      cachedAnalysis(analysisKey(key, limits)) ?? cachedAnalysis(analysisKey(key, limits, 'exercise')) ??
      cachedAnalysis(analysisKey(key, limits, '_PRAXIANO_v1')) ??
      cachedAnalysis(analysisKey(key, limits, 'exercise_PRAXIANO_v1'))
    if (!bytes || bytes.length !== 3 * plan.count) {
      missing++
      continue
    }
    songs++
    for (const [index, hand] of choices) {
      const offset = Number(index) * 3
      reviewed++
      if (!!(bytes[offset] & 2) === (hand === 'R')) rules++
      if (!!(bytes[offset] & 4) === (hand === 'R')) model++
      else if (bytes[offset + 1] >= 230) strongMisses++
    }
  }
  return { songs, missing, reviewed, rules, model, strongMisses }
}

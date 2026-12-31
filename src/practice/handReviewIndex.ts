import type { ParsedNote } from '../types'
import { locked, previewFlags, type Limits } from './handAnalysis'
import type { HandPlan } from './handPlan'

export type ReviewFilter = 'Changes' | 'Warnings' | 'Review' | 'All notes'

// Keep file ordinals for persistence. Only the display runs in time/pitch order.
export function indexHands(
  notes: ParsedNote[],
  bytes: Uint8Array,
  limits: Limits = { lhMaxFingers: 4, rhMaxFingers: 4 },
) {
  const order = notes
    .map((_, i) => i)
    .sort((a, b) => notes[a].time - notes[b].time || notes[a].midi - notes[b].midi)
  const groups: number[][] = []
  const position = new Uint32Array(notes.length)
  const warnings = new Set<number>()
  const original = new Map<number, number>()
  for (const i of order) {
    let group = groups.at(-1)
    if (!group || notes[i].time - notes[group[0]].time > 0.001) {
      group = []
      groups.push(group)
    }
    group.push(i)
    position[i] = groups.length - 1
    if (bytes[3 * i + 2]) original.set(position[i], (original.get(position[i]) ?? 0) | bytes[3 * i + 2])
    const bits = bytes[3 * i]
    const disputed = bits & 128 && !!(bits & 32) !== !!(bits & 4)
    if (disputed || bytes[3 * i + 2] || ((bits & 1) !== ((bits >> 2) & 1) && bytes[3 * i + 1] >= 230))
      warnings.add(position[i])
  }

  // Keep only the last reading per position. Changing filters or editing a
  // distant chord leaves this passage's fingering and motion costs unchanged.
  const previews = new Map<number, { signature: string; flags: number }>()
  function view(plan: HandPlan, filter: ReviewFilter) {
    const selected = (i: number) =>
      locked(notes[i]) ? notes[i].hand : (plan.manual[i] ?? plan.auto[i] ?? notes[i].hand)
    const affected = new Set<number>()
    const places = new Set(filter === 'Review' ? warnings : undefined)
    let changes = 0
    for (const key of Object.keys({ ...plan.auto, ...plan.manual })) {
      const i = Number(key)
      if (!notes[i]) continue
      const changed = selected(i) !== notes[i].hand
      if (changed) {
        changes++
        for (let j = Math.max(0, position[i] - 2); j <= Math.min(groups.length - 1, position[i] + 2); j++)
          affected.add(j)
      }
      if ((changed && filter === 'Changes') || filter === 'Review') places.add(position[i])
    }
    const current = new Map(original)
    const added = new Set<number>()
    for (const j of affected) {
      const before = original.get(j) ?? 0
      let signature = ''
      for (let k = Math.max(0, j - 2); k <= Math.min(groups.length - 1, j + 2); k++) {
        for (const i of groups[k]) signature += selected(i)
      }
      let reading = previews.get(j)
      if (reading?.signature !== signature) {
        reading = { signature, flags: previewFlags(notes, groups, j, (i) => selected(i)!, limits) }
        previews.set(j, reading)
      }
      const after = reading.flags | (before & 128)
      if (after) {
        current.set(j, after)
        if (filter === 'Review') places.add(j)
        if (after & ~before & (1 | 2 | 8 | 64)) added.add(j)
      } else current.delete(j)
    }
    if (filter === 'Warnings') for (const j of current.keys()) places.add(j)
    const flagsAt = (i: number) => current.get(position[i]) ?? 0
    const rows = filter === 'All notes' ? groups : [...places].sort((a, b) => a - b).map((i) => groups[i])
    // Keep the passage in view across filters and modes. If a resolved item
    // disappears, continue with the next remaining one.
    function positionAt(time: number) {
      let lo = 0,
        hi = rows.length
      while (lo < hi) {
        const mid = (lo + hi) >>> 1
        if (notes[rows[mid][0]].time < time - 0.001) lo = mid + 1
        else hi = mid
      }
      return Math.min(lo, rows.length - 1)
    }
    let firstRisk = Infinity
    for (const j of added) firstRisk = Math.min(firstRisk, notes[groups[j][0]].time)
    return {
      rows,
      changes,
      selected,
      positionAt,
      flagsAt,
      warningCount: current.size,
      newRisks: added.size,
      firstRisk,
    }
  }

  // Audition just the passage around the current onset.
  function passage(time: number) {
    let lo = 0,
      hi = order.length
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (notes[order[mid]].time < time - 0.8) lo = mid + 1
      else hi = mid
    }
    let end = lo
    while (end < order.length && notes[order[end]].time <= time + 1) end++
    return order.slice(lo, end)
  }
  return { view, passage }
}

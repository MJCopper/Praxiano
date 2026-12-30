import { eventCursor } from '../audio/eventCursor'
import type { Placed } from './draw'

// Each hand keeps its most recent chord until its next onset. The two
// staves can interleave, and a seek can move in either direction.
export function scoreHighlight(notes: readonly Placed[]) {
  const hands = [notes.filter(n => n.hand === 'L'), notes.filter(n => n.hand === 'R')]
  for (const hand of hands) hand.sort((a, b) => a.time - b.time)
  let current = new Set<SVGElement>(), next = new Set<SVGElement>()
  let left = 0, right = 0
  function collect(hand: Placed[], end: number) {
    if (!end) return
    const time = hand[end - 1].time
    for (let i = end - 1; i >= 0 && time - hand[i].time < 1e-6; i--) {
      const el = hand[i].el
      if (el) next.add(el)
    }
    // Preserve chord ties separated by sub-microsecond rounding.
    for (let i = end; i < hand.length && hand[i].time - time < 1e-6; i++) {
      const el = hand[i].el
      if (el) next.add(el)
    }
  }
  return (time: number) => {
    const l = eventCursor(hands[0], time, false)
    const r = eventCursor(hands[1], time, false)
    if (l === left && r === right) return
    left = l
    right = r
    collect(hands[0], l)
    collect(hands[1], r)
    for (const el of current) if (!next.has(el)) el.classList.remove('score-now')
    for (const el of next) if (!current.has(el)) el.classList.add('score-now')
    current.clear()
    const empty = current
    current = next
    next = empty
  }
}

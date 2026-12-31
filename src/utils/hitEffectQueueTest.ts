import { useReview } from '../practice/reviewState'
import { playTouchNote } from '../hooks/useMidiInput'
import { usePractice } from '../practice/practiceMode'
import assert from 'node:assert/strict'
import { useStore } from '../store'
import { drainHitEffects, onHitEffect, pushHitEffect } from './hitEffectQueue'

export function runHitEffectQueueTest(): number {
  const previousReview = useReview.getState().open
  const previous = useStore.getState().hitEffectsEnabled
  const previousPractice = usePractice.getState().active
  let wakeups = 0
  const off = onHitEffect(() => wakeups++)
  try {
    useStore.setState({ hitEffectsEnabled: true })
    pushHitEffect(60, '#ff0000')
    pushHitEffect(64, '#ff0000')
    assert.equal(wakeups, 1)
    assert.deepEqual(drainHitEffects().map(event => event.midi), [60, 64])
    pushHitEffect(67, '#ff0000')
    assert.equal(wakeups, 2)
    drainHitEffects()
    playTouchNote(65, true)
    playTouchNote(65, false)
    playTouchNote(66, true, true)
    playTouchNote(66, false, true)
    assert.deepEqual(drainHitEffects().map(event => event.midi), [65, 66], 'touch and computer keys share the live flash')
    pushHitEffect(70, '#ff0000')
    usePractice.setState({ active: true })
    pushHitEffect(71, '#ff0000')
    pushHitEffect(72, '#ff0000', true)
    assert.deepEqual(drainHitEffects().map(event => event.midi), [72], 'only accepted practice hits reach the renderer')
    useReview.setState({ open: true })
    pushHitEffect(72, '#ff0000', true)
    assert.deepEqual(drainHitEffects(), [], 'review rejects delayed matched notes')
    useReview.setState({ open: false })
    usePractice.setState({ active: false })
    pushHitEffect(73, '#ff0000', true)
    assert.deepEqual(drainHitEffects(), [], 'late practice effects are dropped after exit')
    off()
    pushHitEffect(69, '#ff0000')
    assert.deepEqual(drainHitEffects(), [])
  } finally {
    off()
    useReview.setState({ open: previousReview })
    usePractice.setState({ active: previousPractice })
    useStore.setState({ hitEffectsEnabled: previous })
  }
  return 0
}

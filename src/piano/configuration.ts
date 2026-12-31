import { useStore } from '../store'
import { usePractice } from '../practice/practiceState'
import { useReview } from '../practice/reviewState'
import { pianoMode } from './mode'

export function currentMode() {
  return pianoMode(!!useStore.getState().midi, usePractice.getState(), useReview.getState().open)
}

import type { ProgressHand, ProgressPassage } from '../../practice/progressByHand'
import { t } from '../../utils/i18n'

export const rangeText = (from: number, to: number) => (from === to ? t`Bar ${from}` : t`Bars ${from}–${to}`)
export const handText = (hand: ProgressHand) =>
  hand === 'L' ? t`Left hand` : hand === 'R' ? t`Right hand` : hand === 'B' ? t`Both hands` : t`Hand unknown`
export const modeText = (wait: boolean) => (wait ? t`Wait` : t`Continuous`)
export const passageText = (passage: ProgressPassage) => {
  const range = rangeText(passage.fromBar, passage.toBar)
  if (passage.kind === 'song') return t`Full song`
  if (passage.kind === 'loop') return t`Loop · ${range}`
  if (passage.kind === 'section') return t`Section · ${range}`
  return t`Earlier takes · passage unknown`
}

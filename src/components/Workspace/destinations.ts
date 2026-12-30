import { House, Library, Piano, GraduationCap, Dumbbell, ChartNoAxesColumn, SlidersHorizontal } from 'lucide-react'
import { t } from '../../utils/i18n'

export function destinations() {
  return [
    ['today', t`Home`, House],
    ['learn', t`Library`, Library],
    ['play', t`Play`, Piano],
    ['practise', t`Practice`, GraduationCap],
    ['exercises', t`Exercises`, Dumbbell],
    ['progress', t`Progress`, ChartNoAxesColumn],
    ['studio', t`Studio`, SlidersHorizontal],
  ] as const
}

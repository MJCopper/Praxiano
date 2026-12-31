import { useCourse } from '../../store/curriculum'
import { usePracticing } from '../../piano/usePianoTransport'
import { useTraining } from '../../practice/training'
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

export function useDestination() {
  const browsing = useTraining(s => s.open)
  const practice = usePracticing()
  const page = useCourse(s => s.page)
  const tool = useCourse(s => s.tool)
  if (!browsing) return practice ? 'practise' : 'play'
  return tool ? 'studio' : page === 'practice' ? 'learn' : page
}

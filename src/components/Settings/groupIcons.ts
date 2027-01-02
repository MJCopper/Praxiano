import { Cloud, RotateCcw, Wrench, Volume2, Music, BookOpen, Music2, Columns3, KeyboardMusic, MidiPort, type LucideIcon } from 'lucide-react'
import type { SettingsGroupId } from '../../types'

// Same icons the drawer's group headings have always used
export const GROUP_ICONS: Record<SettingsGroupId, LucideIcon> = {
  sync:Cloud, 'audio': Volume2, 'playback-editing': Music, 'practice': BookOpen,
  'notation': Music2, 'keyboard': KeyboardMusic, 'piano-roll': Columns3, 'midi': MidiPort, 'advanced': RotateCcw, 'devtools': Wrench,
}

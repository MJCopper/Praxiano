import { pause } from '../../hooks/usePlayback'
import { useCourse, type Page } from '../../store/curriculum'
import { closeTraining, useTraining } from '../../practice/training'
import {
  leavePractice,
  enterPractice,
  usePractice,
  tryInPractice,
  speedPercent,
  setSpeedPercent,
} from '../../practice/practiceMode'
import { useStore } from '../../store'
import { cancelCountIn } from '../../utils/countInRunner'

export type Destination = Page | 'player' | 'play' | 'practise'
type Location = { page: Page; selected: string; tool: string; activeBar: number }
const trail: Location[] = []
// A session visit holds only lightweight practice state, never a MIDI buffer.
// Opening another file or explicitly starting a new activity invalidates it.
function snapshot() {
  const p = usePractice.getState()
  const s = useStore.getState()
  if (!p.active || !p.songReady || !s.midi) return
  const { lesson, way, hand, guidedHand, view, waitOn, level, hearMine, ramp, autoAdvance } = p
  const { currentTime, loopRegionEnabled, loopRegionActive, loopStart, loopEnd } = s
  return {
    path: s.midi._filePath,
    key: s.songKey,
    speed: speedPercent(),
    trial: p.trial,
    practice: { lesson, way, hand, guidedHand, view, waitOn, level, hearMine, ramp, autoAdvance },
    player: { currentTime, loopRegionEnabled, loopRegionActive, loopStart, loopEnd },
  }
}
let suspended: ReturnType<typeof snapshot>
export function showPlayer(restore = true) {
  const saved = suspended
  suspended = undefined
  trail.length = 0
  const open = useTraining.getState().open
  closeTraining()
  const s = useStore.getState()
  if (
    !open ||
    !restore ||
    !saved ||
    !s.midi ||
    s.midi._filePath !== saved.path ||
    s.songKey !== saved.key ||
    usePractice.getState().active
  )
    return
  if (!tryInPractice() || usePractice.getState().trial !== saved.trial) return
  usePractice.setState(saved.practice)
  setSpeedPercent(saved.speed)
  useStore.setState(saved.player)
}

export function visit(page: Destination, tool = '', root = false) {
  if (page === 'play') {
    showPlayer(false)
    if (usePractice.getState().active) leavePractice()
    return
  }
  if (page === 'practise') {
    const s = useStore.getState()
    if (!s.practiceModeEnabled) return s.openSettingsWindow('practice')
    if (s.noteEditorActive) return
    showPlayer()
    if (usePractice.getState().active) return
    if (s.countIn) cancelCountIn()
    // A song can become a trial. With no song or queue, show the picker and Library link.
    if (s.midi) tryInPractice()
    else enterPractice(true)
    return
  }
  if (page === 'player') {
    showPlayer()
    return
  }
  const previous = useCourse.getState()
  const fresh = !useTraining.getState().open
  if (fresh || root) trail.length = 0
  else if (previous.page !== page || previous.tool !== tool) {
    trail.push({
      page: previous.page,
      selected: previous.selected,
      tool: previous.tool,
      activeBar: previous.activeBar,
    })
    if (trail.length > 16) trail.shift()
  }
  if (fresh) {
    const s = useStore.getState()
    if (s.countIn) cancelCountIn()
    if (s.playbackState === 'playing' || usePractice.getState().active) pause()
    suspended = snapshot()
    if (usePractice.getState().active) leavePractice()
    s.setChordExplorerOpen(false)
    s.setScaleExplorerOpen(false)
    s.setSettingsPanelOpen(false)
    s.setMixerOpen(false)
  }
  useCourse.setState({ page, tool, drillBar: 0 })
  useTraining.setState({ open: true, started: false, calibrating: false })
}
export function goBack() {
  const { started, calibrating } = useTraining.getState()
  if (calibrating) return useTraining.setState({ calibrating: false })
  if (started) return useTraining.setState({ started: false })
  const { page, tool, drillBar } = useCourse.getState()
  if (drillBar) {
    useCourse.setState({ drillBar: 0 })
    return
  }
  if (tool) {
    useCourse.setState({ tool: '' })
    if (trail.at(-1)?.page === page) trail.pop()
    return
  }
  if (page === 'practice' && !trail.length) {
    useCourse.setState({ page: 'learn' })
    return
  }
  // Returning to the list by changing a filter already dismissed the inspector.
  if (page === 'learn' && trail.at(-1)?.page === 'learn' && !trail.at(-1)?.tool) trail.pop()
  const last = trail.pop()
  if (last) useCourse.setState(last)
  else visit('player')
}

export function shortcut(key: string): Destination | undefined {
  return (
    {
      '1': 'today',
      '2': 'learn',
      '3': 'play',
      '4': 'practise',
      '5': 'exercises',
      '6': 'progress',
      '7': 'studio',
    } as Record<string, Destination>
  )[key]
}

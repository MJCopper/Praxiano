import { PianoEngine } from '../../piano/PianoEngine'
import { useCourse, type Page } from '../../store/curriculum'
import { closeTraining, useTraining } from '../../practice/training'
import { useStore } from '../../store'

export type Destination = Page | 'player' | 'play' | 'practise'
type Location = { page: Page; selected: string; tool: string; activeBar: number }
const trail: Location[] = []
let suspended: ReturnType<typeof PianoEngine.suspend>
export function showPlayer(restore = true) {
  const saved = suspended
  suspended = undefined
  const open = useTraining.getState().open
  closeTraining()
  if (open && restore && saved) PianoEngine.restore(saved)
}

function suspendPlayer() {
  const s = useStore.getState()
  suspended = PianoEngine.suspend()
  s.setChordExplorerOpen(false)
  s.setScaleExplorerOpen(false)
  s.setSettingsPanelOpen(false)
  s.setMixerOpen(false)
}

export function visit(page: Destination, tool = '', root = false) {
  if (page === 'play') {
    showPlayer(false)
    PianoEngine.playMode()
    return
  }
  if (page === 'practise') {
    const s = useStore.getState()
    if (!s.practiceModeEnabled) return s.openSettingsWindow('practice')
    if (s.noteEditorActive) return
    showPlayer()
    PianoEngine.practice()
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
  if (fresh) suspendPlayer()
  useCourse.setState({ page, tool, drillBar: 0 })
  useTraining.setState({ open: true, started: false, calibrating: false })
}
export function goBack() {
  const { open, started, calibrating } = useTraining.getState()
  if (!open) {
    if (PianoEngine.current().name === 'practice') return PianoEngine.playMode()
    // The course store keeps the last page, selection and filters while playing.
    // Reopen it without pushing a new visit or discarding its existing trail.
    suspendPlayer()
    useTraining.setState({ open: true, started: false, calibrating: false })
    return
  }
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

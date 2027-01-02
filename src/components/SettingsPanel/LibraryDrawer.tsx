import { X } from 'lucide-react'
import { useEffect, useRef, type ReactNode } from 'react'
import { useStore } from '../../store'
import { scan, changeBlock, useCourse } from '../../store/curriculum'
import { t } from '../../utils/i18n'
import { Course } from '../Training/Course'
import { exerciseLabels } from '../Training/exerciseLabels'
import { QueuePanel } from '../Transport/QueueButton'
import { libraryBack, openLibrary, visit } from '../Workspace/navigation'
import { phoneLibrary } from '../../utils/libraryWidth'
import { dismissTimer } from '../Training/RoutineTimer'
import './libraryDrawer.css'

export function replaceRoutineSong(path: string) {
  const { replacement, items } = useCourse.getState()
  if (!replacement) return false
  const item = items.find(i => i.path === path)
  if (!item) {
    alert(t`This song is still being checked. Try again shortly.`)
    return true
  }
  dismissTimer()
  void changeBlock(replacement, { path, songId: item.id, revision: item.analysis?.revision,
    exercise: undefined, bar: undefined, left: undefined, status: undefined }, false)
  useCourse.setState({ replacement: '' })
  useStore.getState().setSettingsPanelOpen(false)
  return true
}

function FileIndex() {
  const files = useStore(s => s.libraryFiles)
  const plans = useStore(s => s.handPlans)
  const rules = useCourse(s => s.rules)
  const retry = useCourse(s => s.retryScan)
  const previous = useRef(retry)
  useEffect(() => {
    const force = previous.current !== retry
    previous.current = retry
    return scan(files, force)
  }, [files, plans, retry, rules.accuracy, rules.speed, rules.passes])
  return null
}

export function LibraryDrawer({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  const view = useCourse(s => s.libraryView)
  const replacing = useCourse(s => !!s.replacement)
  const count = useStore(s => s.queue.paths.length)
  const ref = useRef<HTMLDivElement>(null)
  return <>
    <div role="group" aria-label={t`Library views`} className="library-views">
      {view === 'details' ? (
        <button className="library-return" onClick={libraryBack}>‹ {t`Back`}</button>
      ) : replacing ? <>
        <span>{t`Pick a replacement file`}</span>
        <button onClick={libraryBack}>{t`Cancel`}</button>
      </> : <>
        <button data-ui="tab-library" aria-pressed={view === 'files'} onClick={() => openLibrary('files')}>{t`Files`}</button>
        <button aria-pressed={view === 'queue'} onClick={() => openLibrary('queue')}>{t`Queue`} ({count})</button>
      </>}
      <button className="drawer-close" aria-label={t`Close Library`} data-hint={t`Close Library`} onClick={onClose}>
        <X size={18} aria-hidden="true" />
      </button>
    </div>
    <div className="library-content">
      {view === 'files' ? <><FileIndex />{children}</> : view === 'queue' ?
        <QueuePanel embedded panelRef={ref} x={0} y={0} onClose={() => openLibrary()}
          beforeOpenSong={() => { if (phoneLibrary()) useStore.getState().setSettingsPanelOpen(false) }} /> :
        <section className="training-panel training-workspace library-catalogue" aria-label={t`Library`}>
          <Course drawer modes={exerciseLabels()} train={exercise => {
            useCourse.setState({ requestedExercise: exercise })
            visit('exercises')
          }} />
        </section>}
    </div>
  </>
}

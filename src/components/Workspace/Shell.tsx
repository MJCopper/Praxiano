import { SyncIndicator } from '../../sync/SyncPanel'
import { useSongEditor } from '../TrackPanel/TrackPanel'
import { Instruments } from './Instruments'
import { useTraining } from '../../practice/training'
import { usePractice } from '../../practice/practiceMode'
import { usePlayerNavBottom } from './playerNavBottom'
import { destinations } from './destinations'
import { useSheet } from '../Practice/SheetPanel'
import { lazy, Suspense, useState, useLayoutEffect, useRef } from 'react'
const ExportAudio = lazy(() => import('../ExportAudioDialog'))
import { studioTools, StudioSong, ToolAction, type StudioTool } from './StudioTools'
import {
  Ear, BookOpen,
  Settings,
  ArrowLeft,
  FileMusic,
  ListTree,
  AudioLines,
  FileAudio,
  Music,
  Piano,
  Music2,
  Pencil,
} from 'lucide-react'
import { useCourse } from '../../store/curriculum'
import { useStore } from '../../store'
import { t } from '../../utils/i18n'
import { isAndroidApp } from '../../platform/android/runtime'
import { patterns, type Exercise } from '../../practice/training'
import { Action, Card } from './Controls'
import { goBack, visit, showPlayer } from './navigation'

export function Navigation({ player = false }: { player?: boolean }) {
  const active = usePractice((s) => s.active)
  const page = useCourse((s) => s.page)
  const tool = useCourse((s) => s.tool)
  return (
    <nav className="training-nav ws-navigation app-no-drag" aria-label={t`Navigation`}>
      {player ? (
        <span />
      ) : (
        <Action aria-label={t`Back`} onClick={goBack}>
          <ArrowLeft size={18} />
        </Action>
      )}
      {destinations().map(([id, name, Icon], index) => (
        <Action
          key={id}
          aria-label={name}
          data-tour={
            player && id === 'practise'
              ? 'practice-button'
              : player && id === 'play'
                ? 'practice-exit'
                : undefined
          }
          aria-keyshortcuts={`Alt+${index + 1}${index ? ' F' + (index+1) : ''}`}
          title={isAndroidApp ? name : `${name} (${index ? 'F' + (index+1) + ' · ' : ''}Alt+${index + 1})`}
          aria-current={
            (player
              ? active
                ? 'practise'
                : 'play'
              : tool
                ? 'studio'
                : page === 'practice'
                  ? 'learn'
                  : page) === id
              ? 'page'
              : undefined
          }
          onClick={() => visit(id)}
        >
          <Icon size={18} />
          <span>{name}</span>
        </Action>
      ))}
      <Action
        aria-label={t`Settings`}
        aria-keyshortcuts="F8 Control+," title={isAndroidApp ? t`Settings` : t`Settings (F8 · Ctrl+,)`}
        onClick={() => useStore.getState().openSettingsWindow()}
      >
        <Settings size={18} />
      </Action>
      <SyncIndicator />
    </nav>
  )
}

export function PlayerNavigation({
  body,
  captionInset = 0,
}: {
  body?: React.RefObject<HTMLDivElement | null>
  captionInset?: number
}) {
  const host = useRef<HTMLDivElement>(null)
  const browsing = useTraining((s) => s.open)
  useLayoutEffect(() => {
    const bar = host.current
    if (!bar) return
    const content = body?.current
    // Practice overlays still need to clear the transport below the navigation.
    const update = () =>
      usePlayerNavBottom.setState(
        bar.offsetHeight
          ? Math.ceil(content ? content.getBoundingClientRect().top : bar.getBoundingClientRect().bottom)
          : 0,
      )
    const observer = new ResizeObserver(update)
    observer.observe(bar)
    if (content) observer.observe(content)
    window.addEventListener('resize', update)
    update()
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', update)
      usePlayerNavBottom.setState(0)
    }
  }, [body])
  return (
    <div
      ref={host}
      className="training-workspace ws-player-nav app-drag-region"
      style={{ paddingRight: Math.max(8, captionInset) }}
    >
      <Navigation player={!browsing} />
    </div>
  )
}

export function Studio() {
  const openEditor = useSongEditor()
  const notesEnabled = useStore(s => s.noteEditorEnabled)
  const midi = useStore((s) => s.midi)
  const audio = useStore((s) => s.exportAudioEnabled)
  const [exporting, exportAudio] = useState(false)
  const [notice, report] = useState('')
  const raw = midi?._origRaw ?? midi?._unmovedRaw ?? midi?._raw
  async function saveCopy() {
    if (!midi || !raw) return
    try {
      const name = midi.fileName.replace(/\.[^.]+$/, '') + ' - ' + Date.now() + '.mid'
      const result = await window.electronAPI.saveExport(
        '',
        useStore.getState().libraryFolder,
        name,
        new Uint8Array(raw),
      )
      report(result)
    } catch {
      report(t`Could not save the file.`)
    }
  }
  const tools = studioTools()
  function tool(id: StudioTool) {
    return <ToolAction {...tools[id]} run={() => visit('studio', id)} />
  }
  function launch(action: () => void) {
    showPlayer(false)
    action()
  }
  const s = useStore.getState()
  return (
    <div className="ws-studio">
      <StudioSong />
      <Instruments />
      <div className="ws-grid">
        <Card title={t`Create and import`}>
          {tool('record')}
          {tool('audio')}
          {!isAndroidApp && tool('bank')}
        </Card>
        <Card title={t`Arrange and edit`}>
          {tool('arrange')}
          {tool('letters')}
          {!isAndroidApp && (
            <>
              <ToolAction
                icon={Pencil}
                label={t`Playback editor`}
                disabled={!midi}
                run={() => openEditor('playback', () => showPlayer(false))}
              />
              {notesEnabled && <ToolAction
                icon={AudioLines}
                label={t`MIDI note editor`}
                disabled={!midi}
                run={() => openEditor('notes', () => showPlayer(false))}
              />}
              <ToolAction
                icon={ListTree}
                label={t`Tracks`}
                disabled={!midi}
                run={() => launch(() => s.setTrackPanelOpen(true))}
              />
            </>
          )}
        </Card>
        <Card title={t`Explore`}>
          {tool('tutorial')}
          {!isAndroidApp && (
            <>
              <ToolAction
                icon={Music}
                label={t`Chord explorer`}
                run={() => launch(() => s.setChordExplorerOpen(true))}
              />
              <ToolAction
                icon={Piano}
                label={t`Scale explorer`}
                run={() => launch(() => s.setScaleExplorerOpen(true))}
              />
            </>
          )}
        </Card>
        <Card title={t`Export`}>
          <ToolAction icon={FileMusic} label={t`Save MIDI copy`} disabled={!raw} run={saveCopy} />
          {!isAndroidApp && audio && (
            <ToolAction
              icon={FileAudio}
              label={t`Export audio`}
              disabled={!midi?._filePath}
              run={() => exportAudio(true)}
            />
          )}
          {tool('video')}
          <ToolAction
            icon={Music2}
            label={t`Sheet music and printing`}
            disabled={!midi}
            run={() => launch(() => useSheet.setState({ open: true }))}
          />
          {notice && <small role="status">{notice}</small>}
        </Card>
      </div>
      {exporting && midi?._filePath && (
        <Suspense fallback={null}>
          <ExportAudio
            path={midi._filePath}
            name={midi.fileName.replace(/\.[^.]+$/, '')}
            onClose={() => exportAudio(false)}
          />
        </Suspense>
      )}
    </div>
  )
}

export function Skills({
  modes,
  choose,
}: {
  modes: Record<Exercise, string>
  choose: (value: Exercise) => void
}) {
  const [history, showHistory] = useState<Record<string, { total: number; clean: number }>>({})
  useLayoutEffect(() => {
    let live = true
    void window.electronAPI
      ?.practiceDashboard?.()
      ?.then((data) => {
        if (!live || !data) return
        const next: typeof history = Object.create(null)
        for (const run of data.attempts) {
          if (!Object.hasOwn(modes, run.exercise)) continue
          const counts = (next[run.exercise] ??= { total: 0, clean: 0 })
          counts.total++
          if (run.clean) counts.clean++
        }
        showHistory(next)
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [])
  const hints: Partial<Record<Exercise,string>> = {
    independence:t`Hold one key while moving the other fingers.`,
    rhythm:t`Tap the rhythm in time with the beat.`,
    lanes:t`Play the falling notes at the strike line.`,
    treble:t`Read pitches on the treble staff.`, bass:t`Read pitches on the bass staff.`,
    grand:t`Read both clefs together.`, playTriad:t`Build the requested three-note chord.`,
    progression:t`Move smoothly between chord shapes.`,
    pitch:t`Find the note you hear on the keyboard.`, interval:t`Reproduce the distance between two notes.`,
    nameInterval:t`Identify the interval by ear.`, quality:t`Recognise the chord quality.`,
    inversion:t`Listen for the lowest chord tone.`, memory:t`Listen and play back the sequence.`,
  }
  const groups: [string, string, Exercise[]][] = [
    [
      t`Playing`,
      t`Build finger independence, timing and reading fluency.`,
      ['independence', 'rhythm', 'lanes', 'treble', 'bass', 'grand'],
    ],
    [
      t`Theory`,
      t`Play chord shapes, progressions, scales and arpeggios.`,
      ['playTriad', 'progression', ...(Object.keys(patterns) as Exercise[])],
    ],
    [
      t`Listening`,
      t`Recognise pitches, intervals and chords by ear.`,
      ['pitch', 'interval', 'nameInterval', 'quality', 'inversion', 'memory'],
    ],
  ]
  return (
    <div className="ws-grid pf-skills">
      {groups.map(([name, description, list], group) => (
        <Card key={name} title={name}>
          <small>{description}</small>
          {list.map((key) => (
            <Action key={key} onClick={() => choose(key)}>
              <strong>{group === 0 ? <Piano/> : group === 1 ? <BookOpen/> : <Ear/>}{modes[key]}</strong>
              <span>{hints[key] ?? t`Play the pattern from the indicated root note.`}</span>
              <small>
                {['treble', 'bass', 'pitch', 'rhythm', 'major', 'playTriad'].includes(key)
                  ? t`Foundation`
                  : [
                        'grand',
                        'independence',
                        'inversion',
                        'progression',
                        'diminishedSeventh',
                        'melodicMinor',
                      ].includes(key)
                    ? t`Advanced`
                    : t`Intermediate`}
              </small>
              {history[key] && (
                <small>
                  {t`Recent clean attempts`} {history[key].clean}/{history[key].total}
                </small>
              )}
            </Action>
          ))}
        </Card>
      ))}
      <Card title={t`Library`}>
        {['Finger Exercises', 'Clementi Piano Method'].map((category) => (
          <Action
            key={category}
            onClick={() => {
              useCourse.setState({
                category,
                folder: '',
                tag: '',
                search: '',
                level: '',
                hands: '',
                status: '',
                fit: false,
                stars: false,
                offset: 0,
              })
              visit('learn')
            }}
          >
            {category}
          </Action>
        ))}
      </Card>
    </div>
  )
}

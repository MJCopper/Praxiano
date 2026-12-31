import KeyboardControls from '../Keyboard/KeyboardControls'
import { isTapCapturing, registerTap, cancelTap } from '../../utils/tapTempoSession'
import { subscribeConfirm } from '../../utils/confirmController'
import { useSongEditor } from '../TrackPanel/TrackPanel'
import { setFullscreen, useFullscreen } from './fullscreen'
import { showQuickPractice } from './CoachSlot'
import { isAndroidApp } from '../../platform/android/runtime'
import { toggleSession } from '../Practice/SessionPanel'
import { QueueButton } from '../Transport/QueueButton'
import { outputLabel } from '../../audio/outputLabel'
import { useMidiSettings } from '../../store/midiSettings'
import { usePianoHands, usePianoSpeed, usePracticing } from '../../piano/usePianoTransport'
import { waitSelected } from '../../piano/mode'
import './universalMenu.css'
import PlaybackControls, { MasterVolume } from '../Transport/PlaybackControls'
import { editLessonFromPractice, fixHandsFromPractice, setTrialCard } from '../../practice/practiceMode'
import { PlayerActions } from './PlayerActions'
import { SyncIndicator } from '../../sync/SyncPanel'
import { destinations, useDestination } from './destinations'
import { ViewPicker, usePlayerView } from './ViewPicker'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Library, Menu, Settings, X, ListMusic, Pencil, GraduationCap, UserRound, ChevronRight, Piano, AudioLines, PanelsTopLeft, Play, FileMusic } from 'lucide-react'
import { useStore } from '../../store'
import { usePractice } from '../../practice/practiceMode'
import { PianoEngine } from '../../piano/PianoEngine'
import { useTraining } from '../../practice/training'
import { t } from '../../utils/i18n'
import { Action, IconAction } from './Controls'
import { visit } from './navigation'
import { usePlayerMenuSlot, usePlayerNavBottom } from './playerNavBottom'

type MenuProps = { closePanel?: () => void; openMixer?: () => void; browsing?: boolean }

const pages = {
  playback: [t`Playback Controls`, Play],
  view: [t`View`, PanelsTopLeft],
  song: [t`Song tools`, FileMusic],
  audio: [t`Audio & MIDI`, AudioLines],
  keyboard: [t`Keyboard`, Piano],
} as const
type Page = keyof typeof pages

export function PlayerMenu(props: MenuProps) {
  const training = useTraining(s => s.open)
  return training === !!props.browsing ? <MenuTrigger {...props} /> : null
}

function MenuTrigger({ closePanel, openMixer, browsing = false }: MenuProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const active = usePracticing()
  const [visible, show] = useState(false)
  const full = usePlayerNavBottom(bottom => bottom > 0)
  const label = t`Menu`
  const slot = usePlayerMenuSlot()
  const trigger = (
    <IconAction label={label} hint={visible ? t`Close menu` : t`Open menu`} aria-label={label} aria-haspopup="dialog" aria-expanded={visible}
      data-player-menu data-tour="player-menu" onClick={e => {
        closePanel?.()
        const el = dialog.current!
        el.style.setProperty('--menu-top', e.currentTarget.getBoundingClientRect().bottom + 4 + 'px')
        show(true)
        el.showModal()
      }}>
      <Menu size={19} data-tour={full || browsing ? undefined : active ? 'practice-exit' : 'practice-button'} />
    </IconAction>
  )
  return <>
    {full && slot && !browsing ? createPortal(trigger, slot) : trigger}
    {createPortal(<dialog className="ws-player-menu app-no-drag" ref={dialog} aria-label={label}
      onClose={() => show(false)}
      onClick={e => {
        if (e.target !== e.currentTarget) return
        const r = e.currentTarget.getBoundingClientRect()
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) e.currentTarget.close()
      }}
      onKeyDown={e => {
        e.stopPropagation()
        if (e.key === ' ' && isTapCapturing()) {
          e.preventDefault()
          if (!e.repeat) registerTap()
        }
      }}>
      {visible && <MenuContent dialog={dialog.current!} browsing={browsing} full={full} openMixer={openMixer} />}
    </dialog>, document.body)}
  </>
}

function MenuContent({ dialog, browsing, full, openMixer }: MenuProps & {
  dialog: HTMLDialogElement; browsing: boolean; full: boolean
}) {
  const fullscreen = useFullscreen(s => s.active)
  const current = useDestination()
  const links = destinations()
  const file = useStore(s => s.midi?.fileName)
  const [page, setPage] = useState<Page | null>(null)
  const body = useRef<HTMLDivElement>(null)
  const previous = useRef<{ page: Page; scroll: number; pane: number } | null>(null)
  const close = () => dialog.close()
  function enter(next: Page) {
    const panel = body.current!
    const pane = panel.querySelector<HTMLElement>('.ws-menu-content')!
    previous.current = { page: next, scroll: panel.scrollTop, pane: pane.scrollTop }
    setPage(next)
  }
  useLayoutEffect(() => {
    const panel = body.current!
    const saved = previous.current
    panel.scrollTop = !page && saved ? saved.scroll : 0
    const target = !page && saved ? panel.querySelector<HTMLElement>('[data-menu-page="' + saved.page + '"]') : null
    if (saved && !page) panel.querySelector<HTMLElement>('.ws-menu-content')!.scrollTop = saved.pane
    const focus = target ?? dialog.querySelector<HTMLElement>('[data-menu-close]')
    focus?.focus({ preventScroll: true })
    target?.scrollIntoView({ block: 'nearest' })
  }, [dialog, page])
  // Some WebViews shrink only the visual viewport when the soft keyboard opens.
  useLayoutEffect(() => {
    const viewport = window.visualViewport
    if (!viewport) return
    const resize = () => {
      const obscured = Math.max(0, window.innerHeight - viewport.height)
      dialog.style.setProperty('--menu-obscured', obscured + 'px')
      dialog.style.setProperty('--menu-offset', viewport.offsetTop + 'px')
      if (obscured && document.activeElement instanceof HTMLInputElement && dialog.contains(document.activeElement))
        document.activeElement.scrollIntoView({ block: 'nearest' })
    }
    resize()
    viewport.addEventListener('resize', resize)
    viewport.addEventListener('scroll', resize)
    return () => {
      viewport.removeEventListener('resize', resize)
      viewport.removeEventListener('scroll', resize)
    }
  }, [dialog])
  useEffect(() => {
    function cancel(e: Event) {
      const playlist = dialog.querySelector<HTMLButtonElement>('[data-close-playlist]')
      const popup = dialog.querySelector<HTMLButtonElement>('[aria-haspopup="menu"][aria-expanded="true"]')
      if (playlist) { e.preventDefault(); playlist.click() }
      else if (popup) { e.preventDefault(); popup.click(); popup.focus() }
      else if (useStore.getState().tapSession) { e.preventDefault(); cancelTap() }
      else if (page) { e.preventDefault(); setPage(null) }
    }
    dialog.addEventListener('cancel', cancel)
    const confirm = subscribeConfirm(state => { if (state) dialog.close() })
    const settings = useStore.subscribe((s, prev) => {
      if (s.settingsWindowOpen && !prev.settingsWindowOpen) dialog.close()
    })
    return () => { dialog.removeEventListener('cancel', cancel); confirm(); settings() }
  }, [dialog, page])
  const title = page ? pages[page][0] : browsing
    ? links.find(([id]) => id === current)?.[1] : file || (current === 'practise' ? t`Practice` : t`Free play`)
  const settings = <Action aria-keyshortcuts="F8 Control+," onClick={() => {
    close()
    useStore.getState().openSettingsWindow()
  }}><Settings size={18} />{t`Settings`}</Action>
  return <>
    <header>
      <strong data-hint={title} aria-live="polite">{title}</strong>
      <Action data-menu-close aria-label={t`Close`} data-hint={t`Close`} onClick={close}><X size={20} /></Action>
    </header>
    <div ref={body} className="ws-player-menu-body" data-detail={page || undefined} data-compact={!full || undefined}>
      {!full && <div className="ws-menu-navigation" role="group" aria-label={t`Navigation`}>
        {links.map(([id, text, Icon]) =>
          <Action key={id} aria-current={id === current ? 'page' : undefined} onClick={() => {
            close()
            visit(id)
          }}><Icon size={18} />{text}</Action>)}
        {settings}
      </div>}
      <section key={page ?? 'root'} className="ws-menu-content" aria-label={title}>
        {!page && <>
          {full && settings}
          {fullscreen && !browsing && !openMixer && <Action onClick={() => {
            close()
            useStore.getState().setSettingsPanelOpen(true)
          }}><Library size={18} />{t`Library panel`}</Action>}
          <RootActions enter={enter} screen={current} close={close} />
          <SyncIndicator />
        </>}
        {page === 'playback' && <PlaybackControls menu close={close} />}
        {page === 'view' && <ViewPicker close={close} />}
        {page === 'song' && <MenuTools close={close} openMixer={openMixer} />}
        {page === 'audio' && <>
          <div className="player-playback"><MasterVolume /></div>
          <PlayerActions close={close} openMixer={openMixer} browsing={browsing} />
        </>}
        {page === 'keyboard' && <KeyboardControls mobile={isAndroidApp} dismiss={close} />}
      </section>
    </div>
  </>
}

type EnterPage = (page: Page) => void

function MenuRow({ id, value, enter }: { id: Page; value?: string; enter: EnterPage }) {
  const [name, Icon] = pages[id]
  return <Action aria-label={name} aria-description={value} data-menu-page={id} onClick={() => enter(id)}>
    <Icon size={19} />{name}
    {value && <small data-hint={value}>{value}</small>}
    <ChevronRight size={16} />
  </Action>
}

// Only mount the subscriptions needed by the current screen.
function PracticeActions({ close }: { close: () => void }) {
  const ready = usePractice(s => s.songReady)
  const waiting = usePractice(waitSelected)
  const spotlight = usePractice(s => s.way === 'perform')
  const guided = usePractice(s => !!s.lesson)
  const { hand } = usePianoHands()
  const handName = hand === 'L' ? t`Left` : hand === 'R' ? t`Right` : t`Both`
  const status = guided ? t`Guided` : spotlight ? t`Spotlight` : handName + ' · ' + (waiting ? t`Wait` : t`Play along`)
  return <>
    <Action disabled={!ready} aria-label={t`Practice Controls`} aria-description={status} onClick={() => { close(); showQuickPractice(true) }}>
      <GraduationCap size={19} />{t`Practice Controls`}<small>{status}</small>
    </Action>
    <Action disabled={!ready} onClick={() => { close(); toggleSession() }}><UserRound size={19} />{t`Practice Review`}</Action>
  </>
}

function SongActions({ enter }: { enter: EnterPage }) {
  const speed = usePianoSpeed()
  const { current, views } = usePlayerView()
  return <>
    <MenuRow id="playback" value={speed + '%'} enter={enter} />
    <MenuRow id="view" value={views[current].name} enter={enter} />
    <MenuRow id="song" enter={enter} />
  </>
}

function RootActions({ enter, screen, close }: { enter: EnterPage; screen: ReturnType<typeof useDestination>; close: () => void }) {
  const player = screen === 'play' || screen === 'practise'
  const song = useStore(s => player && !!s.midi)
  const free = screen === 'play' && !song
  const keyboardFirst = free || screen === 'exercises'
  const queue = useStore(s => free && (s.queueEnabled || s.queue.paths.length > 0))
  const size = useStore(s => s.keyboardSize)
  const engine = useStore(s => s.audioEngine)
  const vst = useMidiSettings(s => s.vstMode)
  const keyboard = <MenuRow id="keyboard" value={t`${size} keys`} enter={enter} />
  const output = engine === 'samples' ? t`SoundFont Standard` :
    engine === 'native' ? t`SoundFont Low Latency` : outputLabel(engine, vst)
  const metronome = player && !song && <MenuRow id="playback" value={t`Metronome`} enter={enter} />
  return <>
    {screen === 'practise' && <PracticeActions close={close} />}
    {song && <SongActions enter={enter} />}
    {!free && metronome}
    {keyboardFirst && keyboard}
    <MenuRow id="audio" value={output} enter={enter} />
    {!keyboardFirst && keyboard}
    {free && metronome}
    {queue && <QueueButton beforeOpenSong={close} />}
  </>
}

function MenuTools({ close, openMixer }: { close: () => void; openMixer?: () => void }) {
  const practice = usePracticing()
  const [message, error] = useState('')
  function toggleGuided() {
    const result = PianoEngine.toggleGuided()
    if (result === 'prepare') return error(t`Prepare the piano parts in the lesson arranger before starting guided learning.`)
    if (result === 'unavailable') return error(t`Unable to start this lesson.`)
    close()
  }
  const ready = usePractice(s => s.songReady)
  const trial = usePractice(s => s.trial)
  const song = useStore(s => !!s.midi)
  const queue = useStore(s => s.queueEnabled || s.queue.paths.length > 0)
  const notes = useStore(s => s.noteEditorEnabled)
  const editing = useStore(s => s.noteEditorActive)
  const edit = useSongEditor()
  function launch(action: () => void) {
    close()
    action()
  }
  return <div className="ws-menu-grid" role="group" aria-label={t`Song tools`}>
    {song && !openMixer && <Action onClick={() => launch(() => {
      useStore.getState().setTrackPanelOpen(true)
    })}><ListMusic size={17} />{t`Tracks`}</Action>}
    {(queue || practice) && <QueueButton beforeOpenSong={close} />}
    {practice && trial && <Action onClick={() => launch(() => setTrialCard(true))}>{t`Not a lesson`}</Action>}
    {!practice && <Action onClick={toggleGuided}><GraduationCap size={17} />{t`Guided practice`}</Action>}
    {message && <p role="alert">{message}</p>}
    {song && !isAndroidApp && !editing && (practice ?
      <Action disabled={!ready} onClick={() => launch(() => {
        setFullscreen(false)
        if (!editLessonFromPractice()) fixHandsFromPractice()
      })}><Pencil size={17} />{t`Edit lesson`}</Action> :
      <>
        <Action onClick={() => launch(() => edit('playback'))}><Pencil size={17} />{t`Playback editor`}</Action>
        {notes && <Action onClick={() => launch(() => edit('notes', () => setFullscreen(false)))}>
          <Pencil size={17} />{t`MIDI note editor`}</Action>}
      </>
    )}
  </div>
}

import { InfoStrip } from './MusicalInfo'
import { useFullscreen } from './fullscreen'
import { useLayoutChoice } from './pianoLayout'
import { SongPosition } from './SongPosition'
import { OctavePrompt } from '../Practice/RangeControl'
import { createPortal } from 'react-dom'
import { KeyboardOutlet } from '../Keyboard/KeyboardOutlet'
import { memo, useRef, useState } from 'react'
import type { MobileUi } from '../../App'
import type { KeyboardMode } from '../../types'
import { useStore } from '../../store'
import { workspaceLayout } from '../../piano/workspace'
import { useTraining } from '../../practice/training'
import { useWorkspaceView } from './playerViews'
import { usePianoMode } from '../../piano/usePianoTransport'
import { ReferenceView } from './ReferenceView'
import { PracticeFeedback, PracticeStats } from '../Practice/PracticeFeedback'
import { MicrophoneSession } from '../Practice/Microphone'
import { SheetPanel, useSheet } from '../Practice/SheetPanel'
import ScoreView from '../Practice/ScoreView'
import PianoRoll from '../PianoRoll/PianoRoll'
import Keyboard from '../Keyboard/Keyboard'
import EmptyState from '../EmptyState'
import SmallKeyboardSpace from '../Keyboard/SmallKeyboardSpace'
import { HandGuide } from '../Practice/HandGuide'
import { TrainingPanel } from '../Training/Training'
import { CountInOverlay } from '../CountInOverlay'

// Keep the renderer and keyboard in fixed React slots across every mode.
export const PianoWorkspace = memo(function PianoWorkspace({ mobile, keyboardMode, keyboardHost, showPosition }: {
  showPosition: boolean
  mobile?: MobileUi
  keyboardMode: KeyboardMode
  keyboardHost: HTMLDivElement
}) {
  const [chordSlot, setChordSlot] = useState<HTMLDivElement | null>(null)
  const layout = useLayoutChoice()
  const showInfo = useFullscreen(s => !s.active || s.options.info)
  const mode = usePianoMode()
  const practicing = mode.name === 'practice'
  const marker = useRef<HTMLDivElement>(null)
  const trainingOpen = useTraining(s => s.open)
  const midi = useStore(s => !!s.midi)
  const editing = useStore(s => s.noteEditorActive)
  const { current, compact } = useWorkspaceView()
  const divideSheet = useSheet(s => s.open && s.split && !compact)
  const sheetHeight = useSheet(s => divideSheet ? s.height : 0)
  const { pdf, sheetOnly, reference, scoreView, splitView, surface } =
    workspaceLayout(mode, current, midi, editing, trainingOpen, divideSheet)
  const info = layout.info === 'practice' && !practicing ? 'none' : layout.info
  const overlay = showInfo && !trainingOpen && !editing && !sheetOnly && surface !== 'overlay'
    && (info !== 'none' || layout.staff)
  return (
    <div data-mobile-view={mobile ? (scoreView ? 'score' : splitView ? 'split' : 'roll') : undefined} style={{ display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0, overflow: 'hidden', position: 'relative' }}>
      <div className="ws-playfield">
        <MicrophoneSession/>
        {practicing && !trainingOpen && !editing && <OctavePrompt />}
        {practicing && <PracticeFeedback pdf={pdf} />}
        {pdf && <div style={{flex:divideSheet?'0 0 '+sheetHeight+'%':1,minHeight:0,overflow:'hidden'}}><SheetPanel/></div>}
        {splitView ? <div data-score-area style={{ flex: 1, minHeight: 0, position: 'relative' }}><ScoreView practicing={practicing} split={splitView} /></div> : null}
        <div data-piano-roll-area style={{ flex: sheetOnly ? 0 : 1, minHeight: 0, position: 'relative', paddingTop: sheetOnly ? 0 : 6 }}>
          <PianoRoll surface={surface} marker={marker} />
          {surface === 'live' && <EmptyState marker={marker} />}
          {scoreView && <ScoreView practicing={practicing} split={splitView} />}
          {reference && <ReferenceView view={reference} />}
          <div className="pf-roll-info" hidden={trainingOpen || editing || surface === 'overlay'}>
            {showPosition && surface === 'song' && <SongPosition />}
            {practicing && surface === 'song' && !trainingOpen && !editing && <PracticeStats accuracyShown={overlay && info === 'practice'} />}
          </div>
          {overlay &&
            <div className="pf-musical-overlay">
              {info === 'chords' && !practicing && <div className="pf-chord" ref={setChordSlot} />}
              <InfoStrip info={info} staff={layout.staff} />
            </div>}
          <CountInOverlay />
          {mode.handGuide && !scoreView && <HandGuide />}
          {mobile && !sheetOnly && !trainingOpen && <mobile.OctaveControls />}
          <TrainingPanel />
        </div>
        {keyboardMode === 'floating' && <SmallKeyboardSpace />}
        <div data-training-dock className={mobile ? 'android-keyboard-dock' : undefined} style={mobile ? undefined : { display: 'contents' }}>
          {mobile && sheetOnly && <mobile.OctaveControls />}
          {keyboardMode === 'docked' && <KeyboardOutlet host={keyboardHost} />}
          {createPortal(<Keyboard chordSlot={chordSlot} />, keyboardHost)}
        </div>
      </div>
    </div>
  )
})

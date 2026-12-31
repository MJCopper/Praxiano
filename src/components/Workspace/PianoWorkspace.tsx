import { createPortal } from 'react-dom'
import { KeyboardOutlet } from '../Keyboard/KeyboardOutlet'
import { memo, useRef } from 'react'
import type { MobileUi } from '../../App'
import type { KeyboardMode } from '../../types'
import { useStore } from '../../store'
import { workspaceLayout } from '../../piano/workspace'
import { useTraining } from '../../practice/training'
import { useWorkspaceView } from './playerViews'
import { usePianoMode } from '../../piano/usePianoTransport'
import { ReferenceView } from './ReferenceView'
import { PracticeFeedback } from '../Practice/PracticeFeedback'
import { MicrophoneSession } from '../Practice/Microphone'
import { SheetPanel, useSheet } from '../Practice/SheetPanel'
import PracticeStrip from '../Practice/PracticeStrip'
import ScoreView from '../Practice/ScoreView'
import PianoRoll from '../PianoRoll/PianoRoll'
import Keyboard from '../Keyboard/Keyboard'
import KeyboardControls from '../Keyboard/KeyboardControls'
import EmptyState from '../EmptyState'
import SmallKeyboardSpace from '../Keyboard/SmallKeyboardSpace'
import { HandGuide } from '../Practice/HandGuide'
import { TrainingPanel } from '../Training/Training'
import { CountInOverlay } from '../CountInOverlay'

// Keep the renderer and keyboard in fixed React slots across every mode.
export const PianoWorkspace = memo(function PianoWorkspace({ mobile, compactBar, chordSlot, keyboardMode, keyboardHost }: {
  mobile?: MobileUi
  compactBar: boolean
  chordSlot: HTMLDivElement | null
  keyboardMode: KeyboardMode
  keyboardHost: HTMLDivElement
}) {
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
  return (
    <div data-mobile-view={mobile ? (scoreView ? 'score' : splitView ? 'split' : 'roll') : undefined} style={{ display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0, overflow: 'hidden', position: 'relative' }}>
      <div className="ws-playfield">
        <MicrophoneSession/>
        {practicing && <PracticeFeedback pdf={pdf} />}
        {pdf && <div style={{flex:divideSheet?'0 0 '+sheetHeight+'%':1,minHeight:0,overflow:'hidden'}}><SheetPanel/></div>}
        {splitView ? <div data-score-area style={{ flex: 1, minHeight: 0, position: 'relative' }}><ScoreView practicing={practicing} split={splitView} /></div> : null}
        <div data-piano-roll-area style={{ flex: sheetOnly ? 0 : 1, minHeight: 0, position: 'relative', paddingTop: sheetOnly ? 0 : 6 }}>
          <PianoRoll surface={surface} marker={marker} />
          {surface === 'live' && <EmptyState marker={marker} mobile={!!mobile} />}
          {scoreView && <ScoreView practicing={practicing} split={splitView} />}
          {reference && <ReferenceView view={reference} />}
          <CountInOverlay />
          {mode.handGuide && !scoreView && <HandGuide />}
          <TrainingPanel />
        </div>
        {keyboardMode === 'floating' && <SmallKeyboardSpace />}
        <div data-training-dock className={mobile ? 'android-keyboard-dock' : undefined} style={mobile ? undefined : { display: 'contents' }}>
          {practicing && !mobile && !compactBar && <PracticeStrip />}
          {mobile && <mobile.OctaveControls />}
          {keyboardMode === 'docked' && <KeyboardOutlet host={keyboardHost} />}
          {createPortal(<Keyboard chordSlot={keyboardMode === 'docked' && (compactBar || mobile) ? chordSlot : null} />, keyboardHost)}
          {keyboardMode === 'docked' && !practicing && !mobile && !compactBar && <KeyboardControls />}
        </div>
      </div>
    </div>
  )
})

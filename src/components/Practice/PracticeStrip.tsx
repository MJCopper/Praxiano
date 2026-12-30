import { useLiveKeys } from '../../store/liveKeys'
import { PracticeModes } from './PracticeModes'
import { ViewPicker, usePlayerView } from '../Workspace/ViewPicker'
import { isPortableSize } from '../../utils/keyLayout'
import { PracticeInputs, useInputName } from './PracticeInputs'
import { HandOptions } from './HandGuide'
import GuidedPractice from './GuidedPractice'
import { ToolbarLabel } from '../Transport/ToolbarLabel'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Piano, Spotlight, Hand, History, FoldVertical, Hourglass, Ear, EarOff, Check, Layers, type LucideIcon } from 'lucide-react'
import { useStore, playbarOn } from '../../store'
import { useMidiSettings } from '../../store/midiSettings'
import { detectChord, localizeChord } from '../../utils/chordDetection'
import { getNoteName } from '../../utils/noteNames'
import { useToPlay } from '../../practice/practiceLights'
import { chordForKeyboard, type ShownChord } from '../../practice/chordForKeyboard'
import { lockChord } from '../../utils/lockChord'
import { t } from '../../utils/i18n'
import Tooltip from '../Tooltip'
import MidiIcon from '../MidiIcon'
import { ContextMenu, ContextMenuItem, ContextMenuDivider, useMenuDismiss } from '../ContextMenu'
import { usePractice, automaticLeftAvailable, automaticLeftOn, practisedHand, toggleAutoLeft, setHearMine, fixHandsFromPractice, type PracticeWay, type PracticeHand } from '../../practice/practiceMode'
import { levelName } from '../../practice/levelNames'
import { useSession } from '../../practice/session'
import { RAMP_ROUNDS, RAMP_STEP } from '../../practice/take'
import { HandChoice, HandRange, useHandRange } from './PracticeHands'
import { ArrangementPicker, arrangementName } from './ArrangementPicker'
import { useSongVersions, hasVersionSwitch } from '../../practice/songVersions'
import { AMBER, barIcon, featLabel, featValue, BarPop, PopItem, popHeading, PopDivider, HandMarks, Reserve, useCompact } from './practiceBar'

// ── Practice mode's footer, between the piano roll and the keyboard ──────────
// Left: how you play (MODE), which hands, and the waiting. Centre: the chord
// to play next and the chord in the keys you hold. Right: the view, the playbar, and the
// keyboard you play on. Each choice opens upwards, all in one panel.

// The name of a set of notes: a chord's name, a single note's name, or nothing
function useChordName(notes: number[] | Set<number>, settle = 0): string {
  const naming = useStore(s => s.noteNaming)
  const accidentals = useStore(s => s.accidentals)
  const style = useStore(s => s.chordNamingStyle)
  const [name, setName] = useState('')
  const key = [...notes].sort((a, b) => a - b).join()
  useEffect(() => {
    const id = setTimeout(() => {
      const list = key ? key.split(',').map(Number) : []
      const nn = naming === 'sargam' || naming === 'hidden' ? 'english' : naming
      if (!list.length) { setName(''); return }
      const raw = list.length >= 2 ? detectChord(new Set(list)) : null
      setName(raw ? (localizeChord(raw, nn, accidentals, style) ?? raw) : getNoteName(list[0], nn, accidentals))
    }, settle)
    return () => clearTimeout(id)
  }, [key, naming, accidentals, style, settle])
  return name
}

// Where you are, in bars (19. 12.: from the header to here, beside the chord)
function BarCount() {
  const total = useStore(s => s.barStarts.length)
  const bar = useStore(s => {
    let lo = 0, hi = s.barStarts.length
    while (lo < hi) { const m = (lo + hi) >> 1; if (s.barStarts[m] <= s.currentTime + 1e-6) lo = m + 1; else hi = m }
    return Math.max(1, lo)
  })
  return (
    <Tooltip title={t`Bar ${bar} of ${total}`} description={t`Where you are in the song, counted in bars.`} placement="top">
      <div data-practice-bar style={{ background: 'var(--bg-tile)', borderRadius: 4, height: 28, boxSizing: 'border-box', padding: '0 9px', display: 'flex', alignItems: 'center', fontFamily: 'var(--font-mono)', fontSize: 'var(--text-base)', lineHeight: 1 }}>
        <span style={{ color: 'var(--topbar-bar-number)', fontWeight: 700, minWidth: `${Math.max(2, String(total).length)}ch`, textAlign: 'right' }}>{bar}</span>
        <span style={{ color: 'var(--topbar-bar-total)' }}>|{total}</span>
      </div>
    </Tooltip>
  )
}

// The centre of the footer: one chord, the one your part plays next (as the
// keys light up) or the one in the keys you're holding. Right-click chooses
// which, and shows the chord on the keyboard to go through its inversions
const noNotes: number[] = []
function Chords() {
  const which = useStore(s => s.footerChord)
  // the song's chord (steady through fast runs), or every note of your part (Settings › Practice)
  const shows = useStore(s => s.toPlayShows)
  const toPlayNotes = useChordName(useToPlay(s => which === 'toPlay' && shows === 'notes' ? s.notes : noNotes))
  const songChord = useToPlay(s => which === 'toPlay' && shows !== 'notes' ? s.chord : null)
  // the song's chords come already named the player's way (as the chord display shows them)
  const toPlay = shows === 'notes' ? toPlayNotes : songChord ?? ''
  // read a moment after the last key change, so a rolled chord doesn't flicker
  const youPlay = useChordName(useLiveKeys(s => which === 'youPlay' ? s.midiHeldKeys : noNotes), 40)
  const name = which === 'toPlay' ? toPlay : youPlay
  const label = which === 'toPlay' ? t`To play:` : t`You play:`
  const playing = useStore(s => s.playbackState === 'playing')
  const anchor = useRef<HTMLDivElement>(null)
  // the chord as it was when the menu opened (the keys you hold may be let go before you choose)
  const [menu, setMenu] = useState<{ x: number; y: number; chord: ShownChord | null } | null>(null)
  const what = which === 'youPlay' ? t`The chord in the keys you're holding.`
    : shows === 'notes' ? t`What your part plays next.` : t`The song's chord where your next notes are.`
  return (
    <div data-tour="practice-chords" style={{ justifySelf: 'center', display: 'flex', alignItems: 'center', gap: 20 }}>
      <BarCount />
      <Tooltip title={which === 'toPlay' ? t`To play` : t`You play`} placement="top" disabled={!!menu}
        description={what + ' ' + (playing ? t`Pause, then right-click to show it on the keyboard.` : t`Right-click to show it on the keyboard.`)}>
        <div ref={anchor} style={{ display: 'flex', alignItems: 'center', gap: 10, height: 34 }}
          onContextMenu={e => {
            e.preventDefault()
            const r = e.currentTarget.getBoundingClientRect()
            setMenu({ x: r.left, y: r.top - 6, chord: chordForKeyboard(which) })
          }}>
          <Reserve options={[t`To play:`, t`You play:`].map((x, i) => <span key={i} style={featLabel}>{x}</span>)} align="end"><span style={featLabel}>{label}</span></Reserve>
          <span style={{ fontFamily: 'var(--font-ui)', fontSize: 20, fontWeight: 700, color: 'var(--text-active)', minWidth: 96, textAlign: 'left', whiteSpace: 'nowrap' }}>{name || '—'}</span>
        </div>
      </Tooltip>
      {menu && <ChordMenu {...menu} which={which} playing={playing} onClose={() => setMenu(null)} />}
    </div>
  )
}

function ChordMenu({ x, y, chord, which, playing, onClose }: { x: number; y: number; chord: ShownChord | null; which: 'toPlay' | 'youPlay'; playing: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useMenuDismiss(true, ref, onClose)
  const item = (v: 'toPlay' | 'youPlay', label: string) => (
    <ContextMenuItem on={which === v} onClick={() => { useStore.getState().setFooterChord(v); onClose() }}>
      <Check size={11} style={{ visibility: which === v ? 'visible' : 'hidden', flexShrink: 0 }} />
      {label}
    </ContextMenuItem>
  )
  return (
    <ContextMenu ref={ref} x={x} y={y} up minWidth={170} ariaLabel={t`Chord`} className="app-no-drag">
      {item('toPlay', t`To play`)}
      {item('youPlay', t`You play`)}
      <ContextMenuDivider />
      <ContextMenuItem disabled={!chord || playing} onClick={() => { if (chord) lockChord(chord.notes, chord.name, chord.inversion); onClose() }}>
        <Piano size={11} style={{ flexShrink: 0 }} />{t`Show chord on the keyboard`}
      </ContextMenuItem>
    </ContextMenu>
  )
}


export default function PracticeStrip({ mobileControls = false, onStepStart }: { mobileControls?: boolean; onStepStart?: () => void }) {
  const playbar = useStore(playbarOn)
  const portable = useStore(s => isPortableSize(s.keyboardSize))
  const { way, hand, waitOn, level, onlyHand, ramp, hearMine, trial, songReady, lesson } = usePractice()
  useStore(s => s.practiceAutoLeftHand)
  const canAutoLeft = useStore(s => automaticLeftAvailable(s.tracks))
  const waitEnabled = way === 'wait' || (way === 'practise' && waitOn)
  const autoLeftActive = automaticLeftOn()
  const preference=usePractice(p=>p.tempoRule)
  const rule=lesson?.step==='ramp'?lesson.tempoRule:preference
  const required=rule?.rounds??(lesson?.step==='ramp'?lesson.rounds:undefined)??RAMP_ROUNDS
  const streak = useSession(s => s.ramp.streak)
  const set = usePractice.setState
  const [open, setOpen] = useState<'' | 'guide' | 'mode' | 'hands' | 'version' | 'view' | 'midi'>('')
  const refs = { mode: useRef<HTMLButtonElement>(null), hands: useRef<HTMLButtonElement>(null), version: useRef<HTMLButtonElement>(null), view: useRef<HTMLButtonElement>(null), midi: useRef<HTMLButtonElement>(null) }
  const toggle = (n: typeof open) => setOpen(o => (o === n ? '' : n))
  const [leftRef, compact] = useCompact([way, ramp, waitOn, hearMine, onlyHand, hand, trial, streak])
  const close = () => setOpen('')

  // ── The three ways of playing ──
  // "Wait" as it looks in the footer: its hourglass and its name, in amber
  const waitWord = <span style={{ color: AMBER, whiteSpace: 'nowrap' }}><Hourglass size={11} strokeWidth={1.8} style={{ verticalAlign: '-1.5px', marginRight: 3 }} />{t`Wait`}</span>
  const ways: Record<PracticeWay, { name: string; icon: LucideIcon; tip: ReactNode }> = {
    practise: { name: t`Play along`, icon: Piano, tip: <>{t`Play with the song, one hand or both, at any tempo, with or without the metronome. Turn on`} {waitWord} {t`and the song waits for your notes, so you learn at your own pace.`}</> },
    wait: { name: t`Wait for me`, icon: Piano, tip: t`Both hands. The song waits for every note at its own tempo, so you can learn it at your own pace.` },
    perform: { name: t`Spotlight`, icon: Spotlight, tip: t`Both hands. The song keeps going, as on stage. Three levels: Apprentice, Maestro and Virtuoso, from any tempo with a metronome to the song's own tempo with nothing else.` },
  }
  const WayIcon = ways[way].icon
  // ── Hands: in Play along only; the other two ways are both hands ──
  const handName: Record<PracticeHand, string> = { L: t`Left`, R: t`Right`, B: t`Both` }
  const shownHand: PracticeHand = practisedHand()
  // trying a song as it is: both hands only (the hands are Praxiano's guess)
  const handsChoice = (way === 'practise' || way === 'wait') && !onlyHand && !trial
  const { beyond, octaveIn, rebuilt, movedIn } = useHandRange()
  const handsOpens = handsChoice || !!onlyHand || rebuilt || beyond > 0 || movedIn > 0
  // ── Version: the song as written, or rebuilt by Praxiano (practice/songVersions.ts) ──
  const versions = useSongVersions()
  const showVersions = hasVersionSwitch(versions)
  // ── Views ──
  const {views, current:view} = usePlayerView()
  const ViewIcon = views[view].icon
  const [rightRef, compactRight] = useCompact([view, showVersions, versions.current])
  // ── Keyboards ──
  const allDevices = useMidiSettings(s => s.devices)
  const devices = allDevices.filter(d => d.connected)
  const inputName = useInputName()
  const connected = useStore(s => s.midiDeviceConnected)

  return (
    <div data-practice-strip style={{
      height: 48, flexShrink: 0, display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', alignItems: 'center',
      padding: '0 20px', boxSizing: 'border-box', background: 'var(--bg-deep)', borderTop: '1px solid var(--state-hover-bg)',
    }}>
      {/* ── Left: mode, hands, wait ── */}
      <div ref={leftRef} style={{ display: 'flex', alignItems: 'center', gap: compact === 2 ? 8 : compact ? 12 : 18, minWidth: 0 }}>
        <Tooltip title={way === 'perform' ? `${ways[way].name} · ${levelName(level)}` : ways[way].name} body={ways[way].tip} placement="top" disabled={open === 'mode'}>
          <button ref={refs.mode} data-tour="practice-mode" onClick={() => toggle('mode')} className="toolbar-icon-action app-no-drag" aria-label={t`Mode`} aria-expanded={open === 'mode'}>
            {lesson?.ready ? <Check size={18} color={AMBER} /> : <WayIcon size={18} strokeWidth={1.5} />}
            <ToolbarLabel>{lesson?.ready ? t`Complete` : lesson?.step === 'listen' ? t`Listen`
              : lesson ? t`Goal · ${lesson.streak}/${lesson.rounds ?? 2}` : way === 'perform' ? levelName(level) : ways[way].name}</ToolbarLabel>
          </button>
        </Tooltip>
        {open === 'guide' && (
          <BarPop anchor={refs.mode.current} up width={360} onClose={close} label={t`Guided practice`}>
            <GuidedPractice close={() => { close(); onStepStart?.() }} />
          </BarPop>
        )}
        {open === 'mode' && (
          <BarPop anchor={refs.mode.current} up width={340} onClose={close} label={t`Mode`}>
            {songReady && !trial && <PopItem onClick={() => setOpen('guide')} hint={!lesson ? t`Choose a step or repeat your last one.` : lesson.ready ? t`Step complete · choose the next step`
              : lesson.step === 'listen' ? t`Listen without scoring` : t`Clean rounds: ${lesson.streak} of ${lesson.rounds ?? 2}`}>
              <Layers size={14} color={AMBER} />{t`Guided practice`}
            </PopItem>}
            <PracticeModes close={close} />
          </BarPop>
        )}

        <Tooltip title={t`Hands you play`} placement="top" disabled={open === 'hands'}
          description={(autoLeftActive ? t`You play the right hand. Praxiano plays the left.` : trial ? t`Not a lesson yet: both hands, with Praxiano's guess at which hand plays what. A lesson lets you play one hand alone.`
            : onlyHand ? t`The song's piano is for one hand only.`
            : handsChoice ? t`Which hand you play; Praxiano plays the other. Click to choose.`
            : t`${ways[way].name} is always both hands.`) + (beyond > 0 ? '\n' + t`Some notes of your part are beyond your keyboard: click to see them.` : '')}>
          <button ref={refs.hands} data-tour="practice-hands" onClick={() => handsOpens && toggle('hands')} className="toolbar-icon-action app-no-drag" aria-disabled={!handsOpens} aria-label={t`Hands`} aria-expanded={open === 'hands'}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <Hand size={18} strokeWidth={1.5} />
              <HandMarks hand={shownHand} />
              {beyond > 0 && !octaveIn && <span aria-hidden style={{ width: 6, height: 6, borderRadius: '50%', background: AMBER }} />}
            </span>
            <ToolbarLabel>{handName[shownHand]}</ToolbarLabel>
          </button>
        </Tooltip>
        {open === 'hands' && (
          <BarPop anchor={refs.hands.current} up width={340} onClose={close} label={t`Hands you play`}>
            <div style={popHeading}>{t`Hands you play`}</div>
            {onlyHand ? (
              <>
                <div style={{ padding: '4px 14px 8px', fontSize: 12, lineHeight: 1.4, color: 'var(--text-muted)' }}>
                  {onlyHand === 'L' ? t`The song's piano is for the left hand only.` : t`The song's piano is for the right hand only.`}
                </div>
                <PopItem onClick={() => { close(); fixHandsFromPractice() }} hint={t`If some notes are clearly for the other hand, check the hands in the MIDI Editor; saving then gives each hand its own track.`}>
                  {t`Two hands? Edit`}
                </PopItem>
              </>
            ) : handsChoice ? <HandChoice close={close} /> : (
              <div style={{ padding: '4px 14px 8px', fontSize: 12, color: 'var(--text-muted)' }}>
                {trial ? t`Play as is uses both hands.` : t`${ways[way].name} is always both hands.`}
              </div>
            )}
            <HandRange />
          </BarPop>
        )}

        {way === 'practise' && !waitOn && (
          <Tooltip title={hearMine ? t`My part: heard` : t`My part: silent`} placement="top"
            description={hearMine ? t`Praxiano plays your part quietly with you, as a guide.` : t`Only you play your part. Click to hear it quietly with you.`}>
            <button data-tour="practice-mine" onClick={() => setHearMine(!hearMine)} className="toolbar-icon-action app-no-drag" aria-pressed={hearMine} aria-label={t`My part`}>
              {hearMine ? <Ear {...barIcon} /> : <EarOff {...barIcon} />}
              <ToolbarLabel>{t`My part`}</ToolbarLabel>
            </button>
          </Tooltip>
        )}

        {!mobileControls && way === 'practise' && (
          <Tooltip title={waitOn ? t`Wait: on` : t`Wait: off`} placement="top"
            description={t`On, your keys play the notes and move you through the song. Off, the song plays continuously.`}>
            <button data-tour="practice-wait" onClick={() => set({ waitOn: !waitOn, lesson: null, guidedHand: null })} className="toolbar-icon-action app-no-drag" aria-pressed={waitOn} aria-label={t`Wait`}>
              <Hourglass size={18} strokeWidth={1.5} />
              <ToolbarLabel>{t`Wait`}</ToolbarLabel>
            </button>
          </Tooltip>
        )}
        {waitEnabled && !mobileControls && (
          <Tooltip title={t`Auto left hand`} placement="top" description={canAutoLeft
            ? t`Praxiano plays the left hand with sustain while your right hand leads.`
            : t`Available when the song has left- and right-hand practice parts.`}>
            <button disabled={!canAutoLeft} aria-label={t`Auto left hand`} aria-pressed={autoLeftActive}
              onClick={toggleAutoLeft}
              className="toolbar-icon-action app-no-drag">
              <HandMarks hand="L" />
              <ToolbarLabel>{t`Auto left`}</ToolbarLabel>
            </button>
          </Tooltip>
        )}
        {/* Speed up on: its clean rounds so far */}
        {way === 'practise' && ramp && (
          <Tooltip title={t`Speed up`} placement="top"
            description={rule?t`Target ${rule.threshold}% accuracy for ${required} rounds`:t`Clean rounds at this speed: ${streak} of ${required}. After ${required}, the speed goes up ${RAMP_STEP} %.`}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <History {...barIcon} />
              <span style={featValue}>{compact === 2 ? `${streak}/${required}` : t`${streak} of ${required}`}</span>
            </span>
          </Tooltip>
        )}
      </div>

      <Chords />

      {/* ── Right: view, playbar, keyboard ── */}
      <div ref={rightRef} style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: compactRight ? 8 : 14, minWidth: 0 }}>
        {showVersions && versions.current && (
          <Tooltip title={t`Version`} placement="top" disabled={open === 'version'}
            description={t`Which version of the song you practise: as written, or arranged by Praxiano.`}>
            <button ref={refs.version} data-tour="practice-version" onClick={() => toggle('version')} className="toolbar-icon-action app-no-drag" aria-label={t`Version`} aria-expanded={open === 'version'}>
              <Layers size={18} strokeWidth={1.5} />
              <ToolbarLabel>{arrangementName(versions.switching ?? versions.current)}</ToolbarLabel>
            </button>
          </Tooltip>
        )}
        {open === 'version' && showVersions && (
          <BarPop anchor={refs.version.current} up align="right" width={360} onClose={close} label={t`Version of the song`}>
            <div style={popHeading}>{t`Version of the song`}</div>
            <ArrangementPicker close={close} />
          </BarPop>
        )}

        <Tooltip title={views[view].name} description={views[view].tip} placement="top" disabled={open === 'view'}>
          <button ref={refs.view} data-tour="practice-view" onClick={() => toggle('view')} className="toolbar-icon-action app-no-drag" aria-label={t`View`} aria-expanded={open === 'view'}>
            <ViewIcon size={18} strokeWidth={1.5} />
            <ToolbarLabel>{views[view].name}</ToolbarLabel>
          </button>
        </Tooltip>
        {open === 'view' && (
          <BarPop anchor={refs.view.current} up align="right" width={340} onClose={close} label={t`View`}>
            <div style={popHeading}>{t`View`}</div>
            <div style={{ padding: '0 12px' }}><ViewPicker close={close} /></div>
            <PopDivider />
            <div style={popHeading}>{t`Fingering and hand guides`}</div>
            <HandOptions />
          </BarPop>
        )}

        {view === 'roll' && !portable && (
          <Tooltip title={playbar ? t`Playbar: on` : t`Playbar: off`} placement="top"
            description={t`The line where the notes meet the keys. Off, the notes fall straight onto the keyboard.`}>
            <button onClick={() => useStore.getState().setPracticePlaybar(!playbar)} className="toolbar-icon-action app-no-drag" aria-pressed={playbar} aria-label={t`Playbar`}>
              <FoldVertical size={18} strokeWidth={1.5} />
              <ToolbarLabel>{t`Playbar`}</ToolbarLabel>
            </button>
          </Tooltip>
        )}

        <Tooltip title={inputName} placement="top" disabled={open === 'midi'}
          description={devices.length > 1 ? t`Click to choose the keyboard you play on.` : t`The keyboard you play on.`}>
          <button ref={refs.midi} data-tour="practice-midi" onClick={() => toggle('midi')} className="toolbar-icon-action app-no-drag" aria-label={t`Your keyboard`} aria-expanded={open === 'midi'}>
            <MidiIcon size={22} color={connected ? AMBER : 'var(--topbar-midi-off)'} />
            <ToolbarLabel>{t`Keyboard`}</ToolbarLabel>
          </button>
        </Tooltip>
        {open === 'midi' && (
          <BarPop anchor={refs.midi.current} up align="right" width={340} onClose={close} label={t`Your keyboard`}>
            <PracticeInputs close={close} />
          </BarPop>
        )}
      </div>
    </div>
  )
}

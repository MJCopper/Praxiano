import { syncAfterWrite } from '../../sync/changes'
import {usePlayerNavBottom} from '../Workspace/playerNavBottom'
import { StudioSong, ToolHeading } from '../Workspace/StudioTools'
import { Course } from './Course'
import { useCourse, blockId, changeRules } from '../../store/curriculum'
import type { TrainingAttempt } from '../../practice/historySql'
import { lazy, Suspense, type ReactNode, useId, useEffect, useMemo, useRef, useState } from 'react'
import { SlidersHorizontal } from 'lucide-react'
import { Navigation, Studio, Skills } from '../Workspace/Shell'
import { visit, goBack } from '../Workspace/navigation'
import { Calibration } from './Calibration'
import { Lanes } from './Lanes'
import {
  closeTraining,
  patterns,
  laneKeys,
  promptNotes,
  useTraining,
  type Exercise,
} from '../../practice/training'
import { usePractice } from '../../practice/practiceMode'
import { useStore } from '../../store'
import { onPlayedKey } from '../../piano/noteLifecycle'

import { playPracticeAccompaniment } from '../../hooks/useAudioEngine'

import { useControllerRange } from '../../hooks/useControllerRange'
import { getNoteName } from '../../utils/noteNames'
import { t } from '../../utils/i18n'
import { Action } from '../Workspace/Controls'
import { Recognition, useRoundTimer } from './Recognition'
import { Rhythm } from './Rhythm'
import { ReadingStaff } from './ReadingStaff'
import './training.css'

const Arrange = lazy(() => import('./Arrange').then((module) => ({ default: module.Arrange })))
const SampleBank = lazy(() => import('./SampleBank').then((module) => ({ default: module.SampleBank })))
const PianoVideo = lazy(() => import('./PianoVideo').then((module) => ({ default: module.PianoVideo })))
const Transcribe = lazy(() => import('./Transcribe').then((module) => ({ default: module.Transcribe })))
const Recorder = lazy(() => import('./Recorder').then((module) => ({ default: module.Recorder })))
const Tutorial = lazy(() => import('./Tutorial').then((module) => ({ default: module.Tutorial })))
const LetterSheet = lazy(() => import('./LetterSheet').then((module) => ({ default: module.LetterSheet })))
const Dashboard = lazy(() => import('./Dashboard').then((module) => ({ default: module.Dashboard })))

export function TrainingPanel() {
  const open = useTraining((s) => s.open)
  return open ? (
    <Suspense fallback={<div className="training-panel">{t`Loading…`}</div>}>
      <TrainingSession />
    </Suspense>
  ) : null
}

function ExerciseToolbar({
  mode,
  modes,
  setMode,
  started,
  children,
}: {
  mode: Exercise
  modes: Record<Exercise, string>
  setMode: (mode: Exercise) => void
  started: boolean
  children: ReactNode
}) {
  const id = useId()
  const [expanded, toggle] = useState(!started)
  return (
    <>
      <div className="ws-exercise-header">
        <select
          aria-label={t`Exercise`}
          value={mode}
          onChange={(e) => {
            setMode(e.target.value as Exercise)
            e.target.blur()
          }}
        >
          {Object.entries(modes).map(([key, text]) => (
            <option key={key} value={key}>
              {text}
            </option>
          ))}
        </select>

        <Action
          aria-label={t`Exercise settings`}
          title={t`Exercise settings`}
          aria-expanded={expanded}
          aria-controls={id}
          onClick={() => toggle(!expanded)}
        >
          <SlidersHorizontal size={16} />
          <span>{t`Settings`}</span>
        </Action>
        {started ? (
          <Action onClick={() => useTraining.setState({ started: false })}>{t`All exercises`}</Action>
        ) : (
          <Action primary onClick={() => useTraining.setState({ started: true })}>{t`Start exercise`}</Action>
        )}
      </div>
      <div id={id} className="exercise-options" hidden={!expanded}>
        {children}
      </div>
    </>
  )
}

function TrainingSession() {
  const page = useCourse((s) => s.page)
  const exercises = page === 'exercises'
  function train(e: Exercise) {
    visit('exercises')
    setMode(e)
    useTraining.setState({ started: true })
    setAnchor(undefined)
    setOctaves(1)
    setDirection('both')
  }
  const { started, calibrating } = useTraining()
  const tool = useCourse((s) => s.tool)
  const source = useStore((s) => (tool === 'arrange' || tool === 'video' ? s.midi : null))
  const nav = usePlayerNavBottom() ? null : <Navigation />
  const [mode, setMode] = useState<Exercise>('pitch')
  const [bpm, setBpm] = useState(80)
  const [hand, setHand] = useState<TrainingAttempt['hand']>()
  const [lanes, setLanes] = useState(4)
  const [offset, setOffset] = useState<number>()
  const [offsetError, setOffsetError] = useState(false)
  const paced = mode === 'rhythm' || mode === 'lanes'
  useEffect(() => {
    let live = true
    void window.electronAPI
      .getPrefs(['training.offset'])
      .then((values) => {
        const saved = Number(values['training.offset'])
        if (live) setOffset(Number.isInteger(saved) && saved >= -150 && saved <= 250 ? saved : 0)
      })
      .catch(() => {
        if (live) {
          setOffset(0)
          setOffsetError(true)
        }
      })
    return () => {
      live = false
    }
  }, [])
  function saveOffset(value: number) {
    setOffset(value)
    useTraining.setState({ calibrating: false })
    setOffsetError(false)
    void window.electronAPI.setPrefs({ 'training.offset': String(value) }).catch(() => setOffsetError(true))
  }
  const [seconds, setSeconds] = useState(0)
  const [length, setLength] = useState(3)
  const { low, high } = useControllerRange()
  const range = useMemo(() => ({ min: low, max: high }), [low, high])
  const [anchor, setAnchor] = useState<number>()
  const [wantedOctaves, setOctaves] = useState(1)
  const octaves = Math.max(1, Math.min(wantedOctaves, Math.floor((range.max - range.min) / 12)))
  const [direction, setDirection] = useState('both')
  const scale = Object.hasOwn(patterns, mode)
  const interval = mode === 'interval' || mode === 'nameInterval'
  const reference =
    (scale || interval) &&
    anchor !== undefined &&
    anchor >= range.min &&
    anchor <= range.max - (scale ? 12 * octaves : 0)
      ? anchor
      : undefined
  const modes: Record<Exercise, string> = {
    lanes: t`Falling lanes`,
    rhythm: t`Echo a rhythm`,
    treble: t`Read treble clef`,
    bass: t`Read bass clef`,
    grand: t`Read both staves`,
    progression: t`Chord changes`,
    playTriad: t`Play a triad`,
    nameInterval: t`Name the interval`,
    quality: t`Name the chord`,
    inversion: t`Chord inversions`,
    pitch: t`Match a note`,
    interval: t`Echo an interval`,
    memory: t`Musical memory`,
    independence: t`Finger independence`,
    harmonicMinor: t`Harmonic minor`,
    melodicMinor: t`Melodic minor`,
    dominantSeventh: t`Dominant seventh arpeggio`,
    diminishedSeventh: t`Diminished seventh arpeggio`,
    majorSeventh: t`Major seventh arpeggio`,
    major: t`Major scale`,
    minor: t`Natural minor scale`,
    chromatic: t`Chromatic scale`,
    pentatonic: t`Major pentatonic scale`,
    blues: t`Blues scale`,
    majorArpeggio: t`Major arpeggio`,
    minorArpeggio: t`Minor arpeggio`,
  }
  useEffect(() => {
    const offStore = useStore.subscribe((s, prev) => {
      // Choosing a source fills Studio's empty state. Opening a result from a
      // running tool (for example, Save and practise) still returns to Play.
      if (s.midi !== prev.midi) {
        const { page, tool } = useCourse.getState()
        const studioSource =
          s.midi && ((page === 'studio' && !tool) || (!prev.midi && (tool === 'arrange' || tool === 'video')))
        if (!studioSource) return closeTraining()
      }
      if (
        s.playbackState === 'playing' ||
        s.countIn ||
        s.chordExplorerOpen ||
        s.scaleExplorerOpen ||
        s.midiEditorOpen
      )
        closeTraining()
    })
    const offPractice = usePractice.subscribe((p) => {
      if (p.active) closeTraining()
    })
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || useStore.getState().settingsWindowOpen) return
      goBack()
    }
    window.addEventListener('keydown', escape)
    window.addEventListener('praxiano-background', closeTraining)
    return () => {
      offStore()
      offPractice()
      window.removeEventListener('keydown', escape)
      window.removeEventListener('praxiano-background', closeTraining)
    }
  }, [])
  if (tool)
    return (
      <section aria-label={t`Studio`} className="training-panel training-workspace">
        {nav}
        <div className="training-content ws-tool" key={tool}>
          <ToolHeading tool={tool} />
          {(tool === 'arrange' || tool === 'video') && !source ? (
            <StudioSong />
          ) : (
            <>
              {tool === 'arrange' ? (
                <Arrange key={source?._filePath ?? source?.fileName} />
              ) : tool === 'bank' ? (
                <SampleBank />
              ) : tool === 'video' ? (
                <PianoVideo />
              ) : tool === 'audio' ? (
                <Transcribe />
              ) : tool === 'record' ? (
                <Recorder />
              ) : tool === 'letters' ? (
                <LetterSheet />
              ) : (
                <Tutorial />
              )}
            </>
          )}
        </div>
      </section>
    )
  if (page === 'progress' || page === 'studio')
    return (
      <section
        aria-label={page === 'progress' ? t`Progress` : t`Studio`}
        className="training-panel training-workspace training-browse"
      >
        {nav}
        <div key={page} className="training-content">
          {page === 'studio' ? (
            <Studio />
          ) : (
            <Dashboard
              modes={modes}
              train={(value, attempt) => {
                visit('exercises')
                setHand(attempt.hand)
                setAnchor(attempt.reference)
                setOctaves(attempt.octaves ?? 1)
                setDirection(attempt.direction ?? 'both')
                if ([60, 80, 100, 120].includes(attempt.bpm)) setBpm(attempt.bpm)
                if ([0, 10, 20, 30, 60].includes(attempt.seconds)) setSeconds(attempt.seconds)
                if (value === 'lanes' && [4, 7, 8, 9, 10].includes(attempt.length)) setLanes(attempt.length)
                if (value === 'memory' && attempt.length >= 3 && attempt.length <= 8)
                  setLength(attempt.length)
                setMode(value)
                useTraining.setState({ started: true })
              }}
            />
          )}
        </div>
      </section>
    )
  if (calibrating)
    return (
      <section aria-label={t`Training`} className="training-panel">
        <Calibration apply={saveOffset} close={() => useTraining.setState({ calibrating: false })} />
      </section>
    )
  return (
    <section aria-label={t`Training`} className="training-panel training-workspace">
      {nav}
      {!exercises ? (
        <Course train={train} modes={modes} />
      ) : (
        <div className="training-content" key={started ? 'round' : 'setup'}>
          <ExerciseToolbar mode={mode} modes={modes} setMode={setMode} started={started}>
            <div className="training-row">
              {scale && (
                <>
                  <select
                    aria-label={t`Direction`}
                    value={direction}
                    onChange={(e) => setDirection(e.target.value)}
                  >
                    <option value="both">{t`Up and down`}</option>
                    <option value="up">{t`Ascending`}</option>
                    <option value="down">{t`Descending`}</option>
                  </select>
                  <select
                    aria-label={t`Octaves`}
                    value={octaves}
                    onChange={(e) => setOctaves(+e.target.value)}
                  >
                    {[1, 2, 3, 4].map((v) => (
                      <option
                        key={v}
                        value={v}
                        disabled={12 * v > range.max - range.min}
                      >{t`${v} octaves`}</option>
                    ))}
                  </select>
                </>
              )}
              {(interval || scale) && (
                <label>
                  {t`Starting pitch`}{' '}
                  <select
                    value={reference ?? ''}
                    onChange={(e) => {
                      setAnchor(e.target.value === '' ? undefined : Number(e.target.value))
                      e.target.blur()
                    }}
                  >
                    <option value="">{t`Random`}</option>
                    {Array.from(
                      { length: Math.max(0, range.max - range.min + 1 - (scale ? 12 * octaves : 0)) },
                      (_, i) => range.min + i,
                    ).map((n) => (
                      <option key={n} value={n}>
                        {getNoteName(n, 'english')}
                        {Math.floor(n / 12) - 1}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <select
                aria-label={t`Hand used for training`}
                value={hand ?? ''}
                onChange={(e) => {
                  setHand((e.target.value || undefined) as TrainingAttempt['hand'])
                  e.target.blur()
                }}
              >
                <option value="">{t`Hand unspecified`}</option>
                <option value="L">{t`Left hand`}</option>
                <option value="R">{t`Right hand`}</option>
                <option value="B">{t`Both hands`}</option>
              </select>
              {mode === 'lanes' && (
                <select
                  aria-label={t`Lanes`}
                  value={lanes}
                  onChange={(e) => {
                    setLanes(Number(e.target.value))
                    e.target.blur()
                  }}
                >
                  {[4, 7, 8, 9, 10].map((n) => (
                    <option key={n} value={n}>{t`${n} lanes`}</option>
                  ))}
                </select>
              )}
              {paced ? (
                <>
                  <select
                    aria-label={t`Tempo`}
                    value={bpm}
                    onChange={(e) => {
                      setBpm(Number(e.target.value))
                      e.target.blur()
                    }}
                  >
                    {[60, 80, 100, 120].map((n) => (
                      <option key={n} value={n}>
                        {n} BPM
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label={t`Timing offset`}
                    disabled={offset === undefined}
                    value={offset ?? 0}
                    onChange={(e) => {
                      saveOffset(Number(e.target.value))
                      e.target.blur()
                    }}
                  >
                    {offset !== undefined && offset % 25 !== 0 && (
                      <option value={offset}>{t`Offset ${offset} ms`}</option>
                    )}
                    {Array.from({ length: 17 }, (_, i) => (i - 6) * 25).map((n) => (
                      <option key={n} value={n}>{t`Offset ${n} ms`}</option>
                    ))}
                  </select>
                  <button
                    disabled={offset === undefined}
                    onClick={() => useTraining.setState({ calibrating: true })}
                  >{t`Calibrate`}</button>
                </>
              ) : (
                <select
                  aria-label={t`Time per round`}
                  value={seconds}
                  onChange={(e) => {
                    setSeconds(Number(e.target.value))
                    e.target.blur()
                  }}
                >
                  <option value={0}>{t`Untimed`}</option>
                  {[10, 20, 30, 60].map((n) => (
                    <option key={n} value={n}>{t`${n} s per round`}</option>
                  ))}
                </select>
              )}
              {mode === 'memory' && (
                <select
                  aria-label={t`Sequence length`}
                  value={length}
                  onChange={(e) => {
                    setLength(Number(e.target.value))
                    e.target.blur()
                  }}
                >
                  {[3, 4, 5, 6, 7, 8].map((n) => (
                    <option key={n} value={n}>{t`${n} notes`}</option>
                  ))}
                </select>
              )}
            </div>
          </ExerciseToolbar>
          {paced && offsetError && (
            <small>{t`Timing settings unavailable. Changes apply to this session only.`}</small>
          )}
          {!started && <Skills modes={modes} choose={train} />}
          {started && (!paced || offset !== undefined) && (
            <SetOfFive
              octaves={scale ? octaves : 1}
              direction={scale ? direction : 'both'}
              reference={reference}
              hand={hand}
              key={[
                mode,
                octaves,
                direction,
                reference,
                hand,
                range.min,
                range.max,
                length,
                seconds,
                bpm,
                lanes,
                paced ? offset : 0,
              ].join('/')}
              mode={mode}
              low={range.min}
              high={range.max}
              length={mode === 'lanes' ? lanes : length}
              seconds={paced ? 0 : seconds}
              bpm={bpm}
              offset={offset ?? 0}
            />
          )}
        </div>
      )}
    </section>
  )
}

function SetOfFive({
  octaves,
  direction,
  mode,
  low,
  high,
  length,
  seconds,
  bpm,
  offset,
  hand,
  reference,
}: {
  octaves: number
  direction: string
  reference?: number
  hand: TrainingAttempt['hand']
  bpm: number
  offset: number
  seconds: number
  mode: Exercise
  low: number
  high: number
  length: number
}) {
  const [seed, setSeed] = useState(() => Date.now() >>> 0)
  const [scores, setScores] = useState<boolean[]>([])
  const [best, setBest] = useState<number>()
  const [saveFailed, setSaveFailed] = useState(false)
  const notes = useMemo(
    () => promptNotes(mode, seed, low, high, length, reference, { octaves, direction }),
    [mode, seed, low, high, length, reference, octaves, direction],
  )
  const key =
    (octaves === 1 && direction === 'both' ? '' : octaves + '.' + direction + '.') +
    [
      'training.best.v1',
      mode,
      low,
      high,
      mode === 'memory' ? length : mode === 'lanes' ? length + '.' + bpm : mode === 'rhythm' ? bpm : 0,
    ].join('.') +
    (seconds ? '.timed.' + seconds : '') +
    (hand ? '.hand.' + hand : '') +
    (reference === undefined ? '' : '.reference.' + reference)
  const clean = scores.filter(Boolean).length
  useEffect(() => {
    let live = true
    void window.electronAPI
      .getPrefs([key])
      .then((values) => {
        const value = Number(values[key])
        if (live) setBest(Number.isInteger(value) && value >= 0 && value <= 5 ? value : 0)
      })
      .catch(() => {
        if (live) setSaveFailed(true)
      })
    return () => {
      live = false
    }
  }, [key])
  useEffect(() => {
    if (scores.length !== 5 || best === undefined || clean <= best) return
    setBest(clean)
    void window.electronAPI.setPrefs({ [key]: String(clean) }).catch(() => setSaveFailed(true))
  }, [scores, best, key, clean])
  function advance(success: boolean, timing?: TrainingAttempt['timing']) {
    const at = Date.now()
    void syncAfterWrite(window.electronAPI.saveTrainingAttempt({
        blockId: blockId(),
        id: at + '/' + seed,
        at,
        exercise: mode,
        seed,
        low,
        high,
        length,
        bpm,
        seconds,
        hand,
        reference,
        octaves,
        direction,
        timing,
        clean: success,
      }))
      .catch(() => setSaveFailed(true))
    setScores((current) => [...current, success])
    setSeed((n) => (Math.imul(n, 1103515245) + 12345) >>> 0)
  }
  if (scores.length === 5)
    return (
      <>
        <strong>{t`First try · ${clean} of 5`}</strong>
        {saveFailed ? (
          <span>{t`Personal best unavailable`}</span>
        ) : (
          best !== undefined && <span>{t`Personal best · ${best} of 5`}</span>
        )}
        {mode === 'pitch' && (
          <button
            onClick={() => {
              void changeRules({ ability: clean === 5 ? 1 : 0 })
              useCourse.setState({ page: 'today' })
            }}
          >
            {clean === 5 ? t`Use Easy as my starting level` : t`Use Simple as my starting level`}
          </button>
        )}
        <button onClick={() => setScores([])}>{t`Another set`}</button>
      </>
    )
  return (
    <>
      {saveFailed && <small role="alert">{t`Could not save training progress.`}</small>}
      <small>{t`Round ${scores.length + 1} of 5 · First try ${clean}`}</small>
      {mode === 'progression' ? (
        <ChordChanges key={seed} notes={notes} seconds={seconds} next={advance} />
      ) : mode === 'lanes' ? (
        <Lanes
          key={seed}
          keys={laneKeys(low, high, length)}
          targets={notes}
          bpm={bpm}
          offset={offset}
          next={advance}
        />
      ) : mode === 'rhythm' ? (
        <Rhythm key={seed} slots={notes} bpm={bpm} offset={offset} next={advance} />
      ) : mode === 'playTriad' || mode === 'quality' || mode === 'nameInterval' || mode === 'inversion' ? (
        <Recognition key={seed} mode={mode} notes={notes} seconds={seconds} next={advance} />
      ) : (
        <Round hand={hand} key={seed} mode={mode} notes={notes} seconds={seconds} next={advance} />
      )}
    </>
  )
}

function ChordChanges({
  notes,
  seconds,
  next,
}: {
  notes: number[]
  seconds: number
  next: (clean: boolean) => void
}) {
  const [index, setIndex] = useState(0)
  const [clean, setClean] = useState(true)
  const chord = useMemo(() => notes.slice(index * 3, index * 3 + 3), [notes, index])
  if (!notes.length) return <p>{t`Select a keyboard range of at least 15 keys.`}</p>
  return (
    <>
      <div className="training-row">
        {['I', 'IV', 'V', 'I'].map((symbol, i) => (
          <span key={i} aria-current={index === i ? 'step' : undefined}>
            {symbol}
          </span>
        ))}
      </div>
      <Recognition
        key={index}
        mode="playTriad"
        notes={chord}
        seconds={seconds}
        next={(success) => {
          if (index === 3) next(clean && success)
          else {
            setClean(clean && success)
            setIndex(index + 1)
          }
        }}
      />
    </>
  )
}

function laneIndex(notes: number[], note: number) {
  return [...new Set(notes)].sort((a, b) => a - b).indexOf(note)
}

function Round({
  mode,
  notes,
  next,
  seconds,
  hand,
}: {
  hand: TrainingAttempt['hand']
  seconds: number
  mode: Exercise
  notes: number[]
  next: (success: boolean) => void
}) {
  const naming = useStore((s) => s.noteNaming)
  const accidentals = useStore((s) => s.accidentals)
  const label = (n: number) =>
    getNoteName(n, naming === 'hidden' ? 'english' : naming, accidentals) + (Math.floor(n / 12) - 1)
  const reading = mode === 'treble' || mode === 'bass' || mode === 'grand'
  const ear = mode === 'pitch' || mode === 'interval' || mode === 'memory'
  const [assisted, setAssisted] = useState(false)
  const [show, setShow] = useState(!ear && !reading)
  const [demo, setDemo] = useState(0)
  const playing = useRef(false)
  const [listening, setListening] = useState(ear)
  const initial = { index: 0, errors: 0, wrong: false }
  const [result, setResult] = useState(initial)
  const done = result.index === notes.length
  const { expired, late, display } = useRoundTimer(seconds, !listening, done)
  useEffect(
    () =>
      onPlayedKey((key) => {
        if (!key.on || late() || playing.current || !useTraining.getState().open) return
        setResult((r) => {
          if (r.index >= notes.length) return r
          return key.note === notes[r.index]
            ? { ...r, index: r.index + 1, wrong: false }
            : { ...r, errors: r.errors + 1, wrong: true }
        })
      }),
    [notes, late],
  )
  useEffect(() => {
    if (!notes.length || (!ear && !demo)) return
    playing.current = true
    setListening(true)
    let release: (() => void) | undefined
    let timer: ReturnType<typeof setTimeout>
    function sound(i: number) {
      release = playPracticeAccompaniment(notes[i], 85)
      timer = setTimeout(() => {
        release?.()
        release = undefined
        if (i + 1 < notes.length) timer = setTimeout(() => sound(i + 1), 100)
        else {
          playing.current = false
          setListening(false)
        }
      }, 370)
    }
    sound(0)
    return () => {
      clearTimeout(timer)
      release?.()
      playing.current = false
    }
  }, [notes, demo, ear])
  if (reading && !notes.length)
    return (
      <p>{t`Select at least two white keys on each requested staff. Treble starts at middle C. Bass uses the keys below it.`}</p>
    )
  if (!notes.length)
    return (
      <p>{ear ? t`Select a range of at least two keys.` : t`Select a range spanning at least one octave.`}</p>
    )
  return (
    <>
      <div role="status">
        {display}{' '}
        {expired
          ? t`Review the notes below`
          : listening
            ? t`Listen…`
            : done
              ? t`Complete · ${result.errors} wrong presses`
              : result.wrong
                ? t`Try that note again`
                : reading
                  ? t`Play the notes from left to right`
                  : ear
                    ? t`Play what you heard`
                    : t`Play the highlighted note`}
        {!done && !listening && (
          <span>
            {' '}
            · {result.index}/{notes.length}
          </span>
        )}
      </div>
      {mode === 'independence' && (
        <small>{t`Rest one finger on each of the five white keys. Alternate the repeated finger with each neighbour. Keep your wrist relaxed. Select a single hand for finger numbers.`}</small>
      )}
      {reading && <ReadingStaff mode={mode} notes={notes} index={result.index} />}
      {(show || done || expired) && (
        <div className="training-row">
          {notes.map((n, i) => (
            <span key={i} aria-current={i === result.index ? 'step' : undefined}>
              {i === result.index && !listening ? '▸ ' : ''}
              {label(n)}
              {mode === 'independence' && (hand === 'L' || hand === 'R') && (
                <sup>{hand === 'L' ? 5 - laneIndex(notes, n) : 1 + laneIndex(notes, n)}</sup>
              )}
            </span>
          ))}
        </div>
      )}
      {done && (
        <small>
          {assisted ? t`Assisted round` : !result.errors ? t`First try` : t`Completed with corrections`}
        </small>
      )}
      <div className="training-row">
        <button
          disabled={listening}
          onClick={() => {
            if (reading && !done) setAssisted(true)
            setDemo((n) => n + 1)
          }}
        >{t`Hear it`}</button>
        {!done && !expired && (
          <button
            aria-pressed={show}
            onClick={() => {
              if (ear || reading) setAssisted(true)
              setShow(!show)
            }}
          >
            {show ? t`Hide notes` : t`Show notes`}
          </button>
        )}
        {!expired && !(seconds && done) && (
          <button
            onClick={() => {
              setAssisted(true)
              setResult(initial)
              if (ear) setDemo((n) => n + 1)
            }}
          >{t`Retry`}</button>
        )}
        <Action primary={done || expired} onClick={() => next(done && !assisted && !result.errors)}>
          {done || expired ? t`Next` : t`Skip`}
        </Action>
      </div>
    </>
  )
}

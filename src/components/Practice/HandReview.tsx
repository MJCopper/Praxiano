import { HAND_MODEL_NAME } from '../../utils/handModelReader'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useStore } from '../../store'
import { compareHandReadings, libraryAgreement } from '../../practice/handBenchmark'
import {
  analysisKey,
  isFingerExercise,
  engineVersion,
  issues,
  locked,
  pianoPart,
} from '../../practice/handAnalysis'
import { applyPlan, makePlan, type Choices, type Mode } from '../../practice/handPlan'
import { cachedAnalysis } from '../../utils/handReadCache'
import { indexHands, type ReviewFilter } from '../../practice/handReviewIndex'
import { barOf } from '../../utils/debugTimestamp'
import { requestHandReview } from '../../practice/handPrescan'
import { playBackNote } from '../../hooks/useMidiInput'
import type { Hand, ParsedMidi } from '../../types'

export function HandReview({ editor = false }: { editor?: boolean }) {
  const song = useStore((s) => s.midi?._unmoved ?? s.midi)
  const key = useStore((s) => s.songKey)
  const [open, setOpen] = useState(false)
  if (!key || !song) return editor ? <span>Open a piano song first.</span> : null
  if (editor) return <section className="coach-options" aria-label="Hand assignment">
    <h3>Hand assignment</h3>
    <Review key={key} id={key} song={song._beforeHands ?? song} />
  </section>
  return (
    <details
      onToggle={(e) => {
        if (e.target === e.currentTarget) setOpen(e.currentTarget.open)
      }}
    >
      <summary>Hand assignment</summary>
      {open && <Review key={key} id={key} song={song._beforeHands ?? song} />}
    </details>
  )
}

function Review({ id, song }: { id: string; song: ParsedMidi }) {
  const lh = useStore((s) => s.lhMaxFingers),
    rh = useStore((s) => s.rhMaxFingers)
  const playing = useStore((s) => s.playbackState === 'playing')
  const bars = useStore((s) => s.barStarts)
  const saved = useStore((s) => s.handPlans[id])
  const part = useMemo(() => pianoPart(song), [song])
  const [mode, setMode] = useState<Mode>(saved?.mode ?? 'Original')
  const [manual, setManual] = useState<Choices>(saved?.manual ?? {})
  const [at, setAt] = useState(() => useStore.getState().currentTime)
  const [filter, setFilter] = useState<ReviewFilter>('Review')
  const [hideModel, setHideModel] = useState(false)
  const [library, setLibrary] = useState<ReturnType<typeof libraryAgreement>>()
  const [refresh, setRefresh] = useState(false)
  const [status, setStatus] = useState('')
  const [revision, reload] = useState(0)
  const timers = useRef<number[]>([])
  function stop() {
    timers.current.forEach(clearTimeout)
    timers.current = []
  }
  const handSize = useStore((s) => s.handSize)
  const limits = useMemo(() => ({ lhMaxFingers: lh, rhMaxFingers: rh, handSize }), [lh, rh, handSize])
  useEffect(() => {
    setLibrary(undefined)
  }, [saved, limits])
  const key = analysisKey(id, limits, song.fileName, song._filePath)
  const bytes = useMemo(() => cachedAnalysis(key), [key, revision])
  useEffect(() => {
    const raw = song._origRaw ?? song._raw
    if (!raw || !part || bytes) return
    if (playing) {
      setStatus('Pause playback to analyse this song.')
      return
    }
    let cancelled = false
    setStatus('Analysing hands…')
    requestHandReview(key, raw, song.fileName, song._filePath ?? '', limits)
      .then(() => {
        if (cancelled) return
        if (!cachedAnalysis(key)) throw Error()
        setStatus('')
        reload((n) => n + 1)
      })
      .catch(() => {
        if (!cancelled) setStatus('Analysis unavailable. Reopen to retry.')
      })
    return () => {
      cancelled = true
    }
  }, [key, part, bytes, song, playing])
  useEffect(() => stop, [at, filter, mode, manual, refresh, song])
  useEffect(() => {
    if (playing) stop()
  }, [playing])
  const index = useMemo(
    () =>
      part && bytes && bytes.length === part.notes.length * 3
        ? indexHands(part.notes, bytes, limits)
        : undefined,
    [part, bytes, limits],
  )
  const useSaved = !refresh && saved?.mode === mode && saved.count === part?.notes.length
  const baseline = useMemo(() => {
    if (!part || !bytes || !index) return
    if (useSaved) return saved
    return makePlan(part.notes, bytes, mode, {}, engineVersion)
  }, [part, bytes, index, mode, useSaved, saved])
  const plan = useMemo(() => baseline && { ...baseline, manual }, [baseline, manual])
  const view = useMemo(() => plan && index?.view(plan, filter), [plan, index, filter])
  const comparison = useMemo(
    () =>
      part &&
      bytes &&
      index &&
      compareHandReadings(part.notes, bytes, saved?.manual ?? {}, song._handsVerified),
    [part, bytes, index, saved, song._handsVerified],
  )
  const restore = saved && (
    <button
      onClick={() => {
        if (window.confirm('Remove your hand edits for this song?')) apply(true)
      }}
    >
      Restore original
    </button>
  )
  if (!part || !bytes || !plan || !view || !index)
    return (
      <div className="hand-review">
        <span>
          {!part
            ? 'Review is available for a two-handed piano part.'
            : bytes && !index
              ? 'The score has changed. Reopen the song to analyse it.'
              : status || 'Checking the score…'}
        </span>
        {restore}
      </div>
    )
  const { notes } = part
  const { rows, selected, changes } = view
  const { passage } = index
  const pos = view.positionAt(at)
  const group = rows[pos] ?? []
  const time = notes[group[0]]?.time ?? 0
  const bar = barOf(time, bars.length ? bars : (song._barTimes ?? []))
  const flags = group.length ? view.flagsAt(group[0]) : 0
  const fileFlags = group.reduce((f, i) => f | bytes[3 * i + 2], 0)
  function hear(hand: Hand) {
    stop()
    useStore.setState({ playbackState: 'paused' })
    passage(time).forEach((i) => {
      if (selected(i) !== hand) return
      const n = notes[i]
      timers.current.push(
        window.setTimeout(
          () => playBackNote(n.midi, Math.round(n.velocity * 127), Math.min(1600, n.duration * 1000)),
          (n.time - Math.max(0, time - 0.8)) * 1000,
        ),
      )
    })
  }
  function apply(reset = false) {
    stop()
    const s = useStore.getState()
    if (s.songKey !== id || s.noteEditorActive || s.midiEditorOpen)
      return setStatus('Close the editor first.')
    if (
      !reset &&
      view?.newRisks &&
      !window.confirm(
        `This split introduces difficult stretches, extra keys or finger conflicts at ${view.newRisks} positions. Apply anyway?`,
      )
    ) {
      setFilter('Warnings')
      setAt(view.firstRisk)
      return
    }
    const handPlans = { ...s.handPlans }
    if (reset) delete handPlans[id]
    else if (plan) handPlans[id] = plan
    else return
    const next = applyPlan(song, handPlans[id])
    if (!reset && next === song)
      return setStatus(
        'Unable to apply safely. Keep both hands populated and overlapping notes on their original tracks.',
      )
    useStore.setState({ playbackState: 'paused', handPlans })
    s.swapSongNotes(next)
    setRefresh(false)
    if (reset) {
      setManual({})
      setMode('Original')
      setFilter('Review')
      setAt(0)
    }
    setStatus(reset ? 'Original restored.' : 'Saved for this song.')
  }
  return (
    <div className="hand-review">
      <div>
        {(['Original', 'Smart', 'Reanalyse'] as const).map((m) => (
          <button
            key={m}
            aria-pressed={mode === m}
            onClick={() => {
              setMode(m)
              setRefresh(false)
              setStatus('')
              if (group.length) setAt(time)
            }}
          >
            {m}
          </button>
        ))}
      </div>
      <label>
        <input type="checkbox" checked={hideModel} onChange={(e) => setHideModel(e.currentTarget.checked)} />{' '}
        Hide model answers
      </label>
      {!hideModel && <span>{HAND_MODEL_NAME} checks hand placement with reach and movement rules.</span>}
      {isFingerExercise(song.fileName) && (
        <span>Finger exercise. Automatic suggestions preserve the written hands.</span>
      )}
      {song._handsVerified && <span>Previously approved by a player. Smart keeps these hands.</span>}
      <span>
        {mode === 'Original'
          ? 'File hands with your edits.'
          : mode === 'Smart'
            ? 'Repair clear stretches and overloaded chords.'
            : 'Predict from pitch and timing. Protected notes keep their assigned hand.'}
      </span>
      {useSaved && mode !== 'Original' && (
        <button
          onClick={() => {
            setRefresh(true)
            setStatus('Previewing new suggestions. Apply to save.')
          }}
        >
          Refresh suggestions
        </button>
      )}
      <span>
        {changes} changed notes · {view.warningCount} warnings · {rows.length} positions
      </span>
      <div>
        {(['Changes', 'Warnings', 'Review', 'All notes'] as const).map((f) => (
          <button
            key={f}
            aria-pressed={filter === f}
            onClick={() => {
              setFilter(f)
              if (group.length) setAt(time)
            }}
          >
            {f}
          </button>
        ))}
      </div>
      <div>
        <button disabled={pos <= 0} onClick={() => setAt(notes[rows[pos - 1][0]].time)}>
          Previous
        </button>
        <button
          onClick={() => {
            setAt(useStore.getState().currentTime)
            setFilter('All notes')
          }}
        >
          At playhead
        </button>
        <button disabled={pos + 1 >= rows.length} onClick={() => setAt(notes[rows[pos + 1][0]].time)}>
          Next
        </button>
      </div>
      {!!group.length && (
        <>
          <strong>
            {pos + 1} / {rows.length} · {bar ? `Bar ${bar} · ` : null}
            {time.toFixed(2)} s
          </strong>
          {fileFlags !== flags && (
            <span>File · {issues.filter((_, k) => fileFlags & (1 << k)).join(' · ') || 'No warnings'}</span>
          )}
          <span>Preview · {issues.filter((_, k) => flags & (1 << k)).join(' · ') || 'No warnings'}</span>
          {group.map((i) => {
            const n = notes[i],
              bits = bytes[3 * i],
              model = bits & 4 ? 'R' : 'L',
              rule = bits & 2 ? 'R' : 'L',
              blind = bits & 32 ? 'R' : 'L',
              evidence =
                blind !== model
                    ? 'Context override'
                    : model !== rule
                      ? 'Mixed'
                      : bytes[3 * i + 1] >= 230 && bits & 128
                        ? 'Strong agreement'
                        : 'Agreement'
            const name =
              ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'][n.midi % 12] +
              (Math.floor(n.midi / 12) - 1)
            return (
              <div key={i}>
                <span>
                  {name} · File {n.hand}
                  {!hideModel && ` · ${HAND_MODEL_NAME} ${model} · Rules ${rule} · Combined ${blind} · ${evidence}`}
                </span>
                {(['L', 'R'] as const).map((h) => (
                  <button
                    key={h}
                    disabled={locked(n) || !!(bytes[3 * i + 2] & 128)}
                    aria-label={name + ' ' + (h === 'L' ? 'left' : 'right')}
                    aria-pressed={selected(i) === h}
                    onClick={() => {
                      setManual({ ...manual, [i]: h })
                      setStatus('')
                    }}
                  >
                    {h}
                  </button>
                ))}
                {manual[i] && (
                  <button
                    onClick={() => {
                      const m = { ...manual }
                      delete m[i]
                      setManual(m)
                      setStatus('')
                    }}
                  >
                    Unlock
                  </button>
                )}
              </div>
            )
          })}
          <div>
            <button onClick={() => hear('L')}>Hear left</button>
            <button onClick={() => hear('R')}>Hear right</button>
            <button
              disabled={!group.some((i) => notes[i].hand !== selected(i))}
              onClick={() => {
                const m = { ...manual }
                for (const i of group)
                  if (!locked(notes[i]) && !(bytes[3 * i + 2] & 128)) m[i] = notes[i].hand!
                setManual(m)
                setStatus('Original hands locked here. Apply to save.')
              }}
            >
              Keep original here
            </button>
            <button
              onClick={() => {
                const m = { ...manual }
                for (const i of group) if (!locked(notes[i]) && !(bytes[3 * i + 2] & 128)) m[i] = selected(i)!
                setManual(m)
                setStatus('Selection locked. Apply to save.')
              }}
            >
              Lock selection
            </button>
          </div>
        </>
      )}
      <div>
        <button onClick={() => apply()}>Apply</button>
        {restore}
      </div>
      <span role="status">{status}</span>
      {!hideModel && comparison && comparison.reviewed > 0 && (
        <details>
          <summary>Comparison with saved decisions</summary>
          <p>
            Of {comparison.reviewed} reviewed notes, the model agrees on {comparison.modelMatches} and the
            rules agree on {comparison.ruleMatches}.
          </p>
          {comparison.strongMisses > 0 && (
            <p>High-confidence model disagreements · {comparison.strongMisses}</p>
          )}
          {!song._handsVerified && (
            <p>
              Smart fixes · {comparison.smartFixes} · Missed fixes · {comparison.missedFixes} · Unwanted
              changes · {comparison.smartRegressions}
            </p>
          )}
          <p>These figures cover reviewed notes only. They measure agreement with your choices.</p>
          <button onClick={() => setLibrary(libraryAgreement(useStore.getState().handPlans, limits))}>
            Compare saved locks across songs
          </button>
          {library && (
            <p>
              {library.songs} songs · {library.reviewed} locked notes · {library.model} model matches ·{' '}
              {library.rules} rule matches · {library.strongMisses} high-confidence disagreements.{' '}
              {library.missing} songs without cached results.
            </p>
          )}
        </details>
      )}
    </div>
  )
}

import { ScoreZoom } from './ScoreControls'
import { ScoreFingers } from './ScoreFingers'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { ScoreReference,useScoreReference } from './ScoreReference'
import { usePlayback } from '../../hooks/usePlayback'
import { ScoreBookmarks } from './ScoreBookmarks'
import { reviewing } from '../../practice/reviewState'
import { Hand, Settings2 } from 'lucide-react'
import { useStore } from '../../store'
import { t } from '../../utils/i18n'
import { useWaiting } from '../../practice/listen'
import { isAndroidApp } from '../../platform/android/runtime'
import { editLessonFromPractice, usePractice } from '../../practice/practiceMode'
import { buildScore, onTheGrid, fifthsOf, SUGGESTED_FINGER, type Score, type ScoreNote } from '../../notation/score'
import { shownFinger, useFingerHints } from '../../practice/fingerHints'
import { drawSystem, fitPage, type PageLayout, type SystemLayout } from '../../notation/draw'
import type { ScoreOptions } from '../../notation/scoreOptions'

// ── The score, Full notation (practice stage 8) ──────────────────────────────
// In place of the piano roll: both hands on two staves, like a printed page
// that stays still: the whole view light grey, the notes in Praxiano's dark ink,
// Praxiano's accent for the bar you're in and the notes you're on. Three lines show at a time; when you
// reach the bottom line, the top one turns over to the bars after it, so
// there's always music ahead, the line you've just played stays, and nothing
// scrolls. The bar you're in is lit, and the notes you're on use the accent (while
// the song waits, the notes it waits for). How it's written (as written or
// simplified, chord names, triplets, swing, two voices, pedal) is set in
// Settings › Score; above the music, a note says when the writing is rounded
// or swung.

// Praxiano's colours on a printed page: its dark ink for the music, a softer
// grey for staff and bar lines, and blue or violet for the playhead
const PAGE = { cue: '#365a8a', cueBar: 'rgba(54,90,138,0.16)', paper: '#e8e7e4', ink: '#13131c', dim: '#7c7c86', muted: '#5c5c66', chord: '#13131c', now: '#5d3aba', lit: 'rgba(135,106,231,0.24)' }

/** The practised song as a score (both hands, the chords above), and how it's written */
export function useSongScore(playback = false): { score: Score | null; tight: number; simple: boolean; options: ScoreOptions } {
  const midi = useStore(s => s.midi)
  const tracks = useStore(s => s.tracks)
  const key = useStore(s => s.detectedKey)
  const chords = useStore(s => s.chordSequence)
  const options = useStore(s => s.scoreOptions)
  const hints = useFingerHints(s => s.v)          // suggested fingering worked out again
  const hintsOn = useStore(s => s.fingerHints)
  return useMemo(() => {
    if (!midi) return { score: null, tight: 1, simple: false, options }
    const m = midi as any
    const shift = key?.transpose ?? 0
    const notes: ScoreNote[] = []
    const pedal: { down: number; up: number }[] = []
    const melodic = playback ? tracks.filter(track => !track.isDrum) : []
    const piano = melodic.filter(track => track.program >= 0 && track.program <= 7).slice(0, 2)
    const selected = piano.length ? piano : melodic.slice(0, 1)
    for (const ts of tracks) {
      if (playback ? !selected.includes(ts) : !ts.practicePart || !ts.practiceHand) continue
      const tr = midi.tracks.find(x => x.index === ts.index)
      for (const n of tr?.notes ?? []) {
        const f = shownFinger(n as { finger?: number; fingerHint?: number })
        notes.push({ midi: n.midi + shift, time: n.time, dur: n.duration, hand: ts.practiceHand ?? n.hand ?? (selected.indexOf(ts) === 1 ? 'L' : 'R'), finger: f ? f.finger + (f.suggested ? SUGGESTED_FINGER : 0) : undefined })
      }
      // the pedal, from whichever piano track carries it
      if (!pedal.length) {
        let down: number | null = null
        for (const e of tr?.sustainEvents ?? []) {
          if (e.down && down === null) down = e.time
          else if (!e.down && down !== null) { pedal.push({ down, up: e.time }); down = null }
        }
        if (down !== null) pedal.push({ down, up: midi.duration })
      }
    }
    const beatTimes: number[] = m._beatTimes ?? []
    const timeSigs = (m._timeSigMap?.length ? m._timeSigMap : [{ num: midi.timeSignatureNumerator, den: midi.timeSignatureDenominator, time: 0 }])
    const tight = onTheGrid(notes, beatTimes, timeSigs[0]?.den ?? 4)
    const simple = options.writing === 'simple' || (options.writing === 'auto' && tight < 0.85)
    const tonic = key ? (((key.semitone + shift) % 12) + 12) % 12 : 0
    const score = buildScore({
      notes, beatTimes, barStarts: m._barStarts ?? [], timeSigs, duration: midi.duration,
      keyFifths: key ? fifthsOf(tonic, key.isMinor) : 0, grid: simple ? 2 : 1,
      pedal: options.pedal ? pedal : [], chords: options.chords === 'off' ? [] : chords,
      triplets: options.triplets, swing: options.swing, voices: options.voices,
    })
    return { score, tight, simple, options }
  }, [playback, midi, tracks, key, chords, options, hints, hintsOn])
}

function pedalAtBarStart(score: Score): boolean[] {
  let down = false
  return score.bars.map(bar => {
    const startDown = down
    for (const pedal of bar.pedal ?? []) down = pedal.down
    return startDown
  })
}

/** One line of the page: drawn once per line of bars, then only lit up */
function Line({ score, from, to, width, scale, first, pedalIn, page, options, onLayout }: {
  score: Score; from: number; to: number; width: number; scale: number; first: boolean; pedalIn: boolean; page: PageLayout; options: ScoreOptions; onLayout: (l: SystemLayout) => () => void
}) {
  const tonic = useStore(s => s.detectedKey ? (s.detectedKey.semitone + (s.detectedKey.transpose ?? 0) + 120) % 12 : 0)
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (!ref.current || width < 100) return
    const bars = score.bars.slice(from, to)
    const prev = score.bars[from - 1]
    const lastOf = (h: 'R' | 'L') => prev?.[h][prev[h].length - 1]
    const colours = PAGE
    try {
      const l = drawSystem(ref.current, bars, {
        labels: options.labels, tonic, width: width / scale, fifths: score.keyFifths, pedalIn, page,
        chords: options.chords, pedal: options.pedal, fingering: options.fingering, textScale: scale,
        showTime: (b, i) => (first && i === 0) || (i === 0 ? !!prev && (prev.num !== b.num || prev.den !== b.den) : bars[i - 1].num !== b.num || bars[i - 1].den !== b.den),
        tieIn: { R: !!lastOf('R')?.tie, L: !!lastOf('L')?.tie },
        ink: colours.ink, dim: colours.dim, chordInk: colours.chord, font: getComputedStyle(document.documentElement).getPropertyValue('--font-ui').trim() || 'sans-serif',
      })
      return onLayout(l)
    } catch (e) { console.error('[score] could not draw bars', from + 1, '–', to, e) }
  }, [score, from, to, width, scale, first, pedalIn, page, options, tonic])
  return <div ref={ref} style={{ width: width / scale, transform: `scale(${scale})`, transformOrigin: '0 0', height: page.height }} />
}

export default function ScoreView({ playback = false }: { playback?: boolean } = {}) {
  const { score, simple, options } = useSongScore(playback)
  // three lines on a page of its own, two in Split (half the height)
  const practicing = usePractice(s => s.active)
  const [detached,setDetached] = useState<Window | null>(null)
  const referenceState=useScoreReference()
  const songKey=useStore(s=>s.songKey)
  const [fingerAt,setFingerAt]=useState<number>()
  useEffect(()=>setFingerAt(undefined),[songKey])
  const [reference,setReference] = useState(false)
  useEffect(() => {
    if (!detached) return
    const closed = () => setDetached(null)
    detached.addEventListener('pagehide',closed)
    return () => {
      detached.removeEventListener('pagehide',closed)
      if (!detached.closed) detached.close()
    }
  },[detached])
  function undock() {
    if (detached) { setDetached(null); return }
    const win = window.open('about:blank','praxiano-score','popup,width=1150,height=760')
    if (!win) return
    win.document.title = t`Praxiano score`
    win.document.body.style.cssText = 'margin:0;--font-ui:system-ui;font:14px system-ui;color:#13131c'
    for (const node of document.querySelectorAll('style, link[rel="stylesheet"]')) win.document.head.append(node.cloneNode(true))
    setDetached(win)
  }
  const [tools, setTools] = useState(false)
  const [zoom, setZoom] = useState(1)
  const split = usePractice(s => s.view === 'split')
  const wanted = Math.max(1, Math.round((split ? 2 : 3) / zoom))
  const { seekFromControl } = usePlayback()
  const drag = useRef<{ id: number; x: number; y: number; bar: number; time: number } | null>(null)
  const [selection, setSelection] = useState<number[]>([])
  const currentTime = useStore(s => s.currentTime)
  const holdAt = useWaiting(s => (s.holding ? s.at : null))
  const box = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  useEffect(() => {
    if (!box.current) return
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }))
    ro.observe(box.current)
    return () => ro.disconnect()
  }, [!score, detached])   // the page is there once the song is

  // lines of bars that fit the width, all given the same room
  const perLine = Math.max(1, Math.min(8, Math.floor(size.w / (250 * zoom))))
  const lines = useMemo(() => {
    if (!score) return [] as [number, number][]
    const out: [number, number][] = []
    for (let i = 0; i < score.bars.length; i += perLine) out.push([i, Math.min(score.bars.length, i + perLine)])
    return out
  }, [score, perLine])
  // every line whole, whatever the height: nothing of the bass is ever cut off
  // (in a low window one line fewer, rather than notes too small to read)
  const { fit, LINES } = useMemo(() => {
    if (!score?.bars.length || size.h <= 20) return { fit: null, LINES: wanted }
    for (let n = wanted; ; n--) {
      const p = fitPage(score, lines, { chords: options.chords !== 'off', pedal: options.pedal, fingering: options.fingering || !!options.labels && options.labels !== 'off' }, size.h - 8, n)
      if (p.scale >= 0.3 || n === 1) return { fit: p, LINES: n }
    }
  }, [score, lines, options, size.h, wanted])
  const scale = fit?.scale ?? 1

  // where the song is: the bar, and the line it's on
  const now = holdAt ?? currentTime
  const barIdx = useMemo(() => {
    const bars = score?.bars ?? []
    let low = 0, high = bars.length - 1
    while (low < high) {
      const mid = low + Math.ceil((high - low) / 2)
      if (bars[mid].start <= now + 1e-6) low = mid
      else high = mid - 1
    }
    return low
  }, [score, now])
  const cur = Math.floor(barIdx / perLine)
  const pedalStarts = useMemo(() => score && options.pedal ? pedalAtBarStart(score) : [], [score, options.pedal])
  // the page: the line before, this one and the next, each in its own place
  // (line j always on slot j mod LINES), so reaching the bottom line turns the
  // top one over to the bars after it, and the lines stay where they are. Two
  // lines (Split): this one and the next, the one just played turning over.
  const from = Math.max(0, Math.min(LINES >= 3 ? cur - 1 : cur, lines.length - LINES))
  const slots = Array.from({ length: LINES }, (_, k) => {
    for (let j = from; j < from + LINES; j++) if (j % LINES === k && j < lines.length) return j
    return null
  })

  // where each drawn line's notes sit (a fresh set for each new score or page)
  const layouts = useMemo(() => ({ current: new Map<number, SystemLayout>() }), [score, fit])
  const [, bump] = useState(0)
  // Only change the elements whose highlight changed, in this score.
  const highlighted = useRef(new Set<SVGElement>())
  useLayoutEffect(() => {
    const line = layouts.current.get(cur)
    const next = new Set<SVGElement>()
    if (line) {
      const latest = { R: -Infinity, L: -Infinity }
      for (const note of line.notes) {
        if (note.time <= now + 0.02 && note.time > latest[note.hand]) latest[note.hand] = note.time
      }
      for (const note of line.notes) {
        if (note.el && Math.abs(note.time - latest[note.hand]) < 1e-6) next.add(note.el)
      }
    }
    for (const element of highlighted.current) if (!next.has(element)) element.classList.remove('score-now')
    for (const element of next) if (!highlighted.current.has(element)) element.classList.add('score-now')
    highlighted.current = next
  })

  if (!score) return null
  const bars = score.bars
  function locate(x: number, y: number) {
    const line = box.current?.ownerDocument.elementFromPoint(x, y)?.closest<HTMLElement>('[data-score-line]')
    if (!line || !box.current?.contains(line) || !line.dataset.scoreLine) return
    const layout = layouts.current.get(Number(line.dataset.scoreLine))
    if (!layout) return
    const px = (x - line.getBoundingClientRect().left) / scale
    const bar = layout.bars.find(b => px >= b.x && px <= b.x + b.w)
    if (!bar || !bars[bar.n - 1]) return
    let time = bars[bar.n - 1].start
    let distance = 30 / scale
    for (const n of layout.notes) {
      if (n.x < bar.x || n.x > bar.x + bar.w) continue
      const d = Math.abs(n.x - px)
      if (d < distance) { distance = d; time = n.time }
    }
    return { bar: bar.n, time }
  }
  const colours = PAGE
  const playheadColour = practicing ? colours.cue : colours.now
  const lit = layouts.current.get(cur)?.bars.find(b => b.n === barIdx + 1)
  const litSlot = slots.indexOf(cur)
  const note: CSSProperties = { fontSize: 12, color: 'var(--text-default)', fontFamily: 'var(--font-ui)', minWidth: 0 }

  const sheet = (
    <div style={{ position: 'absolute', inset: 0, color: PAGE.ink, background: PAGE.paper, display: 'flex', flexDirection: 'column', zIndex: 5 }}>
      <style>{`.score-sheet svg text { fill: ${colours.ink}; } .score-now path, .score-now rect, .score-now text { fill: ${playheadColour} !important; stroke: ${playheadColour} !important; }`}</style>
      <div className="score-controls">
        <button aria-label={t`Score tools`} title={t`Score tools`} aria-expanded={tools} onClick={()=>setTools(!tools)}><Settings2 size={17}/></button>
        {practicing && <button aria-label={t`Edit fingers`} title={t`Edit fingers`} aria-pressed={!tools && fingerAt!==undefined}
          onClick={() => { setTools(false); setFingerAt(fingerAt ?? now) }}><Hand size={17}/></button>}
        <ScoreZoom value={zoom} change={setZoom}/>
        <select aria-label={t`Score labels`} value={options.labels ?? 'off'}
          onChange={e => {useStore.getState().setScoreOptions({ labels: e.target.value as ScoreOptions['labels'] }); e.target.blur()}}>
          <option value="off">{t`Standard notation`}</option>
          <option value="names">{t`Note names`}</option>
          <option value="degrees">{t`Scale degrees`}</option>
        </select>
      </div>
      <div className="score-tools" hidden={!tools}>
        <button onClick={() => useStore.getState().openSettingsWindow('practice', 'score')}>{t`Score settings`}</button>
        {!isAndroidApp && <>
          <button onClick={undock}>{detached ? t`Dock score` : t`Pop out score`}</button>
          <button aria-pressed={reference} onClick={() => setReference(!reference)}>{t`PDF and notes`}</button>
        </>}
        {practicing && !isAndroidApp && <button onClick={() => editLessonFromPractice()}>{t`Edit lesson`}</button>}
        <ScoreBookmarks key={songKey} bar={barIdx + 1} jump={n => { if (!reviewing() && bars[n - 1]) seekFromControl(bars[n - 1].start) }} />
        {practicing && <span style={{ ...note, color: colours.cue }}>{t`Blue marks your place in the score.`}</span>}
        {score.swing && <span style={note}>{t`Swing: the eighths are written straight and played long-short.`}</span>}
        {simple && <span style={note}>{t`Many notes here fall between the sixteenths (played in by hand), so the timing is rounded to eighths to read clearly: the score won't match every note exactly.`}</span>}
      </div>
      {practicing && fingerAt!==undefined && <ScoreFingers key={songKey} time={fingerAt} hidden={tools} close={()=>setFingerAt(undefined)}/> }
      <div style={{display:'flex',flex:1,minHeight:0}}>
      {reference && <ScoreReference state={referenceState} />}
      <div ref={box} className="score-sheet" data-score-sheet
        title={t`Tap a note to seek. Drag across bars to loop.`}
        onPointerDown={e => {
          if (e.button !== 0 || !e.isPrimary || reviewing()) return
          const start = locate(e.clientX, e.clientY)
          if (!start) return
          drag.current = { ...start, id: e.pointerId, x: e.clientX, y: e.clientY }
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerMove={e => {
          const start = drag.current
          if (!start || start.id !== e.pointerId || Math.hypot(e.clientX-start.x, e.clientY-start.y) < 8) return
          const end = locate(e.clientX, e.clientY)
          if (end) setSelection([Math.min(start.bar, end.bar), Math.max(start.bar, end.bar)])
        }}
        onLostPointerCapture={() => { drag.current = null; setSelection([]) }}
        onPointerUp={e => {
          const start = drag.current
          if (!start || start.id !== e.pointerId || reviewing()) return
          drag.current = null
          setSelection([])
          if (Math.hypot(e.clientX-start.x, e.clientY-start.y) < 8) { if (practicing && !tools && fingerAt!==undefined) setFingerAt(start.time); else seekFromControl(start.time); return }
          const end = locate(e.clientX, e.clientY)
          const s = useStore.getState()
          if (!end || !s.midi) return
          const a = bars[Math.min(start.bar, end.bar) - 1]?.start
          const b = bars[Math.max(start.bar, end.bar)]?.start ?? s.midi.duration
          if (a === undefined || a >= b) return
          s.setLoopRegionEnabled(true)
          s.setLoopRegion(a, b)
          s.setLoopRegionActive(true)
          seekFromControl(a)
        }}
        style={{ touchAction: 'none', userSelect: 'none', cursor: 'pointer', flex: 1, minHeight: 0, position: 'relative', overflow: 'hidden', borderTop: `1px solid ${PAGE.dim}55` }}>
        {fit && slots.map((j, k) => {
          const page = fit.lines[j ?? 0]
          return (
          <div key={k} data-score-line={j ?? ''} style={{ position: 'absolute', left: 6, right: 6, top: 4 + (fit.staffY[k] - page.upperTop) * scale, height: page.height * scale, transition: 'opacity .25s', opacity: j === null ? 0 : 1, pointerEvents: j === null ? 'none' : 'auto' }}>
            {j !== null && selection.length > 0 && layouts.current.get(j)?.bars.map(b =>
              b.n >= selection[0] && b.n <= selection[1] && <div key={b.n} style={{ position: 'absolute', left: b.x * scale,
                width: b.w * scale, insetBlock: 0, background: PAGE.lit, pointerEvents: 'none' }} />)}
            {k === litSlot && lit && (
              <div style={{ position: 'absolute', left: lit.x * scale, width: lit.w * scale, top: (page.upperTop - 14) * scale, height: (page.lowerTop + 54 - page.upperTop) * scale, background: practicing ? colours.cueBar : colours.lit, borderRadius: 4 }} />
            )}
            {j !== null && (
              <Line score={score} from={lines[j][0]} to={lines[j][1]} width={size.w - 12} scale={scale} first={j === 0} pedalIn={pedalStarts[lines[j][0]] ?? false} page={page} options={options}
                onLayout={l => {
                  layouts.current.set(j, l)
                  bump(x => x + 1)
                  return () => { if (layouts.current.get(j) === l) layouts.current.delete(j) }
                }} />
            )}
          </div>
          )
        })}
      </div>
      </div>
    </div>
  )
  return detached && !detached.closed ? createPortal(sheet,detached.document.body) : sheet
}

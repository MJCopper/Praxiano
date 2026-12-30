import { shownFinger } from '../../practice/fingerHints'
import { useEffect, useMemo, useRef } from 'react'
import { useMentor, adjustStage, mistakes } from '../../practice/mentor'
import { useStore } from '../../store'
import { usePractice, practisedHand } from '../../practice/practiceMode'
import { currentSession, practiseBars, useSession } from '../../practice/session'
import { phraseBars } from '../../practice/lessonMaker'
import { useFeedback, eligible } from '../../practice/roundFeedback'
import { allTakes, cachedHistory } from '../../practice/history'
import { noteAccuracy, type TakeRecord } from '../../practice/take'
import { getNoteName } from '../../utils/noteNames'
import { t } from '../../utils/i18n'
import { useWaiting } from '../../practice/listen'

export function MentorOptions() {
  const m = useMentor()
  const midi = useStore((s) => s.midi)
  const starts = useStore((s) => s.barStarts)
  const ranges = useMemo(
    () =>
      midi
        ? phraseBars(
            midi.tracks.filter((t) => !t.isDrum).flatMap((t) => t.notes),
            starts,
            midi.duration,
          )
        : [],
    [midi, starts],
  )
  return (
    <>
      <select
        aria-label={t`Phrase loop`}
        value=""
        onChange={(e) => {
          const r = ranges[+e.target.value]
          if (!r) return
          const at = practiseBars(r.from, r.to)
          if (at !== null) useStore.setState({ currentTime: at })
        }}
      >
        <option value="" disabled>{t`Loop a musical phrase`}</option>
        {ranges.map((r, i) => (
          <option key={i} value={i}>{t`Bars ${r.from}–${r.to}`}</option>
        ))}
      </select>
      <label>
        <input
          type="checkbox"
          checked={m.memory}
          onChange={() => useMentor.setState({ memory: !m.memory, stage: 0 })}
        />
        {t`Memory practice · fade hints after clean passes`}
      </label>
      <label>
        <input
          type="checkbox"
          checked={m.adaptive}
          onChange={() => useMentor.setState({ adaptive: !m.adaptive })}
        />
        {t`Adaptive accompaniment · Auto left in Wait`}
      </label>
      <label>
        <input type="checkbox" checked={m.follow} onChange={() => useMentor.setState({ follow: !m.follow })} />
        {t`Follow my timing between Wait cues`}
      </label>
      <label>
        {t`Ghost`}
        <select value={m.ghost} onChange={(e) => useMentor.setState({ ghost: e.target.value as typeof m.ghost })}>
          <option value="off">{t`Off`}</option>
          <option value="previous">{t`Previous performance`}</option>
          <option value="best">{t`Best performance`}</option>
        </select>
      </label>
    </>
  )
}
export function Analysis({ take }: { take: TakeRecord }) {
  const midi = useStore((s) => s.midi)
  const hints = useMemo(() => {
    const misses = take.played?.filter((e) => e[3] === 2).slice(0, 40)
    if (!misses?.length || !midi) return []
    const results = new Set<string>()
    for (const track of midi.tracks) {
      if (track.isDrum) continue
      for (const [time, key] of misses) {
        let lo = 0,
          hi = track.notes.length
        while (lo < hi) {
          const mid = (lo + hi) >>> 1
          if (track.notes[mid].time < time - 0.004) lo = mid + 1
          else hi = mid
        }
        for (let i = lo; i < track.notes.length && track.notes[i].time < time + 0.004; i++) {
          const n = track.notes[i]
          const finger = shownFinger(n)?.finger
          if (n.midi !== key || !finger || !n.hand || (take.hand !== 'B' && n.hand !== take.hand)) continue
          results.add(n.hand + ' ' + getNoteName(key, 'english') + (Math.floor(key / 12) - 1) + ' → ' + finger)
          if (results.size >= 4) return [...results]
        }
      }
    }
    return [...results]
  }, [midi, take])
  if (!take.played?.length || take.input === 'mic') return null
  const r = mistakes(take)
  return (
    <small>
      {t`Errors near chords ${r.chords} · after leaps ${r.leaps} · repeated pitch ${r.repeated}`}
      {!take.wait && <> · {t`Early ${r.early} · Late ${r.late}`}</>}
      {hints.length > 0 && (
        <div>
          {t`Suggested fingers for missed notes`} · {hints.join(' · ')}
        </div>
      )}
      {r.leaps > 0 && (
        <div>{t`Practise the jump slowly, checking the landing finger before increasing speed.`}</div>
      )}
      {r.chords > 0 && <div>{t`Play each hand separately, then check the chord shape in Wait.`}</div>}
    </small>
  )
}
export function useMentorSession(hidden: boolean) {
  const m = useMentor()
  const round = useFeedback((s) => s.round)
  const song = useStore((s) => s.songKey)
  const previous = useRef(round)
  const hand = usePractice((s) => s.hand)
  const loop = useStore((s) => (s.loopRegionActive ? s.loopStart : null))
  const end = useStore((s) => (s.loopRegionActive ? s.loopEnd : null))
  useEffect(() => {
    useMentor.setState({ stage: 0 })
    return () => {
      useMentor.setState({ stage: 0 })
    }
  }, [song, hand, loop, end])
  useEffect(() => {
    if (previous.current === round) return
    previous.current = round
    if (!round || !eligible(round)) return
    const score = noteAccuracy(round.counts)!
    if (m.memory) useMentor.setState((s) => ({ stage: adjustStage(s.stage, score) }))
    const p = usePractice.getState()
    if (
      m.adaptive &&
      p.way === 'practise' &&
      p.waitOn &&
      !p.ramp &&
      !p.lesson &&
      !p.onlyHand &&
      (round.hand === 'R' || round.hand === 'B') &&
      p.hand !== 'L'
    ) {
      if (score < 80) useStore.setState({ practiceAutoLeftHand: true })
      else if (score >= 95) useStore.setState({ practiceAutoLeftHand: false })
    }
  }, [round])
  useEffect(() => {
    if (!m.memory || hidden) return
    const el = document.querySelector<HTMLElement>('[data-piano-roll-area]')
    if (!el) return
    el.dataset.memory = String(m.stage)
    return () => {
      delete el.dataset.memory
    }
  }, [m.stage, m.memory, hidden])
  useEffect(() => {
    if (!m.adaptive) return
    const original = useStore.getState().practiceAutoLeftHand
    return () => useStore.setState({ practiceAutoLeftHand: original })
  }, [m.adaptive, song])
}
export function Mentor() {
  const m = useMentor()
  const round = useFeedback((s) => s.round)
  const midi = useStore((s) => s.midi)
  const song = useStore((s) => s.songKey)
  return (
    <>
      {m.memory && <small className="coach-live">{t`Memory level ${m.stage} of 3`}</small>}
      {m.ghost !== 'off' && midi && <Ghost key={song} best={m.ghost === 'best'} round={round} />}
    </>
  )
}
function Ghost({ best, round }: { best: boolean; round: TakeRecord | null }) {
  const at = useStore((s) => Math.floor(s.currentTime * 20) / 20)
  const hand = usePractice((s) => s.hand)
  const wait = usePractice((s) => s.waitOn)
  const loop = useStore((s) => (s.loopRegionActive ? s.loopStart : null))
  const end = useStore((s) => (s.loopRegionActive ? s.loopEnd : null))
  const auto = useStore((s) => s.practiceAutoLeftHand)
  const loaded = useSession((s) => s.hasLog)
  const notes = useMemo(() => {
    const { song, session } = currentSession()
    const takes = [...allTakes(song ? cachedHistory(song) : null, session?.id), ...(session?.takes ?? [])].filter(
      (k) =>
        k.hand === practisedHand() &&
        k.wait === wait &&
        k.input !== 'mic' &&
        k.played?.length &&
        (!best || eligible(k)) &&
        (loop === null ? k.passage?.kind === 'song' : k.passage?.from === loop && k.passage?.to === end),
    )
    takes.sort((a, b) => (best ? (noteAccuracy(b.counts) ?? 0) - (noteAccuracy(a.counts) ?? 0) : 0) || b.at - a.at)
    return takes[0]?.played?.filter((n) => n[3] !== 2).sort((a, b) => a[0] - b[0])
  }, [round, best, hand, wait, loop, end, auto, loaded])
  let l = 0,
    h = notes?.length ?? 0
  while (l < h) {
    const mid = (l + h) >> 1
    if (notes![mid][0] < at - 0.12) l = mid + 1
    else h = mid
  }
  const holding = useWaiting((s) => s.at)
  return (
    <div className="coach-live" style={{ pointerEvents: 'none' }}>
      {best ? t`Best` : t`Previous`} ·{' '}
      {notes
        ? notes.slice(l, l + 6).map(([time, n, , kind], i) => (
            <span
              key={i}
              style={{ opacity: time > (holding ?? at) + 0.12 ? 0.55 : 1, color: kind ? '#ff9088' : '#9eeaff' }}
            >
              {getNoteName(n, 'english')}
              {Math.floor(n / 12) - 1}{' '}
            </span>
          ))
        : t`No saved notes`}
    </div>
  )
}

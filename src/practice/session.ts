import { tempoRatio, guideAudio } from '../piano/mode'
import {blockId} from '../store/curriculum'
import {useFeedback, emptyLive, nextLive, difficultBar} from './roundFeedback'
import {evaluateTempo} from './tempoRule'
import {acoustic} from './acoustic'
import { currentCheckpoint } from './checkpoints'
import { lessonSteps, progressAfterTake } from './lessonProgress'
import { prepareLessonStep } from './guidedPractice'
import { play } from '../hooks/usePlayback'
import { create } from 'zustand'
import { useStore } from '../store'
import { barOf } from '../utils/debugTimestamp'
import { automaticLeftOn, usePractice, practisedHand, metronomeAllowed, speedPercent, setSpeedPercent, setTrialCard } from './practiceMode'
import { takingKeys, onTake, freshTake, currentMatcher, useListen, useWaiting, heardSongTime } from './listen'
import { onPlayedKey } from '../piano/noteLifecycle'
import { useReview } from './reviewState'
import { waitingOn } from './waiting'
import { buildTake, worthKeeping, cleanTake, rampAfterRound, RAMP_START, type TakeRecord, type TakeEnd, type TakeInput, type Hold, type PlayedLog } from './take'
import { howItWent, type HowItWent } from './words'
import { t, currentLanguage } from '../utils/i18n'
import { loadHistory, saveSession, cachedHistory, allTakes, type SessionRecord } from './history'
import { sameSongSwap } from './handsApart'

// ── A practice session (practice stage 4) ────────────────────────────────────
// From going into practice mode on a song until leaving it or opening another:
// every take's numbers kept for the song (practice/history.ts). When you stop,
// a few words on how it went (practice/words.ts), unless switched off in
// Settings › Practice mode. Speed up gradually raises the tempo after clean
// rounds of the loop.

export interface Card extends HowItWent { take: TakeRecord; when?: string }   // when: an earlier day's, not this session's
export type SessionTab = 'overview' | 'review' | 'progress'
interface SessionUi {
  card: Card | null
  cardOpen: boolean        // Overview is showing (opened from SESSION in the header, or with Stop)
  cardNew: boolean         // words not read yet: SESSION pulses
  ramp: { streak: number; failures?:number; context?:string; outcome?:string } // clean rounds in a row at this speed (Speed up gradually)
  hasLog: boolean          // the song has takes kept (earlier days, or this session): SESSION opens
  lastTab: SessionTab      // the page you last looked at: the panel opens there again
  returnToLog: boolean     // Review or Progress was opened from the card: closing it brings the card back
}
export const useSession = create<SessionUi>(() => ({ card: null, cardOpen: false, cardNew: false, ramp: { streak: 0 }, hasLog: false, lastTab: 'overview', returnToLog: false }))
/** Overview: open or close the card (read: no more pulsing).
 *  With nothing played yet this session, it opens on the last take kept. */
export function toggleCard(open = !useSession.getState().cardOpen): void {
  if (open && !useSession.getState().card) lastTimeCard()
  useSession.setState({ cardOpen: open && !!useSession.getState().card, cardNew: false })
}
/** The card for the last take kept for this song (an earlier day) */
function lastTimeCard(): void {
  const all = song ? allTakes(cachedHistory(song)) : []
  if (!all.length) return
  // allTakes returns a fresh array. Extract the latest without sorting
  // the entire history or assuming synced takes arrived in time order.
  let latest = 0
  for (let i = 1; i < all.length; i++) if (all[i].at > all[latest].at) latest = i
  const [last] = all.splice(latest, 1)
  const words = howItWent(last, { earlier: all, session: [last], metronome: metronomeAllowed() })
  const when = new Date(last.at).toLocaleDateString(currentLanguage, { day: 'numeric', month: 'long' })
  useSession.setState({ card: { ...words, take: last, when: t`Last time you played it, ${when}` } })
}
/** Review or Progress takes the card's place: remember to come back to it */
export function leaveLogFor(): void {
  const s = useSession.getState()
  useSession.setState({ cardOpen: false, returnToLog: s.cardOpen || s.returnToLog })
}
/** Review or Progress closed: the card again, if that's where they came from */
export function backToLog(): void {
  if (!useSession.getState().returnToLog) return
  useSession.setState({ returnToLog: false })
  if (usePractice.getState().active) toggleCard(true)
}

interface Open {
  from: number; maxTo: number
  activeMs: number; activeSince: number | null
  holds: Hold[]; holdStart: { perf: number; bar: number } | null
  played: PlayedLog
  unstable?:boolean
  setup: ReturnType<typeof takeSetup>
  retryAt?: number
  started: boolean
}

let song: string | null = null
let session: SessionRecord | null = null
let open: Open | null = null
let stretchFrom = 0            // the first take since Play
let stretchOpen = false
let rampedTo: number | null = null
let speedBeforeRamp: number | null = null   // the speed before Speed up gradually took over

const ratio = () => { const s = useStore.getState(); return tempoRatio(s.bpm, s.originalBpm) }
const bar = (t: number) => barOf(t, useStore.getState().barStarts) ?? 1
const r3 = (x: number) => Math.round(x * 1000) / 1000

function startSession() {
  useFeedback.setState({live:emptyLive,round:null,drill:null})
  const s = useStore.getState()
  song = s.midi?._filePath ?? null
  session = { id: Date.now(), notes: currentMatcher()?.expected.length ?? 0, takes: [] }
  stretchFrom = 0; stretchOpen = false; rampedTo = null
  useSession.setState({ card: null, cardOpen: false, cardNew: false, ramp: { streak: 0 }, hasLog: false, lastTab: 'overview', returnToLog: false })
  const forSong = song
  if (forSong) void loadHistory(forSong).then(h => { if (song === forSong && h.sessions.some(s => s.takes.length > 0)) useSession.setState({ hasLog: true }) })
}

function takeSetup(at: number) {
  const s = useStore.getState()
  const p = usePractice.getState()
  const loop = s.loopRegionActive && s.loopStart !== null && s.loopEnd !== null
  const from = loop ? s.loopStart! : at
  const to = loop ? s.loopEnd! : s.midi?.duration ?? at
  const kind = loop ? 'loop' : at <= 1e-6 ? 'song' : 'section'
  const atBar = (time: number) => barOf(time, s.barStarts) ?? 1
  const reach = useListen.getState().reach
  const rule=p.lesson?.step==='ramp'?p.lesson.tempoRule:p.tempoRule
  const meta: TakeInput['meta'] = {
    blockId:blockId(),
    ...(rule&&p.ramp?{tempoRule:rule}:{}),
    ...(acoustic()?{input:'mic' as const}:{}),
    assisted: guideAudio(p) || automaticLeftOn() || p.guidedHand === 'L',
    way: p.way, hand: practisedHand(), level: p.level, wait: waitingOn(), ramp: p.way === 'practise' && p.ramp,
    passage: { kind, from, to, fromBar: atBar(from), toBar: atBar(Math.max(from, to - 1e-3)) },
    ...(reach ? { keyboard: { low: reach.low, high: reach.high } } : {}),
  }
  return { meta, atBar, lesson: p.lesson, ratio: ratio(), trial: p.trial, matcher: currentMatcher() }
}

function openTake(at: number) {
  useFeedback.setState({live:emptyLive})
  sounding.clear()
  const started = takingKeys()
  const now = performance.now()
  const cue = useWaiting.getState()
  open = {
    from: at, maxTo: at, activeMs: 0, activeSince: started ? now : null,
    holds: [], holdStart: cue.holding ? { perf: now, bar: bar(cue.at ?? at) } : null,
    played: [], setup: takeSetup(at), started,
  }
}

function closeTake(why: TakeEnd) {
  const o = open
  open = null
  const m = o?.setup.matcher
  if (!o || !m || !o.started || !session) return
  const now = performance.now()
  if (o.activeSince !== null) o.activeMs += now - o.activeSince
  if (o.holdStart) o.holds.push({ bar: o.holdStart.bar, sec: (now - o.holdStart.perf) / 1000 })
  const passage = o.setup.meta.passage!
  const finished = why === 'end' || why === 'loop'
  const from = Math.max(passage.from, o.from)
  const to = finished ? passage.to : Math.max(from, Math.min(o.maxTo, passage.to))
  const summary = m.summary({ from, to: passage.to })
  const eligible = m.coverage(passage.from, passage.to)
  const coverage = { ...eligible, complete: finished && eligible.expected > 0 && summary.hit + summary.missed >= eligible.expected }
  const k = buildTake({
    summary, ratio: o.setup.ratio, from, to, barOf: o.setup.atBar, realSec: o.activeMs / 1000,
    holds: o.holds, played: o.played, end: why, at: Date.now(), meta: { ...o.setup.meta, coverage },
  })
  if (k.speed!==speedPercent()||o.unstable)k.unstable=true
  if (!worthKeeping(k)) return
  k.bestStreak=useFeedback.getState().live.best
  if(o.setup.trial){
    if(finished)useFeedback.setState({round:{...k,trial:true}})
    return
  }
  const guide = o.setup.lesson
  if (guide && guide === usePractice.getState().lesson && guide.revision === useStore.getState().songKey) {
    const progress = progressAfterTake(guide, k, session.id + '/' + session.takes.length)
    if (why === 'pause') {
      const at = useStore.getState().currentTime
      if (at >= guide.start && at < guide.end) progress.cue = at
    }
    // The checkpoint owns the full passage index. Avoid duplicating it in every take.
    k.lesson = { ...progress, marks: undefined }
    usePractice.setState({ lesson: progress })
    if (why === 'end' && o.retryAt !== undefined && usePractice.getState().retry === 'bar' && k.counts.hit + k.counts.extra > 0) {
      queueMicrotask(() => {
        const p = usePractice.getState()
        if (p.active && p.retry === 'bar' && p.lesson === progress && !useReview.getState().open &&
          prepareLessonStep(progress.step, { ...progress, cue: progress.start })) play()
      })
    } else if (progress.ready && (usePractice.getState().autoAdvance || usePractice.getState().expandLoop)) {
      queueMicrotask(() => {
        const practice = usePractice.getState()
        if (!practice.active || practice.lesson !== progress || useReview.getState().open) return
        if (practice.expandLoop && progress.loop) {
          const { barStarts, midi } = useStore.getState()
          if (!midi) return
          const start = Math.min(progress.start, barStarts[Math.max(0, passage.fromBar - 2)] ?? 0)
          const end = Math.max(progress.end, Math.min(midi.duration, barStarts[passage.toBar + 1] ?? midi.duration))
          if (start < progress.start || end > progress.end) {
            if (prepareLessonStep(progress.step, { ...progress, start, end, cue: start, streak: 0, ready: false })) play()
            return
          }
        }
        if (!practice.autoAdvance) return
        const steps = lessonSteps(practice.onlyHand)
        const next = steps[steps.indexOf(progress.step) + 1]
        if (next && prepareLessonStep(next)) play()
      })
    }
  }
  const feedback=useFeedback.getState()
  if(finished){
    useFeedback.setState({round:k})
    if(feedback.autoBar&&!guide&&!k.ramp&&k.way==='practise'&&k.passage?.kind==='song'){
      const owner=session,position=useStore.getState().currentTime
      const bar=difficultBar(k,[...allTakes(song?cachedHistory(song):null,owner.id),...owner.takes])
      if(bar!==null)setTimeout(()=>{
        const p=usePractice.getState(),s=useStore.getState()
        if(session!==owner||!p.active||p.lesson||p.ramp||p.way!==k.way||practisedHand()!==k.hand||
          waitingOn()!==k.wait||takingKeys()||s.currentTime!==position||s.loopRegionActive||useReview.getState().open||
          !useFeedback.getState().autoBar||useFeedback.getState().round!==k)return
        const at=practiseBars(bar,bar)
        if(at!==null){
          useFeedback.setState({drill:bar,round:null})
          useStore.setState({currentTime:at})
          play()
        }
      },350)
    }
  }
  k.syncId ??= crypto.randomUUID()
  session.takes.push(k)
  useSession.setState({ hasLog: true })
  const checkpoint = k.lesson && usePractice.getState().lesson
  if (song) void saveSession(song, { ...session, takes: [...session.takes] },
    checkpoint ? (finished ? checkpoint : currentCheckpoint(checkpoint)) : undefined)
  // Speed up gradually: a round of the loop, or the song played to its end
  if(!k.ramp)return
  if(!finished || (guide&&!k.lesson) || k.lesson?.outcome==='settings' || k.unstable || k.input==='mic'){
    useSession.setState({ramp:{streak:0}})
    return
  }
  const last=useSession.getState().ramp
  const context=JSON.stringify([k.hand,k.wait,k.passage,k.assisted,k.speed,k.tempoRule,k.keyboard])
  const same=context===last.context
  const streak=guide?.streak??(same?last.streak:0)
  const result=k.tempoRule
    ? k.lesson
      ? {speed:k.lesson.speed,streak:k.lesson.streak,failures:k.lesson.difficultRounds,outcome:k.lesson.outcome}
      : evaluateTempo(k.tempoRule,k,streak,same?last.failures??0:0)
    : {...rampAfterRound({speed:k.speed,streak},k.lesson?k.lesson.streak>0:
        !!coverage.complete && passage.kind!=='section' && k.from<=passage.from+1e-6 && cleanTake(k),k.lesson?.rounds),
        failures:0,outcome:undefined}
  useSession.setState({ramp:{streak:result.streak,failures:result.failures,context,outcome:result.outcome}})
  if(result.speed===k.speed)return
  rampedTo=result.speed
  const owner=session, ownerLesson=usePractice.getState().lesson
  setTimeout(()=>{
    const p=usePractice.getState()
    if(session!==owner||!p.ramp||p.lesson!==ownerLesson||speedPercent()!==k.speed)return
    setSpeedPercent(result.speed)
    const actual=speedPercent()
    if(p.lesson){
      const lesson={...p.lesson,outcome:actual<k.speed?'slower' as const:'raised' as const,speed:actual,streak:0,difficultRounds:0}
      usePractice.setState({lesson})
      if(open)open.setup.lesson=lesson
    }
    if(open){open.setup.ratio=ratio();open.unstable=false}
  },0)
}

/** Stopped (not waiting for you): the takes since Play, in words */
function stretchEnded() {
  stretchOpen = false
  if (useReview.getState().open) return
  // trying a song as it is: the card says what's missing instead of how it went
  if (usePractice.getState().trial) {
    if(!useFeedback.getState().round?.trial)setTrialCard(true)
    return
  }
  if (!session || !useStore.getState().practiceSummaryEnabled) return
  const takes = session.takes.slice(stretchFrom)
  const subject = [...takes].reverse().find(k => k.end === 'loop') ?? takes[takes.length - 1]
  if (!subject) return
  const earlier = [...allTakes(song ? cachedHistory(song) : null, session.id), ...session.takes.slice(0, stretchFrom)]
  const words = howItWent(subject, { earlier, session: session.takes.slice(stretchFrom), rampedTo, metronome: metronomeAllowed() })
  useSession.setState({ card: { ...words, take: subject }, cardNew: true })
}

function retryPassage(attempt: Open) {
  const p = usePractice.getState()
  if (attempt !== open || !p.active || !p.lesson || p.retry === 'continue' || !takingKeys() || useReview.getState().open) return
  const step = p.lesson.step
  const played = attempt.played.some(note => note[3] !== 2)
  closeTake('jump')
  const progress = usePractice.getState().lesson
  if (!progress || !prepareLessonStep(step, { ...progress, cue: progress.start, ready: false, streak: 0 })) return
  // When nobody is playing, leave a continuous exercise stopped instead of retrying forever.
  if (played || waitingOn()) play()
}

// ── Wiring ───────────────────────────────────────────────────────────────────
onTake(e => {
  // the review plays passages over: none of that is practice
  if (useReview.getState().open) { open = null; return }
  if (e.type === 'start') { if (open) closeTake('jump'); openTake(e.at); return }
  if (e.type === 'end') { closeTake(e.why); return }
  if (!open) return
  const o = e.o
  useFeedback.setState(s=>({live:nextLive(s.live,o,o.kind==='hit'?Math.round(o.offset/ratio()*1000):0,!!open?.setup.meta.wait,performance.now())}))
  if (o.kind === 'hit') open.played.push([r3(o.played.time), o.played.midi, o.played.vel ?? 0, 0, Math.round(o.offset / ratio() * 1000)])
  else if (o.kind === 'extra') open.played.push([r3(o.played.time), o.played.midi, o.played.vel ?? 0, 1, 0])
  else open.played.push([r3(o.exp.time), o.exp.midi, 0, 2, 0, r3(o.exp.dur ?? 0.25)])
  if (o.kind !== 'missed') sounding.set(o.played.midi, open.played.length - 1)
  const practice = usePractice.getState()
  if (o.kind !== 'hit' && practice.lesson && practice.retry !== 'continue' && open.retryAt === undefined) {
    const attempt = open
    const time = o.kind === 'missed' ? o.exp.time : o.played.time
    const nextBar = useStore.getState().barStarts[bar(time)]
    if (practice.retry === 'bar' && nextBar !== undefined && nextBar < practice.lesson.end) {
      attempt.retryAt = nextBar
    } else if (practice.retry === 'now') {
      attempt.retryAt = Infinity
      queueMicrotask(() => retryPassage(attempt))
    } else {
      attempt.retryAt = practice.lesson.end
    }
  }
})
// how long each played note was held, for hearing it again in the review
const sounding = new Map<number, number>()   // key → its entry in open.played
onPlayedKey(k => {
  if (k.on || !open) return
  const i = sounding.get(k.note)
  if (i === undefined) return
  sounding.delete(k.note)
  const e = open.played[i]
  if (e) e[5] = r3(Math.max(0.05, heardSongTime(k.at) - e[0]))
})

let stopTimer: ReturnType<typeof setTimeout> | null = null
function activity() {
  const active = takingKeys()
  if (open) {
    const now = performance.now()
    if (active && !open.started) {
      open.started = true
      open.setup = takeSetup(open.from)
    }
    if (active && open.activeSince === null) open.activeSince = now
    if (!active && open.activeSince !== null) { open.activeMs += now - open.activeSince; open.activeSince = null }
  }
  if (!usePractice.getState().active || useReview.getState().open) return
  if (active) {
    if (stopTimer) { clearTimeout(stopTimer); stopTimer = null }
    if (!stretchOpen) {
      useFeedback.setState({round:null})
      stretchOpen = true
      rampedTo = null
      // playing again: the card closes (the last words stay under SESSION)
      if (useSession.getState().cardOpen) useSession.setState({ cardOpen: false })
      if (!open) freshTake()
      stretchFrom = session?.takes.length ?? 0
    }
    return
  }
  if (!stretchOpen || stopTimer) return
  // a moment's grace: the loop going round pauses for an instant
  stopTimer = setTimeout(finishStoppedTake, 150)
}

// Explicit Stop can finish synchronously. Only transient pauses during a
// loop or seek need the grace period above.
export function finishStoppedTake() {
  if (stopTimer) clearTimeout(stopTimer)
  stopTimer = null
  if (!stretchOpen || takingKeys() || !usePractice.getState().active) return
  const s = useStore.getState()
  if (open) closeTake(s.playbackState === 'stopped' && !!s.midi && s.currentTime >= s.midi.duration - 0.01 ? 'end' : 'pause')
  stretchEnded()
}

useStore.subscribe((s, prev) => {
  if(open?.started && s.bpm!==prev.bpm && s.originalBpm===prev.originalBpm)open.unstable=true
  // Hands apart moving the notes is the same song: the session goes on
  if (s.midi !== prev.midi && usePractice.getState().active && s.midi && !sameSongSwap(s.midi, prev.midi)) startSession()
  else if (session && s.midi?._filePath) song = s.midi._filePath
  const loopChanged = s.loopRegionActive !== prev.loopRegionActive || s.loopStart !== prev.loopStart || s.loopEnd !== prev.loopEnd
  if (loopChanged && useFeedback.getState().drill !== null) useFeedback.setState({ drill: null })
  const guide = loopChanged && usePractice.getState().lesson
  if (guide) {
    const loop = s.loopRegionActive && s.loopStart !== null && s.loopEnd !== null
    const start = loop ? s.loopStart! : 0
    const end = loop ? s.loopEnd! : s.midi?.duration ?? 0
    if (guide.start !== start || guide.end !== end || guide.loop !== loop) {
      usePractice.setState({ lesson: { ...guide, loop, start, end, cue: start, outcome:undefined, streak: 0, difficultRounds: 0, ready: false } })
      useSession.setState({ ramp: { streak: 0 } })
    }
  }
  if (open && s.currentTime !== prev.currentTime && takingKeys()) {
    open.maxTo = Math.max(open.maxTo, s.currentTime)
    if (open.retryAt !== undefined && s.currentTime >= open.retryAt) {
      const attempt = open
      attempt.retryAt = Infinity
      queueMicrotask(() => retryPassage(attempt))
    }
  }
  if (s.playbackState !== prev.playbackState) activity()
})
useWaiting.subscribe((w, prev) => {
  if (w.holding === prev.holding && w.at === prev.at) return
  const now = performance.now()
  if (open) {
    if (open.holdStart) open.holds.push({ bar: open.holdStart.bar, sec: (now - open.holdStart.perf) / 1000 })
    open.holdStart = w.holding ? { perf: now, bar: bar(w.at ?? useStore.getState().currentTime) } : null
    if (w.holding && w.at !== null) open.maxTo = Math.max(open.maxTo, w.at)
  }
  activity()
})
usePractice.subscribe((p, prev) => {
  if (open && guideAudio(p) && !prev.hearMine) open.setup.meta.assisted=true
  if (open && (p.cleanRounds !== prev.cleanRounds || p.strictRounds !== prev.strictRounds)) open.setup.lesson = p.lesson
  if (open && p.retry !== prev.retry) open.retryAt = undefined
  if (p.active && !prev.active) startSession()
  if (!p.active || p.hand!==prev.hand || p.way!==prev.way || p.waitOn!==prev.waitOn || p.trial!==prev.trial)
    useFeedback.setState({round:null})
  if (!p.active && prev.active) { session = null; song = null; useSession.setState({ card: null, cardOpen: false, cardNew: false }) }
  // Speed up gradually switched on: start at 60 % (or slower, if you already are);
  // switched off (or another way of playing): back to the speed you had before
  const rampOn = (q: typeof p) => q.active && q.ramp && q.way === 'practise'
  if (rampOn(p) && !rampOn(prev)) {
    useSession.setState({ ramp: { streak: 0 } })
    speedBeforeRamp = speedPercent()
    if(!p.lesson && p.tempoRule)setSpeedPercent(p.tempoRule.start)
    else if(!p.lesson && speedPercent()>RAMP_START)setSpeedPercent(RAMP_START)
  } else if (!rampOn(p) && rampOn(prev) && p.active) {
    useSession.setState({ ramp: { streak: 0 } })
    setSpeedPercent(speedBeforeRamp ?? 100)
    speedBeforeRamp = null
  }
  if (!p.active) speedBeforeRamp = null
})

/** Practise the bars worth another go: loop them in Practise */
export function practiseBars(from: number, to: number, mode?: { hand: TakeRecord['hand']; wait: boolean }): number | null {
  const s = useStore.getState()
  if (!s.midi || !Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to < from) return null
  const start = s.barStarts[from - 1]
  const end = Math.min(s.barStarts[to] ?? s.midi.duration, s.midi.duration)
  if (start === undefined || end <= start) return null
  if (!s.loopRegionEnabled) s.setLoopRegionEnabled(true)
  s.setLoopRegion(start, end)
  s.setLoopRegionActive(true)
  const p = usePractice.getState()
  if (mode) {
    if (mode.hand !== 'R' && s.practiceAutoLeftHand) useStore.setState({ practiceAutoLeftHand: false })
    usePractice.setState({ way: 'practise', lesson: null, guidedHand: null, hand: mode.hand, waitOn: mode.wait })
  } else if (p.way !== 'practise') usePractice.setState({ way: 'practise', hand: 'B', waitOn: p.way === 'wait' })
  // the card goes out of the way for the playing, and stays in the log
  useSession.setState({ cardOpen: false, cardNew: false })
  return start
}

/** Dev Tools: the session so far, and the song it's for */
export const currentSession = () => ({ song, session })
/** Dev Tools: show the words for a made-up take */
export function showCardFor(take: TakeRecord, opts: Parameters<typeof howItWent>[1] = {}) {
  useSession.setState({ card: { ...howItWent(take, opts), take }, cardOpen: true, cardNew: false })
}

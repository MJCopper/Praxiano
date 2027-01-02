import { eventCursor } from '../audio/eventCursor'

// ── Praxiano listens: pairing what you play with your part (practice stage 2) ───
// Pure: no store, no clock. Every note of your part is "expected" at its place
// in the song; every key you press is "played" at the place in the song where
// you pressed it. A played note pairs with the nearest expected note of the
// same pitch that is still unpaired and close enough in time; otherwise it is
// extra. An expected note nobody paired by the time the song is past it is
// missed. Chords in any order, rolled chords and repeated notes all fall out
// of "nearest unpaired of the same pitch".

export type Hand = 'L' | 'R'

export interface Expected {
  velocity?: number
  octave?: number
  midi: number          // as you should play it (the key change already added)
  time: number          // in the song, seconds
  hand: Hand
  bar: number           // 1-based
  dur?: number          // how long it's held, song seconds (the virtual pianist)
  suggestedFinger?: boolean
  finger?: number       // your fingering, 1 the thumb (the key lights)
  track?: number        // the track it's in, and the note's own hand: the key lights in the colour
  noteHand?: Hand       // the piano roll gives the note (liveHandColor)
}
export interface Played { midi: number; time: number; vel?: number }

export type Outcome =
  | { kind: 'hit'; exp: Expected; played: Played; offset: number }   // offset: song seconds, + late, − early
  | { kind: 'missed'; exp: Expected }
  | { kind: 'extra'; played: Played; bar: number }

export interface Tally { hit: number; missed: number; extra: number }
export interface Summary extends Tally {
  pending: number
  perHand: Record<Hand, Tally>
  perBar: Map<number, Tally>
  meanOffset: number        // song seconds over the hits, + late
  spread: number            // how much the timing wandered: the hits' standard deviation, song seconds
  hitOffsets: { bar: number; hand: Hand; offset: number }[]   // each right note's timing, in song order
}

const tally = (): Tally => ({ hit: 0, missed: 0, extra: 0 })

export class Matcher {
  private exp: Expected[]
  private state: ('pending' | 'hit' | 'missed' | 'skip')[]
  private extras: { played: Played; bar: number }[] = []
  private offsets: (number | null)[]
  private outOfReach: boolean[]
  private alternation: {pitch:number; previous?:number; at:number; bar:number; onset:number; hand:Hand} | undefined
  private nextMiss = 0                     // first index that may still be pending
  constructor(expected: Expected[], private window: number, private barOf: (t: number) => number = () => 1) {
    this.exp = [...expected].sort((a, b) => a.time - b.time || a.midi - b.midi)
    this.state = this.exp.map(() => 'pending')
    this.offsets = this.exp.map(() => null)
    this.outOfReach = this.exp.map(() => false)
  }

  get expected(): readonly Expected[] { return this.exp }

  /** The tempo changed: the same real-time window is a different stretch of the song */
  setWindow(w: number): void { this.window = w }

  /** A key pressed at `p.time` in the song */
  play(p: Played): Outcome {
    let best = -1, bestD = Infinity
    // binary search to the window's start, then scan through it
    const lo = eventCursor(this.exp, p.time - this.window)
    for (let i = lo; i < this.exp.length && this.exp[i].time <= p.time + this.window; i++) {
      if (this.state[i] !== 'pending' || this.exp[i].midi !== p.midi) continue
      const d = Math.abs(this.exp[i].time - p.time)
      if (d < bestD) { best = i; bestD = d }
    }
    return this.record(p, best)
  }

  /** Match only the pending notes in the current step, with no timing penalty. */
  playStep(p: Played, step: readonly number[]): Outcome {
    return this.playStepNotes(p, step)[0]
  }

  /** A physical key press satisfies every unison at this step. */
  playStepNotes(p: Played, step: readonly number[], results: Outcome[] = []): Outcome[] {
    results.length = 0
    for (const i of step) {
      if (this.state[i] !== 'pending' || this.exp[i].midi !== p.midi) continue
      const time = this.exp[i].time
      results.push(this.record(time === p.time ? p : { ...p, time }, i))
    }
    if (!results.length) results.push(this.record(p, -1))
    return results
  }

  private record(p: Played, best: number): Outcome {
    if (best < 0) {
      const bar = this.barOf(p.time)
      this.extras.push({ played: p, bar })
      return { kind: 'extra', played: p, bar }
    }
    this.state[best] = 'hit'
    const offset = p.time - this.exp[best].time
    this.offsets[best] = offset
    return { kind: 'hit', exp: this.exp[best], played: p, offset }
  }

  // Only the most recent unmatched press may be forgiven. A trill must start
  // with two matched, successive onsets in one hand. Never consume a target.
  tolerateTrill(outcome: Outcome, at:number, bars:readonly number[]): boolean {
    const last=this.alternation
    this.alternation=undefined
    if (outcome.kind==='missed') return false
    const bar=outcome.kind==='hit'?outcome.exp.bar:outcome.bar
    if (!bars.includes(bar)) return false
    const pitch=outcome.played.midi
    const alternating=last && last.bar===bar && at-last.at>=24 && at-last.at<=180 &&
      pitch!==last.pitch && Math.abs(pitch-last.pitch)<=2
    if (outcome.kind==='hit') {
      const {time:onset,hand}=outcome.exp
      this.alternation={pitch,at,bar,onset,hand,
        previous:alternating && last.hand===hand && onset>last.onset ? last.pitch:undefined}
    } else if (alternating && last.previous===pitch && this.extras.at(-1)?.played===outcome.played) {
      this.extras.pop()
      this.alternation={...last,at,pitch,previous:last.pitch}
      return true
    }
    return false
  }

  /** The song has reached `time`: notes left unplayed behind it are missed */
  advance(time: number): Outcome[] {
    const out: Outcome[] = []
    let i = this.nextMiss
    for (; i < this.exp.length && this.exp[i].time + this.window < time; i++) {
      if (this.state[i] === 'pending') { this.state[i] = 'missed'; out.push({ kind: 'missed', exp: this.exp[i] }) }
    }
    if (out.length) this.alternation=undefined
    this.nextMiss = i
    return out
  }

  /** Playing from `time` (a seek, the loop going round): a fresh take from
   *  there. What lies before isn't part of it; everything after is to play */
  restartAt(time: number): void {
    this.nextMiss = eventCursor(this.exp, time - 1e-6)
    this.state.fill('skip', 0, this.nextMiss)
    for (let i = this.nextMiss; i < this.exp.length; i++) {
      this.state[i] = this.outOfReach[i] ? 'skip' : 'pending'
    }
    this.offsets.fill(null)
    this.alternation=undefined
    this.extras = []
  }

  /** Notes your keyboard can't reach: neither expected nor missed */
  skip(pred: (e: Expected) => boolean, forGood = false): number {
    let n = 0
    this.exp.forEach((e, i) => {
      if (!pred(e)) return
      // A temporary skip before the playhead must not hide a permanent
      // controller-range exclusion when the player later rewinds.
      if (forGood) this.outOfReach[i] = true
      if (this.state[i] === 'pending') { this.state[i] = 'skip'; n++ }
    })
    return n
  }

  /** Note `i` of `expected` is played, or not asked for in this take */
  isDone(i: number): boolean { return this.state[i] === 'hit' || this.state[i] === 'skip' }

  coverage(from: number, to: number): { expected: number; unreachable: number } {
    let expected = 0, unreachable = 0
    const end = eventCursor(this.exp, to)
    for (let i = eventCursor(this.exp, from - 1e-6); i < end; i++) {
      if (this.outOfReach[i]) unreachable++
      else expected++
    }
    return { expected, unreachable }
  }

  summary(range?: { from: number; to: number }): Summary {
    const s: Summary = { ...tally(), pending: 0, perHand: { L: tally(), R: tally() }, perBar: new Map(), meanOffset: 0, spread: 0, hitOffsets: [] }
    const bar = (b: number) => { let t = s.perBar.get(b); if (!t) { t = tally(); s.perBar.set(b, t) } return t }
    const start = range ? eventCursor(this.exp, range.from - 1e-6) : 0
    const end = range ? eventCursor(this.exp, range.to) : this.exp.length
    for (let i = start; i < end; i++) {
      const st = this.state[i]
      if (st === 'pending') { s.pending++; continue }
      if (st === 'skip') continue
      const e = this.exp[i]
      s[st]++; s.perHand[e.hand][st]++; bar(e.bar)[st]++
      const offset = this.offsets[i]
      if (st === 'hit' && offset !== null) s.hitOffsets.push({ bar: e.bar, hand: e.hand, offset })
    }
    for (const x of this.extras) {
      if (range && (x.played.time < range.from - 1e-6 || x.played.time >= range.to)) continue
      s.extra++; bar(x.bar).extra++
    }
    const offs = s.hitOffsets
    s.meanOffset = offs.length ? offs.reduce((a, b) => a + b.offset, 0) / offs.length : 0
    s.spread = offs.length > 1 ? Math.sqrt(offs.reduce((a, b) => a + (b.offset - s.meanOffset) ** 2, 0) / offs.length) : 0
    return s
  }
}

// ── The waiting (practice stage 3) ───────────────────────────────────────────
// Your part in steps: notes starting together (within `chordGrace`, as Step
// Through groups them) are one step. The song may run `grace` past a step's
// place (you hear the music a little after it's sent); beyond that, a step not
// yet played holds the song until every one of its notes is down, in any
// order, one at a time if you like. Wrong notes don't move it on.
export class StepWaiter {
  readonly steps: { time: number; idx: number[] }[] = []
  private cur = 0
  setGrace(g: number): void { this.grace = g }
  constructor(private m: Matcher, private grace: number, chordGrace: number) {
    m.expected.forEach((e, i) => {
      const last = this.steps[this.steps.length - 1]
      if (last && e.time - last.time <= chordGrace) last.idx.push(i)
      else this.steps.push({ time: e.time, idx: [i] })
    })
  }
  pendingStep(): readonly number[] { return this.steps[this.cur]?.idx ?? [] }
  // Preview without consuming a step, waiting on accompaniment, or crossing a loop end.
  followingOctave(end: number): number | undefined {
    for (let i = this.cur + 1; i < this.steps.length && this.steps[i].time < end; i++) {
      if (!this.done(i)) return this.m.expected[this.steps[i].idx[0]].octave
    }
  }
  private done(k: number) { return this.steps[k].idx.every(i => this.m.isDone(i)) }
  /** Playing from `time`: the next step is the first at or after it */
  reset(time: number): void {
    this.cur = eventCursor(this.steps, time - 1e-6)
  }
  /** The song has reached `clock`: the step to wait at, or null to play on */
  check(clock: number): { time: number; idx: readonly number[] } | null {
    while (this.cur < this.steps.length && this.steps[this.cur].time + this.grace <= clock) {
      if (!this.done(this.cur)) return this.steps[this.cur]
      this.cur++
    }
    return null
  }
}

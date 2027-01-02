import { eventCursor } from '../audio/eventCursor'
import { guideVelocity } from '../audio/guideVelocity'
import type { Matcher } from './matcher'

// Song seconds scale with tempo. Give the player 120 ms of real time.
const grace = 0.12
type Voice = { end: number; release: () => void }

export class GuidePlayer {
  private voices = new Map<number, Voice>()
  private cursor = 0
  private matcher?: Matcher

  silence(pitch: number) {
    const voice = this.voices.get(pitch)
    if (!voice) return
    this.voices.delete(pitch)
    voice.release()
  }

  stop() {
    for (const pitch of this.voices.keys()) this.silence(pitch)
    this.matcher = undefined
  }

  follow(matcher: Matcher, now: number, speed: number, play: (pitch: number, velocity: number) => () => void) {
    const notes = matcher.expected
    const due = now - grace * speed
    if (matcher !== this.matcher) {
      this.stop()
      this.matcher = matcher
      this.cursor = eventCursor(notes, due - 0.05 * speed)
    }
    for (const [pitch, voice] of this.voices) if (now >= voice.end) this.silence(pitch)
    while (this.cursor < notes.length && notes[this.cursor].time <= due) {
      const index = this.cursor++
      const note = notes[index]
      const pitch = note.midi
      // A single hit covers duplicate unison voices at the same onset.
      let done = matcher.isDone(index)
      while (notes[this.cursor]?.time === note.time && notes[this.cursor].midi === pitch) {
        if (matcher.isDone(this.cursor)) done = true
        this.cursor++
      }
      if (done || pitch < 0 || pitch > 127 || due - note.time > 0.15 * speed) continue
      const end = Math.max(note.time + (note.dur ?? 0.25), now + 0.05 * speed)
      this.silence(pitch)
      const release = play(pitch, guideVelocity(Math.round((note.velocity ?? 0.8) * 127), true))
      this.voices.set(pitch, { end, release })
    }
  }
}

export const practiceGuide = new GuidePlayer()

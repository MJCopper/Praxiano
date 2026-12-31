// node --import ./scripts/ts-esbuild-hooks.mjs scripts/review-hands.mjs [lesson folder]
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseMidiBuffer } from '../src/utils/midiParser'
import { analyseHands, pianoPart } from '../src/practice/handAnalysis'
import { makePlan, applyPlan } from '../src/practice/handPlan'
import { compareHandReadings } from '../src/practice/handBenchmark'
import { indexHands } from '../src/practice/handReviewIndex'
import { engineVersion } from '../src/practice/handAnalysis'
import { songKey } from '../src/utils/songIdentity'
import { forgetReadings } from '../src/utils/handReadCache'
const root = process.argv[2] || 'release/MIDI/Lessons'
const limits = { lhMaxFingers: 4, rhMaxFingers: 4 }
console.log(
  'File\tNotes\tReviewed\tWarnings\tSevere\tSmart changes\tReanalyse changes\tModel disagreements\tSmart severe remaining\tRouting issues\tPlayer verified\tRule matches\tModel matches\tStrong model misses\tNew Smart risks',
)
for (const file of readdirSync(root, { recursive: true })
  .filter((f) => /\.midi?$/i.test(f))
  .sort()) {
  const raw = Uint8Array.from(readFileSync(join(root, file))).buffer
  const song = parseMidiBuffer(raw, file, join(root, file), limits)
  const bytes = analyseHands(song, songKey(raw), limits)
  const warnings = new Set(),
    severe = new Set()
  let smart = 0,
    rebuilt = 0,
    disagree = 0
  if (bytes)
    pianoPart(song).notes.forEach((n, i) => {
      const b = bytes[3 * i],
        flags = bytes[3 * i + 2]
      if (flags) warnings.add(n.time)
      if (flags & 3) severe.add(n.time)
      if ((b & 1) !== ((b >> 3) & 1)) smart++
      if ((b & 1) !== ((b >> 4) & 1)) rebuilt++
      if ((b & 1) !== ((b >> 2) & 1)) disagree++
    })
  const failures = []
  const part = pianoPart(song)
  const comparison = bytes && compareHandReadings(part.notes, bytes, {}, song._handsVerified)
  let risks = 0
  let remaining = severe.size
  if (bytes)
    for (const mode of ['Smart', 'Reanalyse']) {
      const plan = makePlan(pianoPart(song).notes, bytes, mode, {}, engineVersion)
      if (!Object.keys(plan.auto).length) continue
      if (mode === 'Smart') risks = indexHands(part.notes, bytes, limits).view(plan, 'Warnings').newRisks
      const next = applyPlan(song, plan)
      if (next === song) {
        failures.push(mode + ' refused')
        continue
      }
      const played = parseMidiBuffer(next._raw, file, '', limits)
      const signature = (m) =>
        m.tracks
          .map((t) =>
            t.notes
              .map((n) => [n.time, n.duration, n.midi, n.velocity].join(':'))
              .sort()
              .join(','),
          )
          .join('|')
      if (signature(next) !== signature(played)) failures.push(mode + ' mismatch')
      if (mode === 'Smart') {
        const bad = new Set()
        for (const t of pianoPart(next).tracks) {
          const chords = new Map()
          for (const n of t.notes) {
            if (!chords.has(n.time)) chords.set(n.time, new Set())
            chords.get(n.time).add(n.midi)
          }
          for (const [time, keys] of chords)
            if (keys.size > 5 || Math.max(...keys) - Math.min(...keys) > 15) bad.add(time)
        }
        remaining = bad.size
      }
    }
  console.log(
    [
      file,
      song.noteCount,
      bytes?.length / 3 || 0,
      warnings.size,
      severe.size,
      smart,
      rebuilt,
      disagree,
      remaining,
      failures.join(', '),
      comparison?.reviewed ?? 0,
      comparison?.ruleMatches ?? 0,
      comparison?.modelMatches ?? 0,
      comparison?.strongMisses ?? 0,
      risks,
    ].join('\t'),
  )
  if (failures.length) process.exitCode = 1
  forgetReadings()
}

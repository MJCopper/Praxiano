import { stripPraxianoSuffix, nextPraxianoVersion, nextPraxianoBaseName, isPraxianoVersionBase } from './praxianoVersioning'
import { noteEditsChangeMusic } from './noteEditorState'

// ── When a save makes a new version (since 1.8.x): a change to the music makes
// the next _PRAXIANO_vN; everything else saves into the same Praxiano copy. ────────
export function runPraxianoVersioningTest(): number {
  console.group('[praxianoVersioning] self-check')
  let pass = 0, fail = 0
  const check = (c: boolean, m: string) => { c ? pass++ : (fail++, console.error('FAIL:', m)) }

  // the names
  check(nextPraxianoBaseName('Song') === 'Song_PRAXIANO_v1', 'the first change of an original is v1')
  check(nextPraxianoBaseName('Song_PRAXIANO_v3') === 'Song_PRAXIANO_v4', 'the next version after v3 is v4')
  check(stripPraxianoSuffix('Song_PRAXIANO_MERGED') === 'Song' && nextPraxianoVersion('Song_PRAXIANO_SPLIT') === 1, 'old suffixes are read too')

  // which files are Praxiano's own copies, and may be saved into again
  check(isPraxianoVersionBase('Song_PRAXIANO_v2') && isPraxianoVersionBase('song_praxiano_V12'), 'an _PRAXIANO_vN copy')
  check(!isPraxianoVersionBase('Song') && !isPraxianoVersionBase('Song_PRAXIANO_MERGED') && !isPraxianoVersionBase('My_PRAXIANO_v2 live'), 'not an original, an old suffix or a lookalike')

  // which Note Editor edits change the music
  check(!noteEditsChangeMusic(['Assign left hand', 'Assign right hand to 4 notes']), 'hands alone: the same file')
  check(noteEditsChangeMusic(['Assign left hand', 'Move note midi=60: tick 0 → 120']), 'a moved note: a new version')
  check(noteEditsChangeMusic(['Velocity note midi=60: 0.50 → 0.70']), 'louder or softer: a new version')
  check(noteEditsChangeMusic(['Add note midi=60 at tick=0']) && noteEditsChangeMusic(['Remove 3 notes']) && noteEditsChangeMusic(['Repitch note: midi 60 → 62']), 'added, removed, repitched: a new version')
  check(!noteEditsChangeMusic([]), 'nothing edited: nothing new')

  console.log(`${pass} passed, ${fail} failed`)
  console.groupEnd()
  return fail
}

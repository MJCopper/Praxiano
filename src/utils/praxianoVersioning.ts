// ── Praxiano save-file versioning — one rule, shared by every editing tool ───────
// (MidiEditor merge/instrument-reassign, MidiEditor split, NoteEditor note
// edits). Previously each tool hand-rolled its own suffix logic and they
// disagreed: MidiEditor's merge/reassign save always overwrote the same
// "_PRAXIANO"/"_PRAXIANO_MERGED" file (no versioning at all), split always
// overwrote "_PRAXIANO_SPLIT", and only the note editor actually incremented,
// using "_PRAXIANO_V2" (uppercase, and skipping straight past a "_v1").
//
// The rule now, everywhere: any edit produces the next `_PRAXIANO_v{N}` file,
// never overwriting a prior save, never stacking suffixes. The specific
// editing tool used (merge, split, note edit, instrument reassignment,
// track removal, track rename) doesn't matter — they all share one counter.
const PRAXIANO_SUFFIX_RE = /_PRAXIANO(_MERGED|_SPLIT|_IMPORTED|_V(\d+)|_v(\d+))?$/i

// ── Strip whatever Praxiano suffix (current or legacy) is already on a base
// filename (no extension, no directory), so re-saving never stacks. ──────────
export function stripPraxianoSuffix(base: string): string {
  return base.replace(PRAXIANO_SUFFIX_RE, '')
}

// ── Next version number for a base filename that may already carry an
// "_PRAXIANO_v{N}" (or legacy) suffix. First edit of a fresh file is v1. ────────
export function nextPraxianoVersion(base: string): number {
  const match = base.match(PRAXIANO_SUFFIX_RE)
  const n = match?.[2] ?? match?.[3]
  return n ? parseInt(n, 10) + 1 : 1
}

// ── Full next base filename (still no extension/directory): stripped root
// + "_PRAXIANO_v{N}". ────────────────────────────────────────────────────────────
export function nextPraxianoBaseName(base: string): string {
  return `${stripPraxianoSuffix(base)}_PRAXIANO_v${nextPraxianoVersion(base)}`
}

// ── When a save makes a new version (since 1.8.x) ─────────────────────────────
// A change to the music makes the next _PRAXIANO_vN: a track deleted, split or
// merged; notes added, deleted, moved, repitched, resized or made louder or
// softer; tempo or key saved into the song. Everything else (instruments,
// colours, names, shown / lights / mute, the Mixer, which hand plays a note)
// saves into the same edit file. The original is never overwritten: its
// first change of any kind makes a new version (electron/main.ts).
export function isPraxianoVersionBase(base: string): boolean {
  return /_PRAXIANO_v\d+$/i.test(base)
}

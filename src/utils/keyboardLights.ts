// ── Which keys light on the on-screen keyboard, and in which colour ──────────
// Four things can light it: the keys being played now, the paused song's notes
// ("Reflect piano roll on keyboard"), an Explorer's tiles and a locked chord.
// A locked chord is studied on its own, through its inversions: while one is
// on, the paused song's notes step aside, or every inversion would stand in a
// row of keys in all the tracks' colours. Nothing else is dropped.

export interface KeyLights { keys: Set<number>; colors: Map<number, string> }

const NONE: KeyLights = { keys: new Set(), colors: new Map() }

/** Live input stays visible when a playback or preview light for that pitch ends. */
export function mergeKeyLights(o: { active: KeyLights; held?: ReadonlySet<number>; heldColors?: ReadonlyMap<number, string>; song: KeyLights; explorer: KeyLights; locked: KeyLights }, scratch?: KeyLights): KeyLights {
  const song = o.locked.keys.size > 0 ? NONE : o.song
  const keys = scratch?.keys ?? new Set<number>()
  const colors = scratch?.colors ?? new Map<number, string>()
  keys.clear()
  colors.clear()
  for (const part of [o.active, song, o.explorer, o.locked]) {
    part.keys.forEach(k => keys.add(k))
    part.colors.forEach((c, k) => colors.set(k, c))
  }
  o.held?.forEach(key => {
    keys.add(key)
    colors.set(key, o.heldColors?.get(key) ?? o.active.colors.get(key) ?? song.colors.get(key) ?? 'var(--text-amber)')
  })
  return scratch ?? { keys, colors }
}

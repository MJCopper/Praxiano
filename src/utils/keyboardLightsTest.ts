import { mergeKeyLights, type KeyLights } from './keyboardLights'

export function runKeyboardLightsTest(): number {
  console.group('[keyboardLights] self-check')
  let pass = 0, fail = 0
  const check = (c: boolean, m: string) => { c ? pass++ : (fail++, console.error('FAIL:', m)) }
  const on = (colour: string, ...keys: number[]): KeyLights => ({ keys: new Set(keys), colors: new Map(keys.map(k => [k, colour])) })
  const off = on('')
  const read = (l: KeyLights) => [...l.keys].sort((a, b) => a - b).map(k => `${k}${l.colors.get(k)}`).join(' ')

  const song: KeyLights = { keys: new Set([39, 51, 58]), colors: new Map([[39, 'grey'], [51, 'blue'], [58, 'pink']]) }
  check(read(mergeKeyLights({ active: off, song, explorer: off, locked: off })) === '39grey 51blue 58pink', 'no lock: the paused song in its own colours')

  // a chord locked over the paused song, then its next inversion
  for (const keys of [[51, 58, 61], [58, 61, 63]]) {
    const r = mergeKeyLights({ active: off, song, explorer: off, locked: on('amber', ...keys) })
    check(read(r) === keys.map(k => `${k}amber`).join(' '), `a locked chord stands alone, one colour, got ${read(r)}`)
  }
  check(read(mergeKeyLights({ active: on('white', 70), song, explorer: off, locked: on('amber', 51) })) === '51amber 70white', 'a key you play yourself still lights')
  check(read(mergeKeyLights({ active: on('white', 51), song: off, explorer: off, locked: on('amber', 51) })) === '51amber', 'on a shared key the lock wins')
  check(read(mergeKeyLights({ active: off, song: off, explorer: on('teal', 60), locked: off })) === '60teal', 'an Explorer lights its tiles')

  const scratch = on('stale', 88)
  check(mergeKeyLights({ active: off, song, explorer: off, locked: off }, scratch) === scratch &&
    read(scratch) === read(song), 'scratch buffers are reused without retaining stale lights')
  mergeKeyLights({ active: off, song: off, explorer: off, locked: off }, scratch)
  check(!scratch.keys.size && !scratch.colors.size && song.keys.size === 3, 'release clears only scratch state')
  const held = new Set([60])
  const playback = on('blue', 60)
  const lights = (active: KeyLights, heldNotes?: ReadonlySet<number>) =>
    mergeKeyLights({ active, song: off, explorer: off, locked: off, held: heldNotes })
  check(lights(playback, held).colors.get(60) === 'blue', 'a held key matches playback')
  check(lights(off, held).colors.get(60) === 'var(--text-amber)', 'unmatched input keeps its fallback')
  check(mergeKeyLights({ active: playback, song: off, explorer: off, locked: off, held, heldColors: new Map([[60, 'pink']]) }).colors.get(60) === 'pink', 'matched practice hand wins')
  check(lights(off, held).keys.has(60), 'ending playback leaves a held key lit')
  check(lights(playback).colors.get(60) === 'blue', 'releasing a held key restores the playback colour')

  console.log(`${pass} passed, ${fail} failed`)
  console.groupEnd()
  return fail
}

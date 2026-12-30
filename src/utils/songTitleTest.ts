import { songTitle, versionWords } from './songTitle'

export function runSongTitleTest(): number {
  console.group('[songTitle] self-check')
  let pass = 0, fail = 0
  const check = (c: boolean, m: string) => { c ? pass++ : (fail++, console.error('FAIL:', m)) }
  check(songTitle('Fly Me to the Moon.mid') === 'Fly Me to the Moon', 'the song as it came: its name')
  check(songTitle('Fly Me to the Moon_PRAXIANO_v3.mid') === 'Fly Me to the Moon', "Praxiano's ending gone")
  check(songTitle('Silent Night.kar_PRAXIANO_v1.mid') === 'Silent Night', 'a .kar original: neither ending shows')
  check(versionWords('Song.mid') === null, 'the song as it came: no version words')
  check(versionWords('Song_PRAXIANO_v2.mid', { mode: 'easier' }) === 'Simple piano', 'a rebuilt version: Simple piano')
  check(versionWords('Song_PRAXIANO_v2.mid', { mode: 'tune' }) === 'Melody on top', 'melody on top')
  check(versionWords('Song_PRAXIANO_v2.mid') === 'Your version', 'any other version Praxiano saved')
  console.log(`${pass} passed, ${fail} failed`)
  console.groupEnd()
  return fail
}

import { songName, handCollection } from './handShareRecord'

// Share my hands: the file's name goes in, the folders it's in never do
export function runHandShareRecordTest(): number {
  console.group('[handShareRecord] self-check')
  let pass = 0, fail = 0
  const check = (label: string, got: string, want: string) => { got === want ? pass++ : (fail++, console.error(`FAIL: ${label}: got "${got}", expected "${want}"`)) }

  check('Windows folders', songName('C:\\Users\\Someone\\Music\\Artist - Title.mid'), 'Artist - Title')
  check('Mac and Linux folders', songName('/home/someone/Music/Artist - Title.midi'), 'Artist - Title')
  check('a name alone', songName('Artist - Title_PRAXIANO_v2.mid'), 'Artist - Title_PRAXIANO_v2')
  check('dots in the name', songName('St. Artist - Op. 9 No. 2.kar'), 'St. Artist - Op. 9 No. 2')

  const { add, count, songs } = handCollection()
  const song = { id: 'same', notes: 0, key: [], on: [], len: [], hand: '' }
  add({ ...song, kind: 'named' }, 'original.mid')
  add({ ...song, kind: 'staves' }, 'copy.mid')
  check('duplicate keeps original', songs.get(song.id)?.name ?? '', 'original')
  add({ ...song, kind: 'praxiano' }, '/private/confirmed.mid')
  add({ ...song, kind: 'praxiano' }, '/private/latest.mid')
  add({ ...song, id: 'other', kind: 'staves' }, 'other.mid')
  check('confirmed copy wins', songs.get(song.id)?.name ?? '', 'latest')
  check('counts follow replacements', [count.named, count.staves, count.praxiano].join(), '0,1,1')

  console.log(`handShareRecord: ${pass} passed, ${fail} failed`)
  console.groupEnd()
  return fail
}

import { t } from '../../utils/i18n'
import type { GateReason } from '../../practice/practiceMode'

export function reasonText(reason: GateReason | 'no-queue', n?: number): string {
  switch (reason) {
    case 'no-queue': return t`Add songs to your practice queue (right-click a song › Add to practice queue), or open a song that's ready to practise.`
    case 'off': return t`Turn on Practice mode in Settings › Practice.`
    case 'no-song': return t`Open a song to practise.`
    case 'editing': return t`Close the Note Editor first.`
    case 'no-piano': return t`This song has no piano part yet. The Lesson arranger can arrange it for piano (Playback Editor › Lesson arranger).`
    case 'too-many': return t`This song has ${n ?? 3} piano tracks. A lesson is one piano, as a left-hand and a right-hand track: the Lesson arranger (Playback Editor › Lesson arranger) chooses which to keep.`
    case 'messy': return t`This file's piano notes are doubled, or repeat faster than a hand can play, all through. The Lesson arranger (Playback Editor › Lesson arranger) can arrange the piano part afresh.`
    case 'prepare': return t`The piano needs a track for each hand first. In the Lesson arranger (Playback Editor › Lesson arranger), Praxiano splits it, you listen to the hands, then Approve.`
    case 'check': return t`Praxiano worked out the piano's two hands, but nobody has checked them yet. In the Lesson arranger (Playback Editor › Lesson arranger), listen to the hands, then Approve.`
  }
}

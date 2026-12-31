import { originalPlaces } from '../../practice/arrangedMark'
import { LessonNotice } from './LessonNotice'
import { useStore } from '../../store'
import { t } from '../../utils/i18n'
import { usePianoTransport } from '../../piano/usePianoTransport'

// ── The first time you practise a lesson Praxiano arranged (16. 12., the user's
// 2.0 test): once per song, a word that the hands are Praxiano's best guess, how
// to hear them and how to move a note to the other hand. Replaces the old
// "A lesson now" card, whose list moved to the arranger's Ready step.
// Dev Tools › Lesson arranger shows it again.

/** The arrangement a lesson is: the song it came from and how it was arranged (null: not one Praxiano arranged) */
export function lessonNoticeKey(midi: any): string | null {
  const a = midi?._arranged
  if (!a) return null
  const from = String(originalPlaces(midi._filePath ?? '', a.original)[0] ?? midi._filePath ?? '')
    .replace(/\\/g, '/')
    .toLowerCase()
  return `${a.mode}|${from}`
}

export default function FirstLessonNotice() {
  const midi: any = useStore((s) => s.midi)
  const seen = useStore((s) => s.lessonNoticeSeen)
  const playing = useStore((s) => s.playbackState === 'playing')
  const { practice, usable } = usePianoTransport()
  const practising = practice && usable
  // one per arrangement, not per saved version: Save the lesson makes a new
  // version (a new song key), and the notice was said once already
  const key = lessonNoticeKey(midi)
  if (!practising || playing || !key || seen.includes(key)) return null
  const done = () => {
    const s = useStore.getState()
    if (!s.lessonNoticeSeen.includes(key)) s.setLessonNoticeSeen([...s.lessonNoticeSeen, key])
  }
  return (
    <LessonNotice
      placement="first-lesson"
      title={t`A lesson Praxiano arranged`}
      close={done}
      actions={<button data-primary onClick={done}>{t`Got it`}</button>}
    >
      <p>{t`Praxiano arranged this piano part and chose a hand for each note. Check the hand assignments as you play.`}</p>
      <p>{t`Select Both hands and watch the colours. Blue marks the left hand and pink marks the right.`}</p>
      <p>{t`To correct a note, open Edit the lesson with the wand icon. Select the notes, assign them to the left or right hand, then choose Save the lesson.`}</p>
    </LessonNotice>
  )
}

import { useEffect } from 'react'
import { LessonNotice } from './LessonNotice'
import { useStore } from '../../store'
import { t } from '../../utils/i18n'
import { libraryDisplayName } from '../../utils/libraryNames'
import { openQueueAt } from '../../utils/queueControl'
import { useQueueView } from '../../practice/queueViewState'
import {
  usePractice,
  prepareFromPractice,
  startTrial,
  trialHands,
  leavePractice,
} from '../../practice/practiceMode'
import { reasonText } from './PracticeButton'
import { songTitle } from '../../utils/songTitle'
import { ArrangementPicker } from './ArrangementPicker'
import { PlaylistSearch, PlaylistViews, usePlaylistSearch } from '../Transport/PlaylistControls'
import { Library } from 'lucide-react'
import { cardText, cardDivider } from '../LessonArranger/cardStyles'

// ── Practice mode with no song ready to practise open: pick one from the
// practice queue (also in the header's Playlist). Says why the open song can't
// be practised, when one is open. ─────────────────────────────────────────────
export default function PracticePickSong({ mobile = false }: { mobile?: boolean }) {
  const libraryOpen = useStore((s) => s.settingsPanelOpen)
  const songReady = usePractice((s) => s.songReady)
  const notReady = usePractice((s) => s.notReady)
  const open = useStore((s) => s.midi?.fileName ?? null)
  // a song that isn't a lesson can still be tried as it is (its piano or keyboard part)
  const canTry = !!open && notReady !== null && notReady !== 'off' && notReady !== 'editing' && !!trialHands()

  // × or Esc: out of practice mode, back to the song in plain playback. The card
  // shows only when nothing here can be played, so staying would leave an empty
  // practice screen (25. 11., the user: a dropped song with no piano, no way out)
  useEffect(() => {
    if (songReady || (mobile && libraryOpen)) return
    const onKey = (e: KeyboardEvent) => {
      // not while a tour, a menu or a dialog takes the Esc
      if (
        e.key !== 'Escape' ||
        e.defaultPrevented ||
        useStore.getState().tourActive ||
        document.querySelector('[aria-modal="true"]')
      )
        return
      e.preventDefault()
      leavePractice()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [songReady, mobile, libraryOpen])
  if (songReady || (mobile && libraryOpen)) return null
  return (
    <LessonNotice placement="pick-a-song" title={t`Pick a song to practise`} close={() => leavePractice()}>
      {open &&
        notReady &&
        (() => {
          const title = songTitle(open)
          const lesson =
            notReady === 'prepare' ||
            notReady === 'check' ||
            notReady === 'no-piano' ||
            notReady === 'too-many' ||
            notReady === 'messy'
          const outside = notReady !== 'prepare' && notReady !== 'check' && !canTry
          // the reason in one sentence, its fact in bold (17. 12., the user)
          const why =
            notReady === 'no-piano' ? (
              <>
                {t`This song (${title}) `}
                <b>{t`has no piano part yet`}</b>.
              </>
            ) : notReady === 'too-many' ? (
              <>
                {t`This song (${title}) `}
                <b>{t`has several piano tracks`}</b>
                {t`, and a lesson is one piano split into a left and a right hand.`}
              </>
            ) : notReady === 'messy' ? (
              <>
                {t`In this song (${title}) `}
                <b>{t`the piano's notes are doubled`}</b>
                {t`, or repeat faster than a hand can play.`}
              </>
            ) : notReady === 'prepare' ? (
              <>
                {t`In this song (${title}) `}
                <b>{t`the piano isn't split into two hands yet`}</b>.
              </>
            ) : notReady === 'check' ? (
              <>
                {t`In this song (${title}) Praxiano has split the piano into two hands, but `}
                <b>{t`nobody has checked them yet`}</b>.
              </>
            ) : (
              <>
                {t`${title} can't be practised yet.`} {reasonText(notReady)}
              </>
            )
          const buttons = [
            outside && (
              <button key="out" onClick={() => leavePractice()}>{t`Play in Playback Editor`}</button>
            ),
            canTry && (
              <button
                key="try"
                onClick={() => {
                  startTrial()
                }}
                data-hint={t`Play it now with Praxiano's guess at the hands: both hands, no score, nothing kept. Afterwards Praxiano says what makes it a lesson.`}
              >{t`Play it as it is`}</button>
            ),
            lesson && (
              <button
                key="lesson"
                onClick={() => {
                  prepareFromPractice()
                }}
                data-primary
              >{t`Make it a lesson`}</button>
            ),
          ].filter(Boolean)
          return (
            <div style={{ display: 'grid', rowGap: 10 }}>
              <div style={cardText}>{why}</div>
              <ul style={{ margin: 0, paddingLeft: 20, display: 'grid', rowGap: 3, ...cardText }}>
                {outside && (
                  <li>
                    <b>{t`Play in Playback Editor`}</b>
                    {t`: outside practice mode, where the song simply plays.`}
                  </li>
                )}
                {canTry && (
                  <li>
                    <b>{t`Play it as it is`}</b>
                    {t`: both hands now, with Praxiano's guess at the hands. Nothing is kept.`}
                  </li>
                )}
                {lesson && (
                  <li>
                    <b>{t`Make it a lesson`}</b>
                    {t`: opens the Lesson arranger, which takes you through it step by step.`}
                  </li>
                )}
              </ul>
              {/* the buttons in one row, all the same size */}
              {buttons.length > 0 && <div className="lesson-choices">{buttons}</div>}
              <ArrangementPicker readyOnly />
              <div style={cardDivider} />
            </div>
          )
        })()}
      <PickerPlaylist />
    </LessonNotice>
  )
}

function PickerPlaylist() {
  const paths = useStore((s) => s.queue.paths)
  const current = useStore((s) => s.midi?._filePath)
  const songFirst = useStore((s) => s.librarySongFirst)
  const view = useQueueView()
  const search = usePlaylistSearch(view)
  const { results, shown, term } = search
  const openLibrary = () => {
    const s = useStore.getState()
    s.setSettingsPanelOpen(true)
  }
  return (
    <section className="picker-playlist" aria-label={t`Playlist`}>
      <div className="picker-playlist-heading">
        {paths.length ? <PlaylistSearch search={search} /> : <strong>{t`Playlist`}</strong>}
        <button onClick={openLibrary}>
          <Library size={16} />
          {t`Library`}
        </button>
      </div>
      {!paths.length ? (
        <p>{t`Your playlist is empty. Choose a song from the Library.`}</p>
      ) : (
        <>
          <PlaylistViews view={view} />
          {term && <small role="status">{t`${results.length} of ${shown.length} songs`}</small>}
          {!results.length && (
            <p>
              {term
                ? t`No matching songs in this tab.`
                : view === 'lessons'
                  ? t`No lessons here yet. Choose To prepare or open the Library.`
                  : t`No songs to prepare in this playlist.`}
            </p>
          )}
          {results.map((i, at) => {
            const path = paths[i]
            const name = libraryDisplayName(path.split(/[\\/]/).pop() ?? path, songFirst)
            return (
              <button
                className="picker-song"
                key={path}
                data-hint={path}
                aria-current={path === current ? 'true' : undefined}
                onClick={() => void openQueueAt(i, false)}
              >
                <span aria-hidden="true">{at + 1}</span>
                <span>{name}</span>
              </button>
            )
          })}
        </>
      )}
    </section>
  )
}

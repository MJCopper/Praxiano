import { useStore } from '../../store'
import { t } from '../../utils/i18n'
import type { Side, TourId } from '../../utils/tours'
import { usePractice } from '../../practice/practiceMode'

// ── The stops of both tours. `targets` are data-tour marks on existing controls;
// the first one found decides where the card sits, every one found gets a ring.
// `fallback` is used when none of `targets` is on screen. `prepare` makes sure the
// control is showing (opens a panel, switches a tab) before the card points at it.
// A `welcome` step points at nothing: a big card in the middle of the window, not
// numbered, with `text` as its opening line and the list of stops to come (each
// stop's title and `teaser`) below it.
// `oneRing` draws a single ring round all its targets together, for an area made of
// several parts. `corners` puts the card between its first two targets, above them,
// with a pointer near each lower corner. ──
export interface TourStep {
  title: string
  text: string
  /** one line for the list on the welcome card */
  teaser?: string
  targets: string[]
  fallback?: string
  side: Side
  prepare?: () => void
  welcome?: boolean
  oneRing?: boolean
  corners?: boolean
}

const showDrawer = () => {
  const s = useStore.getState()
  if (!s.settingsPanelOpen) s.setSettingsPanelOpen(true)
}
const openTracks = () => useStore.getState().setTrackPanelOpen(true)

// built on demand, so the words are read in the language chosen at the time
export function tourSteps(id: TourId): TourStep[] {
  if (id === 'firstLaunch') return [
    { title: t`Welcome to Praxiano`, side: 'bottom', targets: [], welcome: true,
      text: t`Praxiano helps you turn any MIDI file into a piano lesson. You see every note on the piano roll and the keys, hear it with real instruments, and slow it down until your fingers catch up. Let's get you set up in five quick stops.` },
    { title: t`Your songs`, side: 'right', targets: ['drawer-tabs', 'library-header'], oneRing: true, fallback: 'tab-library', prepare: showDrawer,
      teaser: t`Show Praxiano where your music lives.`,
      text: t`Show Praxiano where your songs live on your computer: set your MIDI folder here and every song in it appears in the Library.` },
    { title: t`Open a song`, side: 'bottom', targets: ['player-menu'],
      teaser: t`Four ways in, all one click away.`,
      text: t`Press Ctrl+O to go to Library. Choose Import file to add a song, then select it to play.` },
    { title: t`Right-click for more`, side: 'right', targets: ['library-song'], fallback: 'library-header', prepare: showDrawer,
      teaser: t`Tags, your practice queue and more.`,
      text: t`Right-click any song in your Library to see what you can do with it: tag it, put it in your practice queue, show it in its folder, and more.` },
    { title: t`Sound`, side: 'right', targets: ['player-menu'],
      teaser: t`Real instruments instead of the basic sound.`,
      text: t`Open Menu → Audio & MIDI → Output to choose Basic, SoundFont, MIDI or VST3.` },
    { title: t`Your keyboard`, side: 'bottom', targets: ['player-menu'],
      teaser: t`Plug in and play along.`,
      text: t`Open Menu → Audio & MIDI → Input devices to connect a keyboard or change its settings.` },
  ]
  // six stops, not fourteen (5. 12. review: nobody remembers stop 9); the
  // rest is named on hover, and each panel says what it does when it opens
  if (id === 'practice') return [
    { title: t`Practice mode`, side: 'bottom', targets: [], welcome: true,
      text: t`Practise a song's piano part with your own keyboard. Praxiano plays the band, lights the keys you play next, waits for you when you want it to, and tells you how it went. A quick look round the screen:` },
    // only while trying a song that isn't a lesson yet
    ...(usePractice.getState().trial ? [{ title: t`Not a lesson`, side: 'bottom' as const, targets: ['player-menu'],
      teaser: t`A song that isn't a lesson yet.`,
      text: t`This song isn't a lesson yet, so you play it as it is: both hands, with Praxiano's guess at which hand plays what. Choose Menu → Song tools → Not a lesson to see why, and how to make it a lesson.` }] : []),
    { title: t`Play, Stop and Loop`, side: 'bottom', targets: ['practice-transport'],
      teaser: t`Play, stop, and go round a few bars.`,
      text: t`Play and pause (or Space). Menu → Playback Controls → Stop ends the run, goes back to the start and shows how it went. The loop button lets you choose the bars that go round, by number.` },
    { title: t`What you hear, how fast`, side: 'bottom', targets: ['player-menu'], oneRing: true,
      teaser: t`The band, the tempo and the key.`,
      text: t`Choose the band in Menu → Practice Controls → Tracks. Open Menu → Playback Controls to change key and tempo. Slow the song down while you learn it (it shows how far, as a share of the song's own tempo), and move it up or down a semitone at a time.` },
    { title: t`How you practise`, side: 'top', targets: ['player-menu'], oneRing: true,
      teaser: t`One hand or both, and let the song wait.`,
      text: t`Play along, or Spotlight when you know it. One hand at a time (Praxiano plays the other) or both. Turn on Wait and the song waits for your notes, so you learn at your own pace.` },
    { title: t`Your keys`, side: 'top', targets: ['keyboard'],
      teaser: t`Your next notes light up.`,
      text: t`The keys you play next light up a moment before they're due, in your hand's colour. Menu → View shows the score instead of the falling notes, or both.` },
    { title: t`Practice Review`, side: 'bottom', targets: ['player-menu'],
      teaser: t`How it went, and what's next.`,
      text: t`Menu → Practice Review shows how it went and what to do next: one click loops the bars worth another attempt. Review goes through it note by note, and Progress shows how the song comes along over days and weeks.` },
    { title: t`Fix hands and return to Play`, side: 'bottom', targets: ['player-menu'], oneRing: true,
      teaser: t`A note in the wrong hand, and the way out.`,
      text: t`A note in the wrong hand? Menu → Song tools → Edit lesson takes you to the bars you're playing and brings you straight back. Choose Play in navigation or Menu to restore your tracks, tempo and key. Settings › Appearance › Onboarding tours shows this tour again.` },
  ]
  return [
    { title: t`Create your first lesson`, side: 'bottom', targets: [], welcome: true,
      text: t`Your song is open. In a few simple steps you'll turn it into a lesson that fits your hands: choose what you hear, set a tempo you can keep, loop the tricky bars and see every chord as it goes by.` },
    { title: t`Tracks`, side: 'left', targets: ['tracks-panel'], prepare: openTracks,
      teaser: t`Every part of the song, to hear and to see.`,
      text: t`Listen and watch: every part of the song is here. The eye shows a part on the piano roll and the keyboard; mute and solo decide what you hear.` },
    { title: t`Play, tempo and metronome`, side: 'bottom', targets: ['player-menu'],
      teaser: t`Slow it down and count yourself in.`,
      text: t`Space plays and pauses. Open Menu → Playback Controls to adjust the tempo or type a value. The metronome adds a click track; open Metronome options for volume and a count-in, so Play counts you in before the music starts.` },
    { title: t`Loop a passage`, side: 'bottom', targets: ['loop'],
      teaser: t`Repeat the hard bars until they're easy.`,
      text: t`Click to loop the whole song. To loop a few bars, hold Alt and drag across the piano roll first. In practice mode you choose them by number.` },
    { title: t`Chords`, side: 'top', targets: ['chord-name'],
      teaser: t`Every chord named as it plays.`,
      text: t`The chord being played, named as the song goes. Right-click it to see the chord on the keyboard.` },
    { title: t`Chords and Scales Explorers`, side: 'bottom', targets: ['player-menu'],
      teaser: t`Two playgrounds for your ears.`,
      text: t`Choose Menu → Keyboard → Chords to play any chord and hear progressions come alive, or Menu → Keyboard → Scales to light up any scale in any key and find the notes that fit. Great for warming up, and for writing your own.` },
    { title: t`Praxiano tools`, side: 'left', targets: ['player-menu'], oneRing: true, prepare: openTracks,
      teaser: t`Make the song your own.`,
      text: t`Make the song your own. The Playback Editor chooses what you hear and see, renames parts, and checks whether the piano part is ready to be a lesson. The Note Editor fixes single notes on the piano roll. The Mixer balances every instrument, with reverb and more.` },
    // the app's promise, a lesson from any song: where it starts (5. 12. review)
    { title: t`Make it a lesson`, side: 'left', targets: ['practice-button'], fallback: 'tool-playback-editor', prepare: openTracks,
      teaser: t`Practise the piano part with your keyboard.`,
      text: t`Practice mode, for your own keyboard. Any song becomes a lesson in the Lesson arranger (Playback Editor › Lesson arranger): it gives each hand its own part, you listen to the few places Praxiano isn't sure of, then Approve. Until then you can still play it as it is.` },
  ]
}

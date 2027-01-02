# Praxiano player guide

[Install the app](INSTALLATION.md) · [Practise a song](LIBRARY_TRAINING.md) · [Choose your sound](EXTERNAL_MIDI.md) · [Keyboard shortcuts](SHORTCUTS.md)

[Sync your devices](PERSONAL_SYNC.md)

Open **☰ → Settings** from any screen. To find a setting, tap the search icon or press **Ctrl+F** and type a word such as “keyboard”.

Hover over a control for one second to see a hint. It disappears after five seconds or when you move away.

## Choose how to play

- **On screen** — tap or click the piano keys. You can use them in Practice too.
- **MIDI keyboard** — connect your keyboard, then open **Settings → MIDI Keyboard → Keyboards**. When prompted, press your lowest key and then your highest.
- **Computer keyboard** — enable **Computer keyboard** in **Settings → Virtual Keyboard**. The piano shows which letters to press. Start with **Q W E R T** for the first five white keys.

On a phone, tap **☰** to switch screens. Turn the phone sideways to see navigation beside the menu controls. On larger screens, the navigation bar stays visible.

## Player menu

Open **☰** in Play or Practice. The choices depend on the screen and whether a song is loaded. **Esc** returns from a menu page to the main menu. **Close** dismisses the menu.

| Open | What you can do |
|---|---|
| **Playback Controls** | Set the metronome and count-in. With a song loaded, change the key or speed, switch between **BPM** and **%**, jump to a position or set a loop. |
| **Practice Controls** | In Practice, choose hands, Wait or Auto left. Open **Tracks** for accompaniment and **Input** to change keyboards. |
| **Practice Review** | In Practice, review your last take, inspect individual notes and compare results for the current song. |
| **Audio & MIDI** | Adjust volume, choose input and output devices or open the mixer. |
| **Keyboard** | Change the keyboard size, show chord names or float and dock the keyboard on desktop. |
| **View** | Choose the waterfall, score or another display for the current song. |
| **Song tools** | Open Tracks, the playlist or an available editor. |

In **Queue**, use **When a song ends** to choose what happens next. With a song open in Play, **Playback Controls** offers **Show precise scrub time** for milliseconds and **Tap Tempo** on desktop.

Use **Settings → Playback** and **Settings → Practice** to set your defaults. On Android, choose **Settings → Visuals → Fullscreen → Orientation** to lock the screen in landscape. For Bluetooth pairing, open **Settings → MIDI Keyboard → Keyboards → Bluetooth MIDI**.

To return to **Free Play** from Practice, switch to **Play** and select the bird icon. This closes the song and keeps it in your library.

## Practise on a smaller keyboard

Under **Settings → Virtual Keyboard → Key range**, choose 25, 32, 37, 49, 61, 73, 76, 88 or 97 keys. Portable sizes are always available. The 32-key preset follows the KeyStep mk2 layout from F to C with three octave shifts in each direction.

Centre the controller's octave setting before measuring its lowest and highest keys. On the KeyStep mk2 (32 or 37 keys) and MPK Mini MK2/MK3, press both octave buttons together to reset.

Open **☰ → Practice Controls → Keyboard range** or find **Notes beyond your keyboard** in Settings.

| Option | What to do |
|---|---|
| **Adapt to keyboard** | Play the highlighted keys. Praxiano moves individual notes by octaves to fit. |
| **Skip unreachable notes** | Play only the notes within reach. The others do not count as misses. |
| **Automatic accompaniment** | Play the notes you can reach. Praxiano plays the rest at their written pitches. |
| **Automatic octave shift** (default) | Leave the controller centred. With Wait on or off, Praxiano shifts octaves and plays unreachable notes at their written pitches. |
| **Guided octave shift** | In Wait, press the controller's octave buttons as prompted, then play the highlighted notes. **OCT +1** means one octave above centre. |

Waterfall bars stay above the keys you’ll use. Dim bars belong to another octave position and brighten when it’s time to play them.

**Next** previews the octave for the next cue. Finish the current notes before shifting. On the MPK Mini MK2/MK3 or KeyStep mk2 (32 or 37 keys), **Reset → ▲ ×1** means press both octave buttons together, then press Octave Up once.

With **Both hands**, both shift modes keep as many right-hand notes in reach as possible, then fit the left hand. Praxiano plays the remaining notes. With one hand selected, only that hand determines the octave. **Auto left** follows your right hand. During continuous play, **Automatic octave shift** follows the song tempo. **Guided octave shift** uses **Adapt to keyboard**. Your original MIDI file stays unchanged.

## Check which hand plays a note

Pause the song and open **☰ → Practice Controls → Hand assignment**. If the song cannot enter Practice, open **Studio → Lesson editor** to check the split or restore the original.

- **Original** keeps the song’s hands and your edits.
- **Smart** suggests fixes for unusually wide chords or more than five keys in one hand.
- **Reanalyse** suggests a new split for the whole piece.

Choose **Changes** for edited chords, **Warnings** for remaining playability issues, **Review** for both plus model disagreements, or **All notes** for the whole song. Use **Previous** and **Next** to move between them. **At playhead** shows the chord at or just after your current position. **Keep original here** excludes a chord from automatic changes.

**Refresh suggestions** previews a new split using your current settings. Your saved split stays in place until you choose **Apply**.

Compare **Hear left** and **Hear right**. Choose **L** or **R** to fix a note, or **Lock selection** to keep the whole chord. **Apply** saves the selected mode and your edits for this song. **Restore original** clears them.

To check the hands yourself first, select **Original** and **Hide model answers**. Lock your choices and apply them. Show the answers again and open **Comparison with saved decisions** to see how often the model agreed with you.

The MIDI file stays unchanged. With sync enabled, your saved choices follow the song to your other devices.

## Read your practice stats

After you play a note, the top-left corner of the waterfall shows your accuracy, correct notes and current streak. For example, **90% · ✓ 18 · Streak 6** means you played 18 notes correctly, including six in a row. **Early**, **Late** and **Missed** appear briefly. With microphone input, you see a cue count.

To hide the overlay, turn off **☰ → Practice Controls → Feedback → Live feedback**. You can still review scored takes in **Practice Review**.

## Adjust what you see

In **Settings → Visuals → Waterfall effects**, choose **Off**, **Subtle**, **Glow**, **Mist** or **Cinematic**. **Cinematic** is the default.

Choose **Off** to keep the falling notes without the effects. Select any style to turn the effects back on.

Use **Show playbar** to set the distance above the keys, dim notes below the line and choose whether the line appears in Practice. Portable keyboard sizes always show it.

Under **Musical information**, choose note names, finger numbers or computer keys for the falling notes. **Live notation** shows what you play on a small musical staff.

Right-hand notes are blue on white keys and purple on black keys. Left-hand notes are orange on white keys and deep orange on black keys. Free Play uses its own colours.

If the notes move unevenly, try **Settings → Advanced → Graphics quality → Performance**.

For more room to play, use **Hide controls after**. Tap near the top of the waterfall to bring the controls back. Android and macOS stay in fullscreen. On Windows and Linux, press **F11** for [fullscreen](SHORTCUTS.md#fullscreen).

## Quick fixes

| What happened? | Try this |
|---|---|
| The piano lights up but stays silent | Choose **Settings → Audio → Basic** and check your device volume. |
| Wait stops on a chord | Play all the keys that are still highlighted. Check the selected hand and your keyboard range. |
| A computer key stops working during chords | In **Edit computer keyboard**, choose **Preview home-row black keys**, then **Apply**. |
| A song is missing from the library | Open **Library → Files**, check the folder and clear any filters. |
| My take didn't count | Choose **Make it a lesson**. Playing a song as it is gives you an unscored trial. |

[Back to Praxiano](../README.md)

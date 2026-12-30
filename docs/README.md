# Praxiano player guide

[Install the app](INSTALLATION.md) · [Practise a song](LIBRARY_TRAINING.md) · [Choose your sound](EXTERNAL_MIDI.md) · [Keyboard shortcuts](SHORTCUTS.md)

[Sync your devices](PERSONAL_SYNC.md) · [Set up the Docker server](SERVER.md)

## Choose how to play

- **On screen** — tap or click the piano keys. You can use them in Practice too.
- **MIDI keyboard** — connect your keyboard, then open **Settings → MIDI Keyboard → Keyboards**. When prompted, press your lowest key and then your highest.
- **Computer keyboard** — enable **Computer keyboard** in **Settings → MIDI Keyboard**. The piano shows which letters to press. Start with **Q W E R T** for the first five white keys.

On a phone, turn the screen sideways. If the navigation bar is hidden, open the menu in the top corner.

## Adjust what you see

In **Settings → Visual Settings**, choose **Minimal** for fewer effects or **Neon Mist** for a glow around the keys. Under **Musical information**, choose note names, finger numbers or computer keys for the falling notes. **Live notation** shows what you play on a small musical staff.

Under **Graphics quality**, leave **Automatic** on to let Praxiano adjust to your device. Try **Performance** if the waterfall stutters, **Balanced** for a softer glow, or **High** and **Ultra** for more detail. Ultra uses your screen’s full resolution.

Praxiano uses WebGL2 for falling notes, rising Free Play trails, key lighting, strike effects and animated mist when available. The docked keyboard shares the waterfall renderer. Floating keyboards and the note editor keep independent lighting. The performance meter shows **GL2** for this renderer or **Cached** when the device needs the fallback. Stronger key strikes produce brighter flashes. In Wait mode, only accepted notes trigger a flash.

Turn on **Performance meter** to see the waterfall frame rate, drawing resolution, visible notes and effects. The down arrow counts automatic quality reductions. Input measures time to the next animation callback. It does not measure audio latency. In Wait mode, **Waiting for key** means scrolling has paused. **Measuring** means the meter is collecting enough active frames for an average.

**Attack** shows the longest wait for an animation callback in the first 300 ms after a note starts, or until the next attack. **Queue** estimates how long the event waited before the input handler started. **Sound** measures time to send the sound command and **handler** includes that time. These readings are in milliseconds and do not measure when the screen or speakers respond.

To investigate a slow key press, turn the meter on before playing. **Key update** measures the time used to notify the on-screen keys. In Practice, **match** measures how long it took to check your note against the lesson. Detailed input timing runs while the meter or MIDI diagnostics are open.

If scrolling stutters, check **Peak ms**. **Late** shows how late the animation callback ran, **prep** measures scene preparation and **GPU submit** measures time spent sending the scene to the renderer. These timings exclude the time the display takes to show the frame.

Use **Hide controls after** to give the notes more space. Tap away from the keys or move the pointer over the waterfall to bring the controls back.

## Quick fixes

| What happened? | Try this |
|---|---|
| The piano lights up but stays silent | Choose **Settings → Audio → Basic** and check your device volume. |
| Wait stops on a chord | Play all the keys that are still highlighted. Check the selected hand and your keyboard range. |
| A computer key stops working during chords | In **Edit computer keyboard**, choose **Preview home-row black keys**, then **Apply**. |
| A song is missing from the library | Open **Library → Folders and files**, check the folder and clear any filters. |
| My take didn't count | Choose **Make it a lesson**. Playing a song as it is gives you an unscored trial. |

[Back to Praxiano](../README.md)

> [!WARNING]
> Praxiano is a personal project and is currently in beta. It may contain bugs or behave unexpectedly. No guarantees are provided. **Use at your own risk.**

<p align="center">
  <img src="assets/Praxiano-Logo.png" width="128" alt="Praxiano logo">
</p>

<h1 align="center">Praxiano</h1>

<p align="center"><strong>Learn piano at your own pace with the songs you love.</strong></p>

Open a MIDI or MusicXML file and follow the falling notes. Play on a MIDI keyboard, your computer keyboard or the on-screen piano. In **Wait mode**, the song waits for you to play each note or chord.

[Install Praxiano](docs/INSTALLATION.md) · [Player guide](docs/README.md) · [Personal sync](docs/PERSONAL_SYNC.md) · [What's new](docs/CHANGELOG.md)

![Praxiano in Wait mode with orange left-hand notes, blue right-hand notes and suggested finger numbers on the keys](docs/images/practice.png)

## Play your first song

1. Choose **Library → Manage library → Import MIDI / XML** and select a song.
2. Choose **Practice**. If asked, select **Make it a lesson** to practise each hand separately and track your progress.
3. Open **☰ → Practice Controls**, check that **Wait** is on and choose a hand. Close the window and press **Play** if needed. When a note reaches the line above the piano, play the matching key. For a chord, play all the highlighted keys.

By default, **blue** guides your right hand and **orange** guides your left. To learn the melody first, try **Right**. After a take, open **☰ → Practice Review** to see which bars to repeat.

## Explore Praxiano

| **Free Play** | **Practice Controls** |
|:---:|:---:|
| [![Free Play showing a C major ninth chord with rising blue notes](docs/images/free-play.png)](docs/images/free-play.png) | [![Practice Controls with Wait, Auto left and hand selection](docs/images/controls.png)](docs/images/controls.png) |
| Play a chord and see its name as the notes rise. | Choose one hand, slow down or loop a tricky passage. |
| **Exercises** | **Practice on your phone** |
| [![Exercises for playing, music theory and listening](docs/images/exercises.png)](docs/images/exercises.png) | [![Android landscape view with the waterfall and touch keyboard](docs/images/phone.png)](docs/images/phone.png) |
| Work on rhythm, chords and listening without loading a song. | Turn your phone sideways and tap the highlighted keys. |

## Where to go next

| I want to… | Open |
|---|---|
| Play freely without a song | **Play**. If a song is loaded, select the bird icon for **Free Play** |
| Find music that fits my keyboard | **Library → Filters** |
| Plan a short session | **Home → Plan today** |
| Work on rhythm, reading or listening | **Exercises** |
| See which bars need another try | **Progress** |
| Record MIDI or simplify a song | **Studio** |

Praxiano uses your own MIDI and MusicXML files. You can start with **Exercises** without adding a song.

## Credits and licence

Praxiano contributors developed the **Praxiano v3** hand reader. It runs locally and combines a neural network with checks for hand movement and reach.

Praxiano builds on [Orfeo](https://github.com/Squarebow/Orfeo) by SquareBow. Its mobile and practice features also include work adapted from [Pianooo](https://github.com/HOAI-droid/Pianooo) by HOAI-droid and contributors.

Original work © 2026 SquareBow. Praxiano is available under the [GNU GPL v3 or later](LICENSE.md). See [credits and third-party licences](THIRD_PARTY_LICENSES.md).

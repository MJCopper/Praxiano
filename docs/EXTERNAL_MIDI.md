# Choose your sound

Open **Settings → Audio → Sound engine**. The choices depend on your device.

| Choose | When you want to… |
|---|---|
| **Basic** | Start playing with the built-in sounds |
| **SoundFont** | Play sampled instruments |
| **MIDI** | Send notes to another app or a hardware instrument |
| **VST3** | Play a compatible plug-in inside Praxiano on Windows |

## Choose a SoundFont

On desktop, choose **SoundFont** and select a sound set or import an SF2 or SF3 file. On Windows, **Audio driver** offers three options that share your selection.

- **Standard** uses system audio and supports extra outputs.
- **Low Latency (Shared)** lets you hear other apps while you play.
- **Low Latency (Exclusive)** requests direct access to the device for the shortest delay. Other apps may fall silent.

To keep your chosen low latency mode when connecting a keyboard, turn off **Auto-switch to Exclusive** under **MIDI Keyboard → Sound & Latency**.

## Use a VST3 instrument

Choose **VST3**, select **Scan VST3 instruments** and pick your instrument. Open **Instrument** beside the output button to choose a sound in the plug-in.

## Use Analog Lab as a separate Windows app

1. Create a port named **Praxiano MIDI Out** in [loopMIDI](https://www.tobias-erichsen.de/software/loopmidi.html). Leave loopMIDI running.
2. In Praxiano, choose **MIDI** as the sound engine and select that port as the output.
3. In Analog Lab, enable the same port as a MIDI input. Select your speakers or audio interface and load a preset.
4. In Praxiano, choose **Channel 1** and **Send test note**. Make sure Analog Lab listens on that channel.

If notes sound twice, disable the physical keyboard input in Analog Lab and leave the virtual port enabled. If the port is missing, restart both apps with loopMIDI running.

[Player guide](README.md)

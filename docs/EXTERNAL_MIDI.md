# Choose your sound

Open **Settings → Audio → Sound engine**. The choices depend on your device.

| Choose | When you want to… |
|---|---|
| **Basic** | Start playing with the built-in sounds |
| **SoundFont** | Play sampled instruments |
| **MIDI** | Send notes to another app or a hardware instrument |
| **VST3** | Play a compatible plug-in inside Praxiano on Windows |

## Choose a SoundFont

On desktop, choose **SoundFont** and pick a sound set. If you have your own sound set, choose **Import**.

## Choose a Windows audio driver

SoundFont and VST3 share the **Audio driver** selection. Choose a sound set or a plug-in separately.

- **Standard** uses system audio.
- **WASAPI Shared** lets other apps use the same speakers.
- **WASAPI Exclusive** gives Praxiano sole use of the output.
- **ASIO** uses an installed ASIO driver for your audio interface.

For ASIO or WASAPI, open **Device, sample rate and buffer**. Choose your interface and start with 128 or 256 samples if available. Increase the buffer if you hear clicks. Some ASIO drivers set this in their own control panel.

Praxiano remembers a device configuration for each driver type. If the interface is unavailable, reconnect it and retry, or choose **Standard**.

## Use a VST3 instrument

Choose **VST3**, select **Scan VST3 instruments** and pick your instrument. Open **☰ → Audio & MIDI → Instrument** to choose a sound in the plug-in.

## Use Analog Lab as a separate Windows app

1. Create a port named **Praxiano MIDI Out** in [loopMIDI](https://www.tobias-erichsen.de/software/loopmidi.html). Leave loopMIDI running.
2. In Praxiano, choose **MIDI** as the sound engine and select that port as the output.
3. In Analog Lab, enable the same port as a MIDI input. Select your speakers or audio interface and load a preset.
4. In Praxiano, choose **Channel 1** and **Send test note**. Make sure Analog Lab listens on that channel.

If notes sound twice, disable the physical keyboard input in Analog Lab and leave the virtual port enabled. If the port is missing, restart both apps with loopMIDI running.

[Player guide](README.md)

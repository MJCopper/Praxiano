# Choose your sound

Open **Settings → Audio → Sound engine**. The choices depend on your device.

| Choose | When you want to… |
|---|---|
| **Basic** | Start playing with the built-in sounds |
| **SoundFont** | Play sampled instruments |
| **MIDI** | Send notes to another app or a hardware instrument |
| **VST3** | Play a compatible plug-in inside Praxiano on Windows |

## Choose a MIDI output

Select **MIDI** and choose your output device. **Instrument** keeps your current preset. **General MIDI** lets the song select sounds and channels on a compatible instrument.

If the picture and sound feel out of step, adjust **Settings → Audio → Audio delay offset**.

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

1. In Praxiano, choose **MIDI** and select an available virtual MIDI output.
2. In Analog Lab, enable the same port as a MIDI input. Select your speakers or audio interface and load a preset.
3. In Praxiano, choose **Channel 1** and **Send test note**. Make sure Analog Lab listens on that channel.

If notes sound twice, disable the physical keyboard input in Analog Lab and leave the virtual port enabled.

[Player guide](README.md)

import { outputLabel } from '../../../audio/outputLabel'
import { useMirror, monitorMic, selectMirror, refreshMirror } from '../../../audio/studioMirror'
import { useDefaultOutputName } from '../../../hooks/useDefaultOutputName'
import { reopenGmOutput, allExternalNotesOff, testExternalMidiOutput } from '../../../hooks/useAudioEngine'
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { Volume2, Gauge, Upload, Check, AudioWaveform } from 'lucide-react'
import { useStore } from '../../../store'
import { t } from '../../../utils/i18n'
import { OptionBtn, Switch, HelpText, ButtonRow, SettingsDropdown } from '../controls'
import { getSamplesSampleRate, getSamplesBufferSec } from '../../../hooks/useSamplesEngine'
import { MarqueeText } from '../../MarqueeText'
import {
  useSoundfontState, useOutputLatency, chooseSamplesFromQuick, startSamples, selectSoundfont,
  downloadSoundfont, deleteSoundfont, importSoundfont, allSoundfonts,
} from '../../../hooks/useSoundfonts'
import type { SettingDef } from '../types'
import { nativeCall, useNativeAudio, stopNative } from '../../../audio/nativeClient'
import { parseVstDevice, type WindowsDriver } from '../../../audio/windowsDriver'
import { startEngine as restartSoundFont, setLowLatency } from '../../../audio/useNativeEngine'
import { useMidiSettings } from '../../../store/midiSettings'

// Native engine (beta): Windows only for now
export const NATIVE_AVAILABLE = navigator.userAgent.includes('Windows')

function StudioMirror() {
  const { levels, devices, failed, monitor } = useMirror()
  useEffect(() => { void refreshMirror() }, [])
  const ids = [...new Set([...devices.map(d => d.deviceId), ...Object.keys(levels)])].filter(id => id !== 'primary')
  const enabled = devices.some(d => d.deviceId in levels)
  const volume = (id: string, name: string) => {
    const percent = Math.round(levels[id] * 100)
    return <div className="studio-level">
      <input type="range" className="praxiano-slider-amber" min={0} max={100} value={percent}
        style={{ '--fill': percent + '%' } as CSSProperties} aria-label={name} aria-valuetext={percent + '%'}
        onChange={e => selectMirror(id, e.target.valueAsNumber / 100)} />
      <span>{percent}%</span>
    </div>
  }
  return <div className="studio-routing">
    <div className="studio-device">
      <span>{t`Primary output`}</span>
      {volume('primary', t`Primary output`)}
    </div>
    {!!ids.length && <details open={enabled || undefined}>
      <summary>{t`Additional outputs`}</summary>
      <HelpText>{t`Choose a different device from the primary output to avoid echo.`}</HelpText>
      {ids.map((id, i) => {
        const device = devices.find(d => d.deviceId === id)
        const name = device ? device.label || t`Output ${i + 1}` : t`Disconnected`
        return <div key={id} className="studio-device">
          <label><input type="checkbox" checked={id in levels}
            onChange={e => selectMirror(id, e.target.checked ? 0.5 : undefined)} />{name}</label>
          {device && id in levels && volume(id, name)}
        </div>
      })}
      {(enabled || monitor) && <label><input type="checkbox" checked={monitor}
        onChange={e => void monitorMic(e.target.checked)} />{t`Monitor microphone on extra outputs (headphones only)`}</label>}
    </details>}
    {failed && <span role="alert">{t`Check device availability and permissions.`}</span>}
  </div>
}

async function selectExternal(vstMode: boolean) {
  if (useStore.getState().audioEngine === 'native') await stopNative()
  const midi = useMidiSettings.getState()
  const externalOutput = vstMode ? midi.lastVst : midi.lastMidi || midi.gmOutput
  midi.set({ vstMode, externalOutput })
  useStore.getState().setAudioEngine('external')
}

function SoundEngineControl() {
  const vstMode = useMidiSettings(s => s.vstMode)
  const audioEngine = useStore((s) => s.audioEngine)
  const selected = outputLabel(audioEngine, vstMode)
  const driver = useStore(s => s.soundfontDriver)
  const status = useSoundfontState(s => s.samplesStatus)
  const button = (engine: typeof audioEngine, click: () => void, vst = false) => {
    const name = outputLabel(engine, vst)
    return <button type="button" aria-pressed={selected === name} disabled={status === 'loading'}
      onClick={() => {
        if (selected !== name) click()
        else if (audioEngine === 'samples' && status === 'error') void startSamples()
      }}>{name}</button>
  }
  return <div className="audio-engines" role="group" aria-label={t`Audio output`}>
    {button('gm', async () => {
      if (useStore.getState().audioEngine === 'native') await stopNative()
      useStore.getState().setAudioEngine('gm')
    })}
    {button('samples', () => {
      if (NATIVE_AVAILABLE && (driver === 'native' || useMidiSettings.getState().windowsDriver !== 'standard')) useStore.getState().setAudioEngine('native')
      else chooseSamplesFromQuick()
    })}
    {button('external', () => selectExternal(false))}
    {NATIVE_AVAILABLE && window.electronAPI?.vst && button('external', () => selectExternal(true), true)}
  </div>
}

function ExternalOutputControl() {
  const vstMode = useMidiSettings(s => s.vstMode)
  const vst = window.electronAPI.vst
  const [supported, setSupported] = useState<boolean>()
  const [plugins, setPlugins] = useState<{ id: string; name: string }[]>([])
  const [scanning, setScanning] = useState(false)
  const [scanError, setScanError] = useState('')
  const loading = useMidiSettings(s => s.vstLoading)
  const latency=useMidiSettings(s=>s.vstLatency)
  const vstName = useMidiSettings(s => s.vstName)
  useEffect(() => {
    let live = true
    if (!vstMode) return
    if (!vst) { setSupported(false); return }
    void vst.available().then(ok => { if (live) setSupported(ok) }).catch(() => { if (live) setSupported(false) })
    return () => { live = false }
  }, [vst, vstMode])
  async function scan() {
    if (!vst) return
    setScanning(true)
    setScanError('')
    try {
      const list = await vst.scan()
      setPlugins(list)
      if (!list.length) setScanError(t`No VST3 instruments found in the standard Windows folders.`)
    } catch { setScanError(t`Could not scan instruments.`) }
    finally { setScanning(false) }
  }
  const pedal = useMidiSettings(s => s.sustainDown)
  const destination = useMidiSettings(s => s.externalOutput)
  const outputs = useMidiSettings(s => s.outputs)
  const channel = useMidiSettings(s => s.externalChannel)
  const connected = useMidiSettings(s => s.externalConnected)
  const set = useMidiSettings.getState().set
  const destinations = vstMode ? [
    { value: '', label: t`Choose a VST3 instrument` },
    ...plugins.map(plugin => ({ value: plugin.id, label: plugin.name })),
  ] : [
    { value: '', label: t`Choose a MIDI output` },
    ...outputs.map(output => ({ value: output.port, label: output.name })),
  ]
  if (destination.startsWith('vst3:') && !plugins.some(p => p.id === destination)) {
    destinations.push({ value: destination, label: vstName || t`VST3 instrument` })
  } else if (destination && !destinations.some(output => output.value === destination)) {
    destinations.push({ value: destination, label: t`${destination} (not connected)` })
  }
  const channels = [
    { value: '0', label: t`Song channels` },
    ...Array.from({ length: 16 }, (_, i) => ({ value: String(i + 1), label: t`Channel ${i + 1}` })),
  ]
  return (
    <div style={{ display: 'grid', gap: 8 }}>
      {vstMode && supported === false && <HelpText>{t`VST3 host unavailable. Install the Windows build with the VST3 companion.`}</HelpText>}
      {vstMode && supported && <ButtonRow>
        <OptionBtn active={scanning} onClick={() => { if (!scanning) void scan() }}>{scanning ? t`Scanning…` : t`Scan VST3 instruments`}</OptionBtn>
      </ButtonRow>}
      {vstMode && scanError && <HelpText>{scanError}</HelpText>}
      <SettingsDropdown title={vstMode ? t`VST3 instrument` : t`MIDI output`} value={destination} options={destinations} onChange={value => set({ externalOutput: value })} />
      <SettingsDropdown title={vstMode ? t`Instrument channel` : t`MIDI channel`} value={String(channel)} options={channels} onChange={value => set({ externalChannel: Number(value) })} />
      {vstMode ? destination ? <>
        <HelpText>{loading ? t`Starting instrument…` : connected ? vstName : latency<0?t`Audio device disconnected. Check the driver or retry.`:t`Instrument unavailable. Retry or choose another output.`}</HelpText>
        {connected ? <ButtonRow>
          <OptionBtn active={false} onClick={() => vst?.command('editor')}>{t`Instrument editor`}</OptionBtn>
          <OptionBtn active={false} onClick={() => vst?.command('save')}>{t`Save state`}</OptionBtn>
        </ButtonRow> : supported && !loading && <OptionBtn active={false} onClick={() => void reopenGmOutput()}>{t`Retry`}</OptionBtn>}
      </> : null : <HelpText>{connected ? t`Connected` : destination ? t`MIDI output unavailable` : t`Select the same virtual MIDI port in Praxiano and your instrument.`}</HelpText>}
      {NATIVE_AVAILABLE && !vstMode && <>
        <HelpText>{t`On Windows, use loopMIDI to create a virtual MIDI port, then select that port in Praxiano and your instrument.`}</HelpText>
        <ButtonRow>
          <OptionBtn active={false} onClick={() => window.electronAPI.openExternal('https://www.tobias-erichsen.de/software/loopmidi.html')}>{t`Get loopMIDI`}</OptionBtn>
        </ButtonRow>
      </>}
      {connected && <HelpText>{pedal ? t`Sustain pedal down` : t`Sustain pedal up`} · {t`Channel remembered per output`}</HelpText>}
      {connected && <ButtonRow>
        <OptionBtn active={false} onClick={testExternalMidiOutput}>{t`Send test note`}</OptionBtn>
        <OptionBtn active={false} onClick={allExternalNotesOff}>{t`All notes off`}</OptionBtn>
      </ButtonRow>}
    </div>
  )
}

const rowStyle = { display: 'grid', gridTemplateColumns: 'auto minmax(0, 1fr)', columnGap: 10, alignItems: 'baseline', marginTop: 4,
  fontSize: 12, fontFamily: 'var(--font-ui)', lineHeight: 1.4 } as const
// `marquee`: a long name (a sound card's) that scrolls into view on hover when it doesn't fit
// `marquee`: the row's text (for content with styling, also pass it as children) —
// when it doesn't fit, it scrolls into view on hover
function InfoRow({ label, children, marquee }: { label: string; children?: ReactNode; marquee?: string }) {
  return (
    <div style={rowStyle}>
      <span style={{ color: 'var(--text-muted)' }}>{label}</span>
      {marquee !== undefined
        ? <div style={{ display: 'flex', minWidth: 0, textAlign: 'right' }}><MarqueeText name={marquee} spanStyle={{ color: 'var(--text-default)' }}>{children}</MarqueeText></div>
        : <span style={{ color: 'var(--text-default)', textAlign: 'right', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{children}</span>}
    </div>
  )
}
const amber = (s: ReactNode) => <span style={{ color: 'var(--text-amber)' }}>{s}</span>
const kHz = (rate: number) => `${Math.round(rate / 100) / 10} kHz`
const msOf = (sec: number) => `${Math.round(sec * 1000 * 10) / 10} ms`

function useVstSelected() {
  const external = useStore(s => s.audioEngine === 'external')
  const vst = useMidiSettings(s => s.vstMode)
  return external && vst
}

function SoundEngineGlance() {
  const box = { background: 'var(--bg-modal)', borderRadius: 6, padding: '6px 12px 10px' }
  const vstMode = useMidiSettings(s => s.vstMode)
  const audioEngine = useStore((s) => s.audioEngine)
  const samplesStatus = useSoundfontState((s) => s.samplesStatus)
  const latencySec = useOutputLatency()
  const defaultName = useDefaultOutputName()
  const gmExternal = useMidiSettings(s => s.outputs.some(o => o.port === s.gmOutput) ? s.gmOutput : '')
  const native = useNativeAudio((s) => s.status)
  const phase = useNativeAudio((s) => s.phase)
  const error = useNativeAudio((s) => s.error)
  const wantsExclusive = useMidiSettings((s) => s.nativeExclusive)
  const device = useMidiSettings(s => s.vstDevice)
  const connected = useMidiSettings(s => s.externalConnected)
  const vstLatency = useMidiSettings(s => s.vstLatency)
  const isVst = audioEngine === 'external' && vstMode
  const seconds = isVst ? vstLatency : latencySec
  const latency = <InfoRow label={t`Latency`}>{seconds > 0 ? amber(msOf(seconds)) : '—'}</InfoRow>
  function outputDetails({ deviceName, mode, rate, bufferFrames, instrumentFrames = 0 }: {
    deviceName: string, mode: string, rate: number, bufferFrames: number, instrumentFrames?: number
  }) {
    const driver = mode === 'asio' ? 'ASIO' : mode === 'exclusive' ? t`WASAPI Exclusive` : t`WASAPI Shared`
    return <div style={box}>
      <InfoRow label={t`Sound card`} marquee={deviceName} />
      <InfoRow label={t`Mode`}>{driver}</InfoRow>
      <InfoRow label={t`Sample rate`}>{kHz(rate)}</InfoRow>
      <InfoRow label={t`Buffer size`}>{bufferFrames} {t`frames`} ({msOf(bufferFrames / rate)})</InfoRow>
      {latency}
      {instrumentFrames > 0 && <InfoRow label={t`Includes instrument latency`}>{msOf(instrumentFrames / rate)}</InfoRow>}
    </div>
  }
  if (isVst) {
    if (!connected || vstLatency < 0) return null
    const details = parseVstDevice(device)
    return details ? <>
      {outputDetails(details)}
      {details.overloaded && <HelpText>{t`Audio dropouts detected. Try a larger buffer in the device settings or a less demanding instrument preset.`}</HelpText>}
    </> : <div style={box}>
      {device && <InfoRow label={t`Sound card`} marquee={device} />}
      {latency}
    </div>
  }
  if (audioEngine === 'external') return <ExternalOutputControl />
  if (audioEngine === 'native') {
    if (phase === 'failed') return <HelpText>{t`Low latency driver unavailable:`} {error}</HelpText>
    if (phase !== 'running' || !native) return <InfoRow label={t`Sound card`}>{t`starting…`}</InfoRow>
    if (native.error && native.mode === 'none') return <HelpText>{native.error}</HelpText>
    if (native.mode === 'none') return <InfoRow label={t`Sound card`}>{t`waiting for a sound card…`}</InfoRow>
    return (
      <div style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>
        {outputDetails(native)}
        {/* Exclusive asked for, but the card couldn't do it: say why */}
        {wantsExclusive && native.mode === 'shared' && native.fallbackReason && <HelpText>{t`Sharing the sound card instead of Exclusive:`} {native.fallbackReason}.</HelpText>}
      </div>
    )
  }
  const rate = getSamplesSampleRate(), buffer = getSamplesBufferSec()
  return (
    <div style={box}>
      <InfoRow label={t`Sound card`} marquee={audioEngine === 'gm' && gmExternal ? gmExternal : defaultName || t`Default output`} />
      <InfoRow label={t`Mode`} marquee={`${audioEngine} ${gmExternal} ${samplesStatus} ${rate} ${buffer}`}>{audioEngine === 'gm' && gmExternal ? t`External instrument` : <>{t`Shared`}{audioEngine === 'samples' && samplesStatus === 'ready' && rate > 0 && <> · {kHz(rate)}{buffer > 0 && <> · {msOf(buffer)} {t`buffer`}</>}</>}</>}</InfoRow>
      {latency}
    </div>
  )
}

// What the chosen engine is — only that one
function SoundEngineDescription() {
  const vstMode = useMidiSettings(s => s.vstMode)
  const audioEngine = useStore((s) => s.audioEngine)
  if (audioEngine === 'external' && vstMode) return <>{t`Play a VST3 instrument hosted by Praxiano.`}</>
  if (audioEngine === 'external') return <>{t`Send notes to a MIDI device or another app. Select the same port as its MIDI input.`}</>
  if (audioEngine === 'gm') return <>{t`Use Praxiano’s lightweight built-in synthesizer or the General MIDI device selected in MIDI Keyboard.`}</>
  return <>{t`Play sampled instruments with a SoundFont.`}</>
}

function LegacySoundFontDriver() {
  const standard = useStore(s => s.audioEngine === 'samples')
  const exclusive = useMidiSettings(s => s.nativeExclusive)
  const auto = useMidiSettings(s => s.autoLowLatency)
  const loading = useSoundfontState(s => s.samplesStatus === 'loading')
  const [switching, setSwitching] = useState(false)
  const busy = switching || loading
  async function chooseStandard() {
    setSwitching(true)
    try {
      if (!(await startSamples()) && useStore.getState().audioEngine === 'native') useStore.getState().setAudioEngine('samples')
    } finally {
      setSwitching(false)
    }
  }
  function lowLatency(on: boolean) {
    setLowLatency(on)
    if (standard) useStore.getState().setAudioEngine('native')
  }
  return <>
    <div className="soundfont-driver-label">{t`Audio driver`}</div>
    <div className="audio-engines soundfont-drivers" role="group" aria-label={t`Audio driver`}>
      <button type="button" disabled={busy} aria-pressed={standard} onClick={() => { if (!standard) void chooseStandard() }}>{t`Standard`}</button>
      <button type="button" disabled={busy} aria-pressed={!standard && !exclusive} onClick={() => lowLatency(false)}>{t`Low Latency (Shared)`}</button>
      <button type="button" disabled={busy} aria-pressed={!standard && exclusive} onClick={() => lowLatency(true)}>{t`Low Latency (Exclusive)`}</button>
    </div>
    <HelpText>{standard ? t`Use system audio with optional extra outputs.` : exclusive
      ? t`For the shortest delay, Praxiano requests exclusive access to the device. Other apps may be silent.`
      : t`Play with reduced delay while other apps use the same device.`}</HelpText>
    {!standard && auto && <HelpText>{t`Connecting a MIDI keyboard selects Exclusive. Disconnecting the last one selects Shared. Change this in MIDI Keyboard › Sound & Latency.`}</HelpText>}
  </>
}

function WindowsOutput({ vst }: { vst: boolean }) {
  const driver = useMidiSettings(s => s.windowsDriver)
  const engine = useStore(s => s.audioEngine)
  const loading = useSoundfontState(s => s.samplesStatus === 'loading')
  const phase = useNativeAudio(s => s.phase)
  const error = useNativeAudio(s => s.error)
  const connected = useMidiSettings(s => s.externalConnected)
  const latency = useMidiSettings(s => s.vstLatency)
  const instrument = useMidiSettings(s => s.externalOutput)
  const starting = useMidiSettings(s => s.vstLoading)
  const [switching, setSwitching] = useState(false)
  const busy = switching || (vst ? starting : loading || phase === 'connecting' || phase === 'starting')
  const legacyExclusive = useMidiSettings(s => s.nativeExclusive)
  const legacy = !vst && engine === 'native' && driver === 'standard'
  const active = legacy ? (legacyExclusive ? 'exclusive' : 'shared') : vst ? driver : engine === 'samples' ? 'standard' : driver
  const failed = !vst && engine === 'samples' && driver !== 'standard'
  async function choose(next: WindowsDriver) {
    if (busy || (next === active && !failed && !legacy)) return
    setSwitching(true)
    try {
      useMidiSettings.getState().set({ windowsDriver: next })
      if (vst) {
        useStore.setState({ soundfontDriver: next === 'standard' ? 'samples' : 'native' })
        if (instrument) await reopenGmOutput()
      } else if (next === 'standard') {
        if (engine !== 'samples') await startSamples()
      } else if (engine === 'native') {
        restartSoundFont()
      } else {
        useStore.getState().setAudioEngine('native')
      }
    } finally {
      setSwitching(false)
    }
  }
  const option = (id: WindowsDriver, label: string) =>
    <button type="button" disabled={busy} aria-pressed={active === id} onClick={() => void choose(id)}>{label}</button>
  const ready = vst ? connected || latency < 0 : phase === 'running'
  return <>
    <div className="soundfont-driver-label">{t`Audio driver`}</div>
    <div className="audio-engines soundfont-drivers" role="group" aria-label={t`Audio driver`}>
      {option('standard', t`Standard`)}
      {option('shared', t`WASAPI Shared`)}
      {option('exclusive', t`WASAPI Exclusive`)}
      {option('asio', 'ASIO')}
    </div>
    {vst && instrument && !connected && !starting && driver === 'asio' && <HelpText>{t`Check that your ASIO interface is connected and available, or choose another driver.`}</HelpText>}
    {failed && <HelpText>{t`Using Standard because the selected driver could not start.`} {error}</HelpText>}
    {active !== 'standard' && <>
      <HelpText>{active === 'asio' ? t`Choose your installed ASIO driver. Some devices set the buffer size in their control panel.` :
        active === 'exclusive' ? t`Other apps may be silent while Praxiano uses this device.` :
        t`Share the output with other Windows apps.`}</HelpText>
      {legacy && <HelpText>{t`Using automatic device selection. Select a driver to configure it.`}</HelpText>}
      {ready && !legacy && <ButtonRow>
        <OptionBtn active={false} onClick={() => vst ? window.electronAPI.vst?.command('device') : nativeCall('showDevice')}>
          {t`Device, sample rate and buffer`}
        </OptionBtn>
      </ButtonRow>}
      {vst && !instrument && <HelpText>{t`Select a VST3 instrument to configure your device.`}</HelpText>}
    </>}
  </>
}

function SoundEngineExtra() {
  const audioEngine = useStore((s) => s.audioEngine)
  const vst = useVstSelected()
  const sf = audioEngine === 'samples' || audioEngine === 'native'
  return (
    <>
      {NATIVE_AVAILABLE && (sf || vst) && (window.electronAPI.vst?.release
        ? <WindowsOutput vst={vst} /> : sf ? <LegacySoundFontDriver /> : null)}
      <div className="audio-status"><SoundEngineGlance /></div>
      <SoundEngineLoading />
      {audioEngine === 'samples' && 'setSinkId' in HTMLMediaElement.prototype && navigator.mediaDevices && <StudioMirror />}
    </>
  )
}
function SoundEngineLoading() {
  const samplesStatus = useSoundfontState((s) => s.samplesStatus)
  const samplesProgress = useSoundfontState((s) => s.samplesProgress)
  const engine = useStore(s => s.audioEngine)
  if (samplesStatus === 'error') return engine === 'native' || engine === 'external' ? null : <HelpText>{t`SoundFont could not load. Select SoundFont to retry.`}</HelpText>
  if (samplesStatus !== 'loading') return null
  return (
    <div style={{ marginTop: 7 }}>
      <div style={{ fontSize: 9, color: 'var(--text-dimmest)', fontFamily: 'var(--font-ui)', marginBottom: 4 }}>
        {t`Loading soundfont…`} {Math.round(samplesProgress * 100)}%
      </div>
      <div style={{ height: 3, background: 'var(--border)', borderRadius: 2, overflow: 'hidden' }}>
        <div style={{ height: '100%', background: 'var(--text-amber)', borderRadius: 2, width: `${Math.round(samplesProgress * 100)}%`, transition: 'width 0.1s' }} />
      </div>
    </div>
  )
}

function SoundFontsControl() {
  const selected = useStore(s => s.selectedSoundfont)
  const { extra, downloads, error } = useSoundfontState()
  return <div className="studio-fonts">
    {allSoundfonts(extra).map(sf => {
      const active = selected === sf.id
      const progress = downloads[sf.id]
      return <div className="studio-font" key={sf.id}>
        <button type="button" aria-pressed={active} disabled={!sf.downloaded}
          onClick={() => { if (!active) void selectSoundfont(sf.id) }}>
          {active && <Check size={15} />}<span>{sf.name}</span>
          <small>{sf.sizeMB} MB</small>
        </button>
        {sf.id === 'generaluser-gs' ? <small>{t`Included`}</small> :
          sf.downloaded ? <button aria-label={t`Remove ${sf.name}`} onClick={() => void deleteSoundfont(sf.id)}>{t`Remove`}</button> :
          progress !== undefined ? <span role="status">{Math.round(progress * 100)}%</span> :
          <button aria-label={t`Download ${sf.name}`} onClick={() => void downloadSoundfont(sf.id)}>{t`Download`}</button>}
      </div>
    })}
    {error && <div role="alert">{error}</div>}
    <button className="studio-import" onClick={() => void importSoundfont()}>
      <Upload size={15} />{t`Import SoundFont (.sf2 or .sf3)`}
    </button>
  </div>
}

export const AUDIO_DEFS: SettingDef[] = [
  { id: 'vstInstrument', icon: AudioWaveform, kind: 'choice', Control: ExternalOutputControl, useVisible: useVstSelected },
  { id: 'soundEngine', icon: Volume2, kind: 'choice', layout: 'controlFirst', Description: SoundEngineDescription,
    Control: SoundEngineControl, Extra: SoundEngineExtra },
  { id: 'soundFonts', icon: AudioWaveform, kind: 'choice', Control: SoundFontsControl, useVisible: () => useStore(s => s.audioEngine === 'samples' || s.audioEngine === 'native') },
  {
    id: 'autoLevel', icon: Gauge, kind: 'switch',
    Control: () => { const v = useStore(s => s.autoLevelOnLoad); return <Switch value={v} onChange={useStore.getState().setAutoLevelOnLoad} label={t`Auto-Level on Load`} /> },
  },
]

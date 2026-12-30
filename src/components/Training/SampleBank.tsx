import { useEffect, useState } from 'react'
import { useStore } from '../../store'
import { t } from '../../utils/i18n'

interface Zone {
  file: File
  root: number
  low: number
  high: number
  soft: number
  loud: number
  cents: number
  loop: boolean
  from: number
  to: number
}

async function encodeBank(name: string, zones: Zone[]) {
  const { BasicInstrument, BasicPreset, BasicSample, BasicSoundBank } = await import('spessasynth_core')
  const bank = new BasicSoundBank('sf2')
  const instrument = new BasicInstrument()
  const preset = new BasicPreset(bank)
  bank.soundBankInfo.name = instrument.name = preset.name = name
  preset.bankMSB = preset.bankLSB = preset.program = 0
  bank.instruments.push(instrument)
  bank.presets.push(preset)
  preset.createZone(instrument)
  const decoder = new OfflineAudioContext(1,1,44100)
  for (const z of zones) {
    const audio = await decoder.decodeAudioData(await z.file.arrayBuffer())
    const pcm = new Float32Array(audio.length)
    for (let c = 0; c < audio.numberOfChannels; c++) {
      const channel = audio.getChannelData(c)
      for (let i = 0; i < pcm.length; i++) pcm[i] += channel[i] / audio.numberOfChannels
    }
    const start = Math.round(pcm.length * z.from / 100)
    const end = Math.round(pcm.length * z.to / 100)
    if (pcm.length < 64 || (z.loop && end-start < 32)) throw Error('Sample too short')
    const sample = new BasicSample('Sample ' + (bank.samples.length+1), audio.sampleRate, z.root, 0, 1, start, end)
    sample.setAudioData(pcm, audio.sampleRate)
    sample.loopStart = start
    sample.loopEnd = end
    bank.samples.push(sample)
    const zone = instrument.createZone(sample)
    zone.keyRange = { min:z.low, max:z.high }
    zone.velRange = { min:z.soft, max:z.loud }
    zone.fineTuning = z.cents
    if (z.loop) zone.setGenerator(54, 1)
  }
  return new Uint8Array(bank.writeSF2())
}

function Listen({file}: {file:File}) {
  const [url,setUrl] = useState('')
  useEffect(() => {
    const source = URL.createObjectURL(file)
    setUrl(source)
    return () => URL.revokeObjectURL(source)
  },[file])
  return <audio controls preload="none" src={url || undefined} />
}

export function SampleBank() {
  const [zones, setZones] = useState<Zone[]>([])
  const [name,setName] = useState('My instrument')
  const [busy,setBusy] = useState(false)
  const [message,setMessage] = useState('')
  async function save() {
    setBusy(true)
    setMessage('')
    try {
      const bytes = await encodeBank(name.trim(),zones)
      setMessage(await window.electronAPI.saveExport('',useStore.getState().libraryFolder,'Instrument-' + Date.now() + '.sf2',bytes))
    } catch { setMessage(t`Could not build the instrument. Check sample format and loop length.`) }
    finally { setBusy(false) }
  }
  return <>
    <small>{t`Add your own recordings. Overlapping key and velocity ranges sound together. Import the exported SF2 in audio settings.`}</small>
    <input aria-label={t`Instrument name`} maxLength={19} value={name} onChange={e => setName(e.target.value)} />
    <input type="file" multiple accept="audio/*" disabled={busy} onChange={e => {
      const files = Array.from(e.target.files ?? [])
      setZones(previous => [...previous,...files.map(file => ({ file, root:60,low:0,high:127,soft:1,loud:127,cents:0,loop:false,from:10,to:90 }))])
      e.target.value = ''
    }} />
    <form onSubmit={e => { e.preventDefault(); void save() }}>
      {zones.map((zone,index) => {
        function update(patch: Partial<Zone>) {
          setZones(list => list.map((z,i) => i === index ? {...z,...patch} : z))
        }
        function field(k: Exclude<keyof Zone,'file'|'loop'>, label: string, min=0, max=127) {
          return <label>{label} <input type="number" required min={min} max={max} style={{width:60}}
            value={zone[k]} onChange={e => update({[k]:+e.target.value})} /></label>
        }
        return <fieldset key={index} disabled={busy} className="training-row">
          <legend>{zone.file.name}</legend>
          <Listen file={zone.file} />
          {field('root',t`Root key`)}{field('low',t`Lowest`,0,zone.high)}{field('high',t`Highest`,zone.low)}
          {field('soft',t`Min velocity`,1,zone.loud)}{field('loud',t`Max velocity`,zone.soft)}
          {field('cents',t`Cents`,-99,99)}
          <label><input type="checkbox" checked={zone.loop} onChange={() => update({loop:!zone.loop})} />{t`Loop`}</label>
          {zone.loop && <>{field('from',t`Start %`,1,zone.to-1)}{field('to',t`End %`,zone.from+1,99)}</>}
          <button type="button" onClick={() => setZones(zones.filter(z => z !== zone))}>{t`Remove`}</button>
        </fieldset>
      })}
      <button disabled={!name.trim() || busy || !zones.length}>{t`Export SF2`}</button>
    </form>
    <span role="status" style={{overflowWrap:'anywhere'}}>{message}</span>
  </>
}

import type { CSSProperties } from 'react'
import { graphicsModes } from '../../../utils/graphicsQuality'
import { MAX_PLAYBAR_DISTANCE } from '../../../utils/rollGeometry'
import { changeLayout, useLayoutChoice, usePhoneLayout } from '../../Workspace/pianoLayout'
import { changeFullscreen, useFullscreen } from '../../Workspace/fullscreen'
import { SlidersHorizontal, Music2 } from 'lucide-react'
import { ZoomIn, Grid3x3, Minus, Sparkles } from 'lucide-react'
import { useStore } from '../../../store'
import { VisualPresets } from '../../PianoRoll/EffectPicker'
import { Switch, OptionBtn, RollZoomStepper, GlanceLine } from '../controls'
import type { SettingDef } from '../types'
import { t } from '../../../utils/i18n'
import { NES } from '../../../utils/noteEditorState'
import { cmdChopNotes } from '../../../utils/joinNotes'
import { devBox, devHead } from './practice'

function RollZoomSuffix() {
  const zoomLevel = useStore(s => s.zoomLevel)
  return <>— {Math.round(zoomLevel * 100)}%</>
}
function RollZoomGlance() {
  const zoomLevel = useStore(s => s.zoomLevel)
  return <GlanceLine>{t`${Math.round(6 / zoomLevel * 10) / 10}s visible · higher = notes appear larger`}</GlanceLine>
}

function Slider({ label, value, min, max, step, onChange, digits, unit = '' }: {
  label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; digits: number; unit?: string
}) {
  return (
    <div className="visual-field visual-slider">
      <div>{label}<span>{value.toFixed(digits)}{unit}</span></div>
      <input
        type="range" aria-label={label} aria-valuetext={unit ? value + unit : undefined} min={min} max={max} step={step} value={value}
        onChange={e => onChange(Number(e.target.value))}
        className="praxiano-slider-amber"
        style={{ '--fill': `${((value - min) / (max - min)) * 100}%` } as CSSProperties}
      />
    </div>
  )
}

function InfoOptions() {
  const layout = useLayoutChoice()
  const phone = usePhoneLayout()
  const fullscreenInfo = useFullscreen(s => s.options.info)
  return (
    <div className="visual-info">
      <div className="visual-options">
        {!phone && <label className="visual-field">
          {t`Keyboard information`}
          <select
            value={layout.info}
            onChange={(e) => changeLayout({ info: e.target.value as typeof layout.info })}
          >
            <option value="chords">{t`Chords`}</option>
            <option value="pedals">{t`Pedals`}</option>
            <option value="input">{t`Live input`}</option>
            <option value="practice">{t`Practice accuracy`}</option>
            <option value="none">{t`Hidden`}</option>
          </select>
        </label>}
        <label className="visual-field">
          {t`Waterfall labels`}
          <select
            value={layout.labels}
            onChange={(e) => changeLayout({ labels: e.target.value as typeof layout.labels })}
          >
            <option value="none">{t`None`}</option>
            <option value="notes">{t`Note names`}</option>
            <option value="fingers">{t`Fingering`}</option>
            <option value="computer">{t`Computer keyboard`}</option>
          </select>
        </label>
        {!phone && <label className="visual-field">{t`Hide controls after`}
          <select value={layout.idleSeconds ?? 0} onChange={e => changeLayout({idleSeconds: Number(e.target.value)})}>
            <option value={0}>{t`Never`}</option>
            {[5,10,20,30].map(n => <option key={n} value={n}>{n} s</option>)}
          </select>
        </label>}
      </div>
      {!phone && <div className="visual-options">
        <label className="visual-toggle">{t`Octave guides`}
          <Switch label={t`Octave guides`} value={layout.guides} onChange={guides => changeLayout({ guides })} />
        </label>
        <label className="visual-toggle">{t`Live notation`}
          <Switch label={t`Live notation`} value={layout.staff} onChange={staff => changeLayout({ staff })} />
        </label>
        <label className="visual-toggle">{t`Show musical information in fullscreen`}
          <Switch label={t`Show musical information in fullscreen`} value={fullscreenInfo} onChange={info => changeFullscreen({ info })} />
        </label>
        <OptionBtn active={false} onClick={() => changeLayout({}, true)}>{t`Reset layout`}</OptionBtn>

      </div>}
    </div>
  )
}

// ── Dev Tools: chop long notes into sixteenths, to try Join notes ─────────────
export function ChoppedNotesPanel() {
  const active = useStore(s => s.noteEditorActive)
  const ready = active && NES.editMidi !== null
  const chop = (fast: boolean) => {
    const editMidi = NES.editMidi
    if (!useStore.getState().noteEditorActive || !editMidi) return
    const st = useStore.getState()
    const solo = st.noteEditorSoloTrackIndex
    const drums = new Set(st.tracks.filter(t => t.isDrum).map(t => t.index))
    const tracks = editMidi.tracks.filter(t => {
      const idx = (t as any).index
      if (solo !== null) return idx === solo
      return !drums.has(idx) && (t as any).channel !== 9
    })
    // fast: short enough (under 80 ms) that no hand could repeat them, what the Lesson arranger looks for
    const ppq = editMidi.header.ppq
    let piece = ppq / 4
    if (fast) while (piece > 2 && editMidi.header.ticksToSeconds(piece) > 0.08) piece /= 2
    const cmd = cmdChopNotes(tracks, ppq, piece)
    if (!cmd) return
    cmd.apply()
    NES.history.push(cmd)
    NES.syncEditedNotes()
    NES.dirty = true
    NES.needsFlatRebuild = true
    NES.onHistoryChange?.()
  }
  return (
    <div style={devBox}>
      <div style={devHead}>Chopped notes · test builds only</div>
      <div>In the open Note Editor, chops every long note into short ones, as a damaged file would arrive. Sixteenths: to try Join notes. Very short: faster than a hand can repeat a key, so after Save the Lesson arranger finds them and offers to join them. One undo step; nothing is saved unless you press Save.</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
        <OptionBtn active={false} onClick={() => chop(false)}>{ready ? 'Chop into sixteenths' : 'Open the Note Editor first'}</OptionBtn>
        {ready && <OptionBtn active={false} onClick={() => chop(true)}>Chop very short</OptionBtn>}
      </div>
    </div>
  )
}

export const PIANO_ROLL_DEFS: SettingDef[] = [
  { id: 'musicalInfo', icon: Music2, kind: 'choice', Control: InfoOptions },
  { id: 'rollZoom', icon: ZoomIn, kind: 'choice', Control: RollZoomStepper, Glance: RollZoomGlance, NameSuffix: RollZoomSuffix },
  {
    id: 'barNumbers', icon: Grid3x3, kind: 'switch',
    Control: () => { const v = useStore(s => s.showBarNumbers); return <Switch value={v} onChange={useStore.getState().setShowBarNumbers} label={t`Bar numbers & grid lines`} /> },
  },
  {
    id: 'playbar', icon: Minus, kind: 'switch',
    Control: () => {
      const visible = useStore(s => s.playbarVisible)
      return <Switch value={visible} onChange={useStore.getState().setPlaybarVisible} label={t`Show playbar`} />
    },
    Extra: () => {
      const distance = useStore(s => s.playbarDistance)
      const practice = useStore(s => s.practicePlaybar)
      const dim = useStore(s => s.dimBelowPlaybar)
      return <div className="visual-info">
        <label className="visual-toggle">{t`Show during practice`}
          <Switch value={practice} onChange={useStore.getState().setPracticePlaybar} label={t`Show during practice`} />
        </label>
        <Slider label={t`Distance above keys`} value={distance} min={0} max={MAX_PLAYBAR_DISTANCE}
          step={1} digits={0} unit="%" onChange={useStore.getState().setPlaybarDistance} />
        <label className="visual-toggle">{t`Dim below playbar`}
          <Switch value={dim} onChange={useStore.getState().setDimBelowPlaybar} label={t`Dim below playbar`} />
        </label>
      </div>
    },
  },
  {
    id: 'graphicsQuality', icon: SlidersHorizontal, kind: 'choice',
    Control: () => {
      const quality = useStore(s => s.graphicsQuality)
      return (
        <div className="visual-quality">
          {graphicsModes.map(mode => <OptionBtn key={mode} active={quality === mode}
            onClick={() => useStore.setState({ graphicsQuality: mode })}>{mode}</OptionBtn>)}
        </div>
      )
    },
  },
  {
    id: 'performanceMeter', icon: SlidersHorizontal, kind: 'switch',
    Control: () => {
      const visible = useStore(s => s.showFrameStats)
      return <Switch value={visible} onChange={showFrameStats => useStore.setState({ showFrameStats })} label={t`Performance meter`} />
    },
  },
  {
    id: 'visualEffects', icon: Sparkles, kind: 'choice', Control: VisualPresets,
  },
]

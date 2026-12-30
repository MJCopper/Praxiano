import { graphicsModes } from '../../../utils/graphicsQuality'
import { MAX_PLAYBAR_DISTANCE } from '../../../utils/rollGeometry'
import { PlayerControls } from '../PlayerControls'
import { changeLayout, useLayoutChoice } from '../../Workspace/pianoLayout'
import { LiveStaff } from '../../Workspace/MusicalInfo'
import { SlidersHorizontal, Music2 } from 'lucide-react'
import type { CSSProperties } from 'react'
import { ZoomIn, Grid3x3, Minus, Sparkles, Undo2 } from 'lucide-react'
import { useStore } from '../../../store'
import { VisualPresets, EffectPicker, HIT_EFFECT_DESCRIPTIONS } from '../../PianoRoll/EffectPicker'
import Tooltip from '../../Tooltip'
import { Switch, OptionBtn, RollZoomStepper, GlanceLine, HitEffectColorSwatch } from '../controls'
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
      <Tooltip title={t`Drag to change`} oneLine wrapperStyle={{ display: 'block', width: '100%' }}>
        <input
          type="range" aria-label={label} aria-valuetext={unit ? value + unit : undefined} min={min} max={max} step={step} value={value}
          onChange={e => onChange(Number(e.target.value))}
          className="praxiano-slider-amber"
          style={{ '--fill': `${((value - min) / (max - min)) * 100}%` } as CSSProperties}
        />
      </Tooltip>
    </div>
  )
}

function VisualEffectsExtra() {
  const on = useStore(s => s.hitEffectsEnabled)
  const scope = useStore(s => s.hitEffectScope)
  const setScope = useStore(s => s.setHitEffectScope)
  const color = useStore(s => s.hitEffectColor)
  const setColor = useStore(s => s.setHitEffectColor)
  const pattern = useStore(s => s.hitEffectPattern)
  const intensity = useStore(s => s.hitEffectBloomIntensity)
  const spread = useStore(s => s.hitEffectBloomSpread)
  const threshold = useStore(s => s.hitEffectBloomThreshold)
  const st = useStore.getState()
  return (
    <div className="visual-effects">
      <div className="visual-options">
        <VisualPresets />
        <label className="visual-field">{t`Pattern`}<EffectPicker /></label>
        {on && <label className="visual-field">{t`Apply to`}
          <select value={scope} onChange={e => setScope(e.target.value === 'all' ? 'all' : 'keyboard')}>
            <option value="keyboard">{t`Piano only`}</option>
            <option value="all">{t`All tracks`}</option>
          </select>
        </label>}
      </div>
      {on && <>
        <div className="visual-detail">
          <span>{HIT_EFFECT_DESCRIPTIONS[pattern]}</span>
          <div className="visual-color">
            <HitEffectColorSwatch color={color} onChange={setColor} />
            {color && <button aria-label={t`Use track colors`} title={t`Use track colors`} onClick={() => setColor(null)}>
              <Undo2 size={15} />
            </button>}
          </div>
        </div>
        <div className="visual-options">
          <Slider label={t`Intensity`} value={intensity} min={0} max={4} step={0.1} digits={1} onChange={st.setHitEffectBloomIntensity} />
          <Slider label={t`Spread`} value={spread} min={0} max={12} step={0.5} digits={1} onChange={st.setHitEffectBloomSpread} />
          <Slider label={t`Threshold`} value={threshold} min={0} max={1} step={0.05} digits={2} onChange={st.setHitEffectBloomThreshold} />
        </div>
        <div className="visual-hint">{t`Lower the threshold for more glow. Raise it to highlight only the brightest areas.`}</div>
      </>}
    </div>
  )
}

function InfoOptions() {
  const layout = useLayoutChoice()
  return (
    <div className="visual-info">
      <div className="visual-options">
        <label className="visual-field">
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
        </label>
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
        <label className="visual-field">{t`Hide controls after`}
          <select value={layout.idleSeconds ?? 0} onChange={e => changeLayout({idleSeconds: Number(e.target.value)})}>
            <option value={0}>{t`Never`}</option>
            {[5,10,20,30].map(n => <option key={n} value={n}>{n} s</option>)}
          </select>
        </label>
      </div>
      <div className="visual-options">
        <label className="visual-toggle">{t`Octave guides`}
          <Switch label={t`Octave guides`} value={layout.guides} onChange={guides => changeLayout({ guides })} />
        </label>
        <label className="visual-toggle">{t`Live notation`}
          <Switch label={t`Live notation`} value={layout.staff} onChange={staff => changeLayout({ staff })} />
        </label>
        <OptionBtn active={false} onClick={() => changeLayout({}, true)}>{t`Reset layout`}</OptionBtn>
        {layout.staff && <LiveStaff />}
      </div>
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
  { id: 'playerControls', icon: SlidersHorizontal, kind: 'choice', Control: PlayerControls },
  { id: 'musicalInfo', icon: Music2, kind: 'choice', Control: InfoOptions },
  { id: 'rollZoom', icon: ZoomIn, kind: 'choice', Control: RollZoomStepper, Glance: RollZoomGlance, NameSuffix: RollZoomSuffix },
  {
    id: 'barNumbers', icon: Grid3x3, kind: 'switch',
    Control: () => { const v = useStore(s => s.showBarNumbers); return <Switch value={v} onChange={useStore.getState().setShowBarNumbers} label={t`Bar numbers & grid lines`} /> },
  },
  {
    id: 'playbar', icon: Minus, kind: 'switch',
    Control: () => { const v = useStore(s => s.playbarVisible); return <Switch value={v} onChange={useStore.getState().setPlaybarVisible} label={t`Show Playbar`} /> },
  },
  {
    id: 'playbarDistance', icon: SlidersHorizontal, kind: 'choice',
    Control: () => {
      const distance = useStore(s => s.playbarDistance)
      return <Slider label={t`Distance above keys`} value={distance} min={0} max={MAX_PLAYBAR_DISTANCE}
        step={1} digits={0} unit="%" onChange={useStore.getState().setPlaybarDistance} />
    },
  },
  {
    id: 'dimBelowPlaybar', icon: Minus, kind: 'switch',
    Control: () => { const v = useStore(s => s.dimBelowPlaybar); return <Switch value={v} onChange={useStore.getState().setDimBelowPlaybar} label={t`Dim below playbar`} /> },
  },
  {
    id: 'graphicsQuality', icon: SlidersHorizontal, kind: 'choice',
    Control: () => {
      const quality = useStore(s => s.graphicsQuality)
      const visible = useStore(s => s.showFrameStats)
      return <>
        <div className="visual-quality">
          {graphicsModes.map(mode => <OptionBtn key={mode} active={quality === mode}
            onClick={() => useStore.setState({ graphicsQuality: mode })}>{mode}</OptionBtn>)}
        </div>
        <label className="visual-toggle">
          {t`Performance meter`}
          <Switch value={visible} onChange={showFrameStats => useStore.setState({ showFrameStats })} label={t`Performance meter`} />
        </label>
      </>
    },
  },
  {
    id: 'visualEffects', icon: Sparkles, kind: 'switch', Extra: VisualEffectsExtra,
    Control: () => { const v = useStore(s => s.hitEffectsEnabled); return <Switch value={v} onChange={useStore.getState().setHitEffectsEnabled} label={t`Visual Effects`} /> },
  },
]

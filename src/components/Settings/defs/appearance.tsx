import { fullscreenLocked, changeFullscreen, fullscreenDelays, useFullscreen } from '../../Workspace/fullscreen'
import { usePracticing } from '../../../piano/usePianoTransport'
import { Maximize2, Palette, ZoomIn, RotateCcw, Sparkles, MessageSquare, Hand, Signpost, Shrink } from 'lucide-react'
import { useStore } from '../../../store'
import { t } from '../../../utils/i18n'
import { AppBgBtn, HexField, ZoomStepper, GlanceLine, InlineIcon, Switch, SubLabel, useSurface, ButtonRow } from '../controls'
import { HAND_PRESETS, DEFAULT_HAND_LH, DEFAULT_HAND_RH, handColorWarnings } from '../../../utils/handPalette'
import { useAppZoom } from '../../../hooks/useAppZoom'
import { simAvailable } from '../../../utils/midiSimulator'
import { previewNewVersion } from '../../../hooks/useUpdateCheck'
import type { SettingDef } from '../types'
import type { TourId } from '../../../utils/tours'

function ThemeControl() {
  const appTheme = useStore(s => s.appTheme)
  return (
    <ButtonRow>
      <AppBgBtn color="var(--bg-modal-header)" label={t`Dark`} active={appTheme === 'dark'} onClick={() => useStore.getState().setAppTheme('dark')} />
      <AppBgBtn color="var(--bg-warm)" label={t`Coming soon`} active={false} onClick={() => {}} comingSoon />
    </ButtonRow>
  )
}

// Show a tour again: the Settings window closes first, so the tour can point at the app
function ToursControl() {
  const songOpen = useStore(s => !!s.midi)
  const practising = usePracticing()
  const start = (id: TourId) => {
    const s = useStore.getState()
    s.closeSettingsWindow()
    setTimeout(() => useStore.getState().startTour(id), 250)
  }
  const btn = (label: string, onClick: () => void, enabled = true, tip?: string) => (
    <button onClick={enabled ? onClick : undefined} disabled={!enabled} data-hint={tip}
      style={{ flex: 1, width: '100%', whiteSpace: 'nowrap', padding: '5px 14px', borderRadius: 4, border: '1px solid var(--border2)', background: 'var(--bg-modal)',
        color: 'var(--text-inactive)', fontSize: 'var(--text-xs)', fontFamily: 'var(--font-ui)', cursor: enabled ? 'pointer' : 'default', opacity: enabled ? 1 : 0.45 }}
      onMouseEnter={e => { if (enabled) { e.currentTarget.style.color = 'var(--text-amber)'; e.currentTarget.style.borderColor = 'var(--text-amber)' } }}
      onMouseLeave={e => { e.currentTarget.style.color = 'var(--text-inactive)'; e.currentTarget.style.borderColor = 'var(--border2)' }}>
      {label}
    </button>
  )
  return (
    <ButtonRow gap={6}>
      {btn(t`First launch`, () => start('firstLaunch'))}
      {btn(t`First song`, () => start('firstSong'), songOpen, songOpen ? undefined : t`Open a song first`)}
      {btn(t`Practice mode`, () => start('practice'), practising, practising ? undefined : t`Open practice mode first`)}
    </ButtonRow>
  )
}

function AppZoomControl() {
  const z = useAppZoom()
  // tooltips in Setup only — the window card explains the buttons in text
  const surface = useSurface()
  return <ZoomStepper percent={z.percent} steps={z.steps} max={z.max} onStep={z.step} onReset={z.reset} tooltips={surface === 'setup'} />
}

// Window card: the description already gives the shortcuts — only the size cap
function AppZoomCap() {
  const z = useAppZoom()
  if (z.max >= 200) return null
  return <GlanceLine>{t`Limited to ${z.max}% at this window size.`}</GlanceLine>
}

// ── Hand colours — ready-made pairs (Control), then your own pair, clash
// notes and reset (Extra). Every change applies at once (store → CSS vars).
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

function HandSwatch({ color }: { color: string }) {
  return <span style={{ width: 14, height: 14, borderRadius: 3, background: color, border: '1px solid var(--border2)', flexShrink: 0 }} />
}

function HandPresets() {
  const lh = useStore(s => s.handColorLH), rh = useStore(s => s.handColorRH)
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 'var(--space-1)' }}>
      {HAND_PRESETS.map(p => {
        const active = same(p.lh, lh) && same(p.rh, rh)
        return (
          <button key={p.id} onClick={() => useStore.getState().setHandColors(p.lh, p.rh)} aria-pressed={active}
            style={{ display: 'grid', gridTemplateColumns: 'auto auto minmax(0, 1fr)', alignItems: 'center', gap: 4, padding: '5px 6px', borderRadius: 4,
              border: active ? '1px solid var(--accent-amber-strong)' : '1px solid var(--border2)',
              background: active ? 'var(--accent-amber-medium)' : 'var(--bg-modal)',
              color: active ? 'var(--text-amber)' : 'var(--text-inactive)',
              fontSize: 10, fontFamily: 'var(--font-ui)', cursor: 'pointer', textAlign: 'left', transition: 'all 0.12s' }}>
            <HandSwatch color={p.lh} /><HandSwatch color={p.rh} />
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', marginLeft: 2 }}>{p.name}</span>
          </button>
        )
      })}
    </div>
  )
}

function HandPicker({ label, value, onPick }: { label: string; value: string; onPick: (hex: string) => void }) {
  return (
    <div className="hand-picker">
      <label>{label}
        <span style={{ background: value }}>
          <input type="color" value={value} aria-label={t`${label} colour`}
            onChange={e => onPick(e.target.value)} />
        </span>
      </label>
      <HexField label={t`${label} colour, hex value`} value={value} onChange={onPick} />
    </div>
  )
}

// Settings window: ready-made pairs on the left half, your own on the right
function HandColorsControl() {
  const surface = useSurface()
  if (surface === 'setup') return <HandPresets />
  return (
    <div className="settings-stack-small" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', columnGap: 16, alignItems: 'start' }}>
      <div style={{ minWidth: 0 }}><SubLabel>{t`Ready-made pairs`}</SubLabel><HandPresets /></div>
      <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column' }}><HandColorsExtra /></div>
    </div>
  )
}

function HandColorsExtra() {
  const lh = useStore(s => s.handColorLH), rh = useStore(s => s.handColorRH)
  const set = useStore.getState().setHandColors
  const warnings = handColorWarnings(lh, rh)
  const isDefault = same(lh, DEFAULT_HAND_LH) && same(rh, DEFAULT_HAND_RH)
  return (
    <>
      <SubLabel>{t`Your own`}</SubLabel>
      <div style={{ display: 'grid', rowGap: 6 }}>
        <HandPicker label={t`Left`} value={lh} onPick={hex => set(hex, rh)} />
        <HandPicker label={t`Right`} value={rh} onPick={hex => set(lh, hex)} />
      </div>
      {warnings.map(w => <GlanceLine key={w}>⚠ {w}</GlanceLine>)}
      {!isDefault && (
        <button onClick={() => set(DEFAULT_HAND_LH, DEFAULT_HAND_RH)}
          style={{ marginTop: 10, alignSelf: 'flex-start', display: 'flex', alignItems: 'center', gap: 5, padding: 0, border: 'none', background: 'none',
            color: 'var(--text-inactive)', fontSize: 10, fontFamily: 'var(--font-ui)', cursor: 'pointer' }}
          onMouseEnter={e => { e.currentTarget.style.color = 'var(--text-amber)' }}
          onMouseLeave={e => { e.currentTarget.style.color = 'var(--text-inactive)' }}>
          <RotateCcw size={10} /> {t`Back to Praxiano's colours`}
        </button>
      )}
    </>
  )
}

export function NewVersionPreview() {
  if (!simAvailable) return null
  return (
    <button onClick={previewNewVersion}
      style={{ padding: '3px 6px', borderRadius: 4, border: '1px dashed var(--border2)', background: 'transparent', color: 'var(--text-inactive)',
        fontSize: 10, fontFamily: 'var(--font-ui)', cursor: 'pointer' }}>{t`New version dot`}</button>
  )
}

function FullscreenOptions() {
  const options = useFullscreen(s => s.options)
  return <div className="visual-options">
    <label className="visual-toggle">{t`Auto-hide fullscreen controls`}
      <Switch label={t`Auto-hide fullscreen controls`} value={options.autoHide} onChange={autoHide => changeFullscreen({ autoHide })} />
    </label>
    <label className="visual-field">{t`Hide delay`}
      <select disabled={!options.autoHide} value={options.delay} onChange={e => changeFullscreen({ delay: Number(e.target.value) })}>
        {fullscreenDelays.map(n => <option key={n} value={n}>{n} s</option>)}
      </select>
    </label>
    <label className="visual-toggle">{t`Show musical information in fullscreen`}
      <Switch label={t`Show musical information in fullscreen`} value={options.info} onChange={info => changeFullscreen({ info })} />
    </label>
    {!fullscreenLocked() && <label className="visual-toggle">{t`Start in fullscreen`}
      <Switch label={t`Start in fullscreen`} value={options.startup} onChange={startup => changeFullscreen({ startup })} />
    </label>}
  </div>
}

export const APPEARANCE_DEFS: SettingDef[] = [
  { id: 'fullscreen', icon: Maximize2, kind: 'choice', Control: FullscreenOptions },
  { id: 'theme', icon: Palette, kind: 'choice', Control: ThemeControl },
  { id: 'handColors', icon: Hand, kind: 'choice', Control: HandColorsControl },
  { id: 'appZoom', icon: ZoomIn, kind: 'inline', Control: AppZoomControl, Extra: AppZoomCap,
    Description: () => <>{t`Makes everything in Praxiano bigger or smaller. Ctrl + / Ctrl − / Ctrl 0 work exactly as in a web browser.`} {t`Click`} <InlineIcon><RotateCcw size={10} /></InlineIcon> {t`to reset.`}</> },
  {
    id: 'fitToWindow', icon: Shrink, kind: 'switch',
    Control: () => { const v = useStore(s => s.fitToWindow); return <Switch value={v} onChange={useStore.getState().setFitToWindow} label={t`Fit to small windows`} /> },
  },
  {
    id: 'tooltips', icon: MessageSquare, kind: 'switch',
    Control: () => { const v = useStore(s => s.tooltipsEnabled); return <Switch value={v} onChange={useStore.getState().setTooltipsEnabled} label={t`Tooltips`} /> },
  },
  { id: 'tours', icon: Signpost, kind: 'choice', Control: ToursControl },
  {
    id: 'starmap', icon: Sparkles, kind: 'switch',
    Control: () => { const v = useStore(s => s.starmapEnabled); return <Switch value={v} onChange={useStore.getState().setStarmapEnabled} label={t`Starmap`} /> },
  },
]

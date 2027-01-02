import { MobileSetting } from '../MobileSettings'
import { fullscreenLocked, changeFullscreen, fullscreenDelays, useFullscreen } from '../../Workspace/fullscreen'
import { Maximize2, ZoomIn, RotateCcw } from 'lucide-react'
import { t } from '../../../utils/i18n'
import { ZoomStepper, GlanceLine, InlineIcon, Switch } from '../controls'
import { useAppZoom } from '../../../hooks/useAppZoom'
import { simAvailable } from '../../../utils/midiSimulator'
import { previewNewVersion } from '../../../hooks/useUpdateCheck'
import type { SettingDef } from '../types'
function AppZoomControl() {
  const z = useAppZoom()
  return <ZoomStepper percent={z.percent} steps={z.steps} max={z.max} onStep={z.step} onReset={z.reset} />
}

// Window card: the description already gives the shortcuts — only the size cap
function AppZoomCap() {
  const z = useAppZoom()
  if (z.max >= 200) return null
  return <GlanceLine>{t`Limited to ${z.max}% at this window size.`}</GlanceLine>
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
    <MobileSetting name="Orientation" />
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
  { id: 'appZoom', icon: ZoomIn, kind: 'inline', Control: AppZoomControl, Extra: AppZoomCap,
    Description: () => <>{t`Makes everything in Praxiano bigger or smaller. Ctrl + / Ctrl − / Ctrl 0 work exactly as in a web browser.`} {t`Click`} <InlineIcon><RotateCcw size={10} /></InlineIcon> {t`to reset.`}</> },
]

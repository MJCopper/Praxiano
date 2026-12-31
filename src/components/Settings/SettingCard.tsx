import { isAndroidApp } from '../../platform/android/runtime'
import { CompactSettings } from './SettingsSection'
import { memo, useContext, useId, type ReactNode } from 'react'
import { SETTING_BY_ID, type SettingId } from './catalog'
import { DEFS } from './defs'
import { BetaBadge, SurfaceContext } from './controls'

const always = () => true

// Catalog text with **bold** words and ==amber== signs (like the ← → keys)
export function richText(text: string): ReactNode {
  return text.split(/(\*\*.+?\*\*|==.+?==)/g).map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) return <b key={i} style={{ fontWeight: 600, color: 'var(--text-default)' }}>{part.slice(2, -2)}</b>
    if (part.startsWith('==') && part.endsWith('==') && part.length > 4) return <span key={i} style={{ color: 'var(--text-amber)', fontStyle: 'normal' }}>{part.slice(2, -2)}</span>
    return part
  })
}

// ── One setting in the Settings window: icon + name (switch on the right),
// full description, then its controls, glance lines and follow-up options.
const desktopSettings = new Set<SettingId>(['openWith', 'chordTranscription', 'showLyrics', 'tags', 'soundFonts', 'exportAudio', 'noteEditor', 'saveTrackChanges', 'unsavedWarning', 'appZoom', 'fitToWindow', 'tours', 'translationUpdates', 'resetSettings'])

export const settingAvailable = (id: SettingId) =>
  id === 'vstInstrument' ? !isAndroidApp && navigator.userAgent.includes('Windows') && !!window.electronAPI?.vst
    : !isAndroidApp || !desktopSettings.has(id)

export const SettingCard = memo(function SettingCard({ id }: { id: SettingId }) {
  const def = DEFS[id], info = SETTING_BY_ID[id]
  const useVisible = def.useVisible ?? always
  const visible = useVisible()
  const labelId = useId()
  const compact = useContext(CompactSettings)
  if (!visible || !settingAvailable(id)) return null
  const { Control, Glance, Extra, Description, NameSuffix, NameRight, icon: Icon } = def
  const onNameLine = def.kind !== 'choice'
  const controlFirst = def.layout === 'controlFirst'
  // A line break written into the words starts a new line; otherwise whole words wrap
  const descStyle = { fontSize: '12px', color: 'var(--text-muted)', lineHeight: 1.5, fontFamily: 'var(--font-ui)',
    whiteSpace: 'pre-line', hyphens: 'manual', overflowWrap: 'anywhere' } as const
  const brief = compact && info.summary && (def.kind === 'switch' || id === 'graphicsQuality' || id === 'midiKeyboards')
  const descText = Description ? <Description /> : richText(brief ? info.summary : info.description)
  // Name and switch on the first line. With a switch (or a small control) on the
  // name line, the description sits in the left column under the name, so its
  // lines end 10 px before the switch and never run underneath it.
  const head = (
    <div className="settings-card-heading" onClick={event => {
      const target = event.target
      if (!(target instanceof Element) || target.closest('button,input,select,label,a,summary') || window.getSelection()?.toString()) return
      event.currentTarget.querySelector<HTMLButtonElement>(':scope > button[role=switch]')?.click()
    }} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', alignItems: 'center', columnGap: 10, rowGap: 6, minHeight: 20 }}>
      <div id={labelId} style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0,
        fontSize: '14px', color: 'var(--text-default)', fontWeight: 600 }}>
        <Icon size={13} strokeWidth={1.5} style={{ color: 'var(--text-amber)', flexShrink: 0 }} />
        <span style={{ overflowWrap: 'anywhere' }}>{info.name}{NameSuffix && <> <NameSuffix /></>}</span>
        {def.badge === 'beta' && <BetaBadge />}
      </div>
      {onNameLine ? <Control /> : NameRight ? <NameRight /> : <span />}
      {!controlFirst && <div style={{ ...descStyle, gridColumn: onNameLine ? '1' : '1 / -1' }}>{descText}</div>}
    </div>
  )
  return (
    <SurfaceContext.Provider value="window">
    <div data-setting-card={id} tabIndex={-1} role="group" aria-labelledby={labelId} style={{
      background: 'var(--bg-tile)', border: `1px solid ${def.notice ? 'var(--accent-amber-strong)' : 'var(--border2)'}`, borderRadius: 'var(--radius-lg)',
      padding: '12px 14px', minWidth: 0, display: 'flex', flexDirection: 'column', height: '100%', boxSizing: 'border-box',
    }}>
      {head}
      {controlFirst ? (
        <>
          {!onNameLine && <div style={{ marginTop: 4 }}><Control /></div>}
          {Glance && <Glance />}
          <div style={{ ...descStyle, marginTop: 10 }}>{descText}</div>
        </>
      ) : (
        <>
          {!onNameLine && <div style={{ marginTop: 10 }}><Control /></div>}
          {Glance && <Glance />}
        </>
      )}
      {Extra && <Extra />}
    </div>
    </SurfaceContext.Provider>
  )
})

import { usePracticing } from '../../piano/usePianoTransport'
import { useStore, playbarOn } from '../../store'
import { t } from '../../utils/i18n'
import { isPortableSize } from '../../utils/keyLayout'
import { playerViews, useWorkspaceView, selectView } from './playerViews'
import './viewPicker.css'

export function usePlayerView() {
  return { ...useWorkspaceView(), views: playerViews() }
}

export function ViewPicker({ close, beforeSelect }: { close: () => void; beforeSelect?: () => void }) {
  const { choices, current, views } = usePlayerView()
  return (
    <>
      <div className="ws-menu-grid view-picker" role="group" aria-label={t`View`}>
        {choices.map((id) => {
          const { name, icon: Icon, tip } = views[id]
          return (
            <button
              key={id}
              data-hint={tip}
              aria-pressed={current === id}
              onClick={() => {
                beforeSelect?.()
                selectView(id)
                close()
              }}
            >
              <Icon size={17} />
              {name}
            </button>
          )
        })}
      </div>
      {current === 'roll' && <WaterfallOptions />}
    </>
  )
}

function WaterfallOptions() {
  const active = usePracticing()
  const portable = useStore((s) => isPortableSize(s.keyboardSize))
  const line = useStore(playbarOn)
  const dim = useStore((s) => s.dimBelowPlaybar)
  const bars = useStore((s) => s.showBarNumbers)
  const store = useStore.getState()
  return (
    <div className="waterfall-options" role="group" aria-label={t`Waterfall settings`}>
      <label>
        <input
          type="checkbox"
          disabled={portable}
          checked={line}
          onChange={(e) => (active ? store.setPracticePlaybar : store.setPlaybarVisible)(e.target.checked)}
        />
        {t`Playbar`}
      </label>
      <label>
        <input
          type="checkbox"
          disabled={!line}
          checked={line && dim}
          onChange={(e) => store.setDimBelowPlaybar(e.target.checked)}
        />
        {t`Dim below playbar`}
      </label>
      <label>
        <input type="checkbox" checked={bars} onChange={(e) => store.setShowBarNumbers(e.target.checked)} />
        {t`Bar numbers & grid lines`}
      </label>
      {portable && <small>{t`The playbar stays on for 25, 32, 37 and 49 keys.`}</small>}
    </div>
  )
}

import { usePractice } from '../../practice/practiceMode'
import { useCompactAndroidLayout } from '../../platform/android/runtime'
import { useSheet } from '../Practice/SheetPanel'
import { useStore, playbarOn } from '../../store'
import { t } from '../../utils/i18n'
import { isPortableSize } from '../../utils/keyLayout'
import { playerViews, viewIds, selectView } from './playerViews'
import './viewPicker.css'

export function usePlayerView() {
  const compact = useCompactAndroidLayout()
  const view = usePractice((s) => s.view)
  const pdf = useSheet((s) => s.open)
  const current = pdf ? 'pdf' : compact && view === 'split' ? 'score' : view
  return { compact, current, views: playerViews() } as const
}

export function ViewPicker({ close, beforeSelect }: { close: () => void; beforeSelect?: () => void }) {
  const { compact, current, views } = usePlayerView()
  const trial = usePractice((s) => s.trial)
  return (
    <>
      <div className="ws-menu-grid view-picker" role="group" aria-label={t`View`}>
        {([...viewIds(compact, trial), 'pdf'] as const).map((id) => {
          const { name, icon: Icon, tip } = views[id]
          return (
            <button
              key={id}
              title={tip}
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
  const active = usePractice((s) => s.active)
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
      {portable && <small>{t`The playbar stays on for 25, 37 and 49 keys.`}</small>}
    </div>
  )
}

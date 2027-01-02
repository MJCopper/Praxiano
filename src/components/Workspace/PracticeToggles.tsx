import { PianoEngine } from '../../piano/PianoEngine'
import { usePianoHands, usePianoTransport } from '../../piano/usePianoTransport'
import { toggleAutoLeft } from '../../practice/practiceMode'
import { t } from '../../utils/i18n'

export function PracticeToggles() {
  const { practice, wait, holding, usable } = usePianoTransport()
  const { available, auto } = usePianoHands()
  if (!practice) return null
  const waitHint = holding ? t`Waiting for the correct note or chord` : t`Wait for the correct note or chord`
  const autoHint = available ? t`Praxiano plays the left hand with sustain` : t`Requires left- and right-hand practice parts`
  return <>
    <button aria-pressed={wait} disabled={!usable} onClick={PianoEngine.toggleWait}
      data-hint={waitHint} aria-description={waitHint}>{t`Wait`}</button>
    <button aria-pressed={auto} disabled={!usable || !available} onClick={toggleAutoLeft}
      data-hint={autoHint} aria-description={autoHint}>{t`Auto left`}</button>
  </>
}

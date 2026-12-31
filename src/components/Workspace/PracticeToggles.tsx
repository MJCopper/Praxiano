import { Hand, Hourglass } from 'lucide-react'
import { PianoEngine } from '../../piano/PianoEngine'
import { usePianoHands, usePianoTransport } from '../../piano/usePianoTransport'
import { toggleAutoLeft } from '../../practice/practiceMode'
import { t } from '../../utils/i18n'
import Tooltip from '../Tooltip'
import { HandMarks } from '../Practice/practiceBar'
import { IconAction } from './Controls'

// The compact desktop bar has a hand selector. Its Auto left shortcut lives
// in the practice menu. Mobile and the expanded strip show it beside Wait.
export function PracticeToggles({ placement, showWait = true }: {
  placement: 'compact' | 'mobile' | 'strip' | 'menu'
  showWait?: boolean
}) {
  const { practice, wait, holding, usable } = usePianoTransport()
  const { available, auto } = usePianoHands()
  if (!practice) return null
  const waitProps = { 'aria-pressed': wait, onClick: PianoEngine.toggleWait, disabled: !usable }
  const autoProps = { 'aria-pressed': auto, onClick: toggleAutoLeft, disabled: !usable || !available }
  if (placement === 'menu') return <>
    <button {...waitProps}>{t`Wait`}</button>
    <button {...autoProps}>{t`Auto left`}</button>
  </>

  const mobile = placement === 'mobile'
  const strip = placement === 'strip'
  const waitButton = <IconAction {...waitProps} label={t`Wait`}
    aria-label={mobile ? t`Wait for next note` : t`Wait`}
    data-tour={strip ? 'practice-wait' : undefined}
    title={strip ? undefined : holding ? t`Waiting for the correct note or chord` : t`Wait for the correct note or chord`}>
    <Hourglass size={mobile ? 19 : strip ? 18 : 24} strokeWidth={strip ? 1.5 : 2} />
  </IconAction>
  const autoButton = <IconAction {...autoProps} label={t`Auto left`} aria-label={t`Auto left hand`}
    title={strip ? undefined : available ? t`Praxiano plays the left hand with sustain` : t`Requires left- and right-hand practice parts`}>
    {strip ? <HandMarks hand="L" /> : <Hand size={19} />}
  </IconAction>
  return <>
    {showWait && (strip
      ? <Tooltip placement="top" title={wait ? t`Wait: on` : t`Wait: off`}
          description={t`On, your keys play the notes and move you through the song. Off, the song plays continuously.`}>
          {waitButton}
        </Tooltip>
      : waitButton)}
    {wait && placement !== 'compact' && (strip
      ? <Tooltip title={t`Auto left hand`} placement="top" description={available
          ? t`Praxiano plays the left hand with sustain while your right hand leads.`
          : t`Available when the song has left- and right-hand practice parts.`}>
          {autoButton}
        </Tooltip>
      : autoButton)}
  </>
}

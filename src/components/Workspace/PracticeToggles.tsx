import { Hourglass } from 'lucide-react'
import { PianoEngine } from '../../piano/PianoEngine'
import { usePianoHands, usePianoTransport } from '../../piano/usePianoTransport'
import { toggleAutoLeft } from '../../practice/practiceMode'
import { t } from '../../utils/i18n'
import Tooltip from '../Tooltip'
import { HandMarks } from '../Practice/practiceBar'
import { IconAction } from './Controls'

export function PracticeToggles({ placement, showWait = true }: {
  placement: 'strip' | 'menu'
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

  const waitButton = <IconAction {...waitProps} label={t`Wait`}
    aria-label={t`Wait`}
    data-tour={'practice-wait'}
    aria-description={holding ? t`Waiting for the correct note or chord` : t`Wait for the correct note or chord`}>
    <Hourglass size={18} strokeWidth={1.5} />
  </IconAction>
  const autoButton = <IconAction {...autoProps} label={t`Auto left`} aria-label={t`Auto left hand`}
    aria-description={available ? t`Praxiano plays the left hand with sustain` : t`Requires left- and right-hand practice parts`}>
    <HandMarks hand="L" />
  </IconAction>
  return <>
    {showWait && <Tooltip placement="top" title={wait ? t`Wait: on` : t`Wait: off`}
          description={t`On, your keys play the notes and move you through the song. Off, the song plays continuously.`}>
          {waitButton}
        </Tooltip>}
    {wait && <Tooltip title={t`Auto left hand`} placement="top" description={available
          ? t`Praxiano plays the left hand with sustain while your right hand leads.`
          : t`Available when the song has left- and right-hand practice parts.`}>
          {autoButton}
        </Tooltip>}
  </>
}

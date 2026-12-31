import { PianoEngine } from '../../piano/PianoEngine'
import { usePianoSpeed, usePianoToolbar } from '../../piano/usePianoTransport'
import { t } from '../../utils/i18n'
import { Stepper } from './Controls'

export function PianoSpeed() {
  const speed = usePianoSpeed()
  const { limits } = usePianoToolbar()
  return <Stepper label={t`Speed (%)`} value={speed} {...limits} change={PianoEngine.setSpeed} />
}

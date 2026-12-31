import { PianoEngine } from '../../piano/PianoEngine'
import { usePianoSpeed, usePianoToolbar } from '../../piano/usePianoTransport'
import { t } from '../../utils/i18n'
import { Stepper } from './Controls'

export function PianoSpeed({ toolbar = false }: { toolbar?: boolean } = {}) {
  const speed = usePianoSpeed()
  const { limits } = usePianoToolbar()
  return <Stepper label={t`Speed (%)`} value={speed} {...limits} change={PianoEngine.setSpeed}
    hints={toolbar ? {
      decrease: t`Decrease playback speed`,
      value: t`Enter playback speed (%)`,
      increase: t`Increase playback speed`,
    } : undefined} />
}

import { t } from '../utils/i18n'

export function outputLabel(engine: 'gm' | 'samples' | 'native' | 'external', vstMode: boolean) {
  switch (engine) {
    case 'gm': return t`Basic`
    case 'samples': return t`Studio`
    case 'native': return t`Native`
    case 'external': return vstMode ? 'VST3' : 'MIDI'
  }
}

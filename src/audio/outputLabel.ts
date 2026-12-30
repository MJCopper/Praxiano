import { t } from '../utils/i18n'

export function outputLabel(engine: 'gm' | 'samples' | 'native' | 'external', vstMode: boolean) {
  switch (engine) {
    case 'gm': return t`Basic`
    case 'samples':
    case 'native': return t`SoundFont`
    case 'external': return vstMode ? 'VST3' : 'MIDI'
  }
}

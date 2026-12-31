import { t } from './i18n'
import { isPraxianoVersionBase, stripPraxianoSuffix } from './praxianoVersioning'

// ── A song's name as shown (top bars, practice mode): no .mid and no
// "_PRAXIANO_v3" ending (5. 12. review: the file naming leaked to the learner).
// Which version it is goes beside it, in words. ─────────────────────────────
const noExt = (fileName: string) => fileName.replace(/\.(mid|midi)$/i, '')

export function withoutMidiExtension(fileName: string): string {
  return fileName.replace(/\.(mid|midi|kar)$/i, '')
}

export function songTitle(fileName: string): string {
  return withoutMidiExtension(stripPraxianoSuffix(noExt(fileName)))
}

/** "Simple piano", "Melody on top", "Your version" for a version Praxiano saved; null for the song as it came */
export function versionWords(fileName: string, arranged?: { mode?: string } | null): string | null {
  if (!isPraxianoVersionBase(noExt(fileName))) return null
  return arranged?.mode === 'easier' ? t`Simple piano` : arranged?.mode === 'tune' ? t`Melody on top` : t`Your version`
}

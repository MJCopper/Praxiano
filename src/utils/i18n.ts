import { CATALOGS } from '../i18n/catalogs'
import { isReady, type Snapshot, type WordCounts } from '../i18n/readiness'
import bundledTranslations from '../i18n/translations.json'
import type { BootState } from '../../electron/translations'

const ENGLISH = 'en'
const PSEUDO = 'pseudo'

const BUNDLED = bundledTranslations as Snapshot

// What the main process read from disk before the page started (null outside the app)
function readBoot(): BootState | null {
  try { return (typeof window !== 'undefined' && window.electronAPI?.i18nBoot?.()) || null } catch { return null }
}
const boot = readBoot()

// Words Praxiano has: shipped with the app, or downloaded earlier
export const hasWords = (code: string, b: BootState | null = boot): boolean => !!CATALOGS[code] || !!b?.downloaded[code]
export const isLanguageReady = (code: string, b: BootState | null = boot): boolean =>
  isReady(code, { live: b?.stats ?? null, bundled: BUNDLED, remote: b?.remote ?? null, seenReady: b?.seenReady ?? [] })
// The words for a language: downloaded ones on top of the shipped ones, so a text reworded since
// the download (its old wording gone from Weblate's file) still shows its shipped translation
export function wordsFor(code: string, b: BootState | null = boot, catalogs: Record<string, Record<string, string>> = CATALOGS): Record<string, string> | undefined {
  const got = b?.downloaded[code]?.catalog
  return got ? { ...catalogs[code], ...got } : catalogs[code]
}

// What start-up knows, for the Settings page and the menu
function codesWithWords(b: BootState | null): string[] {
  return [...new Set([...Object.keys(CATALOGS), ...Object.keys(b?.downloaded ?? {})])]
}
export const startup: { ready: string[]; have: Record<string, string | null>; counts: Record<string, WordCounts | undefined>; boot: BootState | null } = {
  ready: [...new Set([...codesWithWords(boot), ...Object.keys(BUNDLED), ...(boot?.stats?.map(s => s.code) ?? []), ...Object.keys(boot?.remote ?? {}), ...(boot?.seenReady ?? [])])]
    .filter(c => c !== ENGLISH && isLanguageReady(c)),
  have: Object.fromEntries(codesWithWords(boot).map(c => [c, boot?.downloaded[c]?.lastChange ?? BUNDLED[c]?.lastChange ?? null])),
  // how many texts each had then, from the same place as its date
  counts: Object.fromEntries(codesWithWords(boot).map(c => [c, boot?.downloaded[c] ? boot.downloaded[c].counts : BUNDLED[c]])),
  boot,
}

// The codes a computer language could mean, best match first. Traditional Chinese
// readers aren't sent to Simplified: they get English until Praxiano has their script.
function codesForLocale(locale: string): string[] {
  const parts = locale.replace(/_/g, '-').split('-').filter(Boolean)
  if (!parts.length) return []
  const lang = parts[0].toLowerCase()
  const tag = parts.join('-').toLowerCase()
  if (lang === 'zh') return /hant|-tw|-hk|-mo/.test(tag) ? [] : ['zh_Hans']
  const region = parts.slice(1).find(p => /^[A-Za-z]{2}$/.test(p))
  return [...(region ? [`${lang}_${region.toUpperCase()}`] : []), lang]
}

export function languageForLocale(locale: string, ok: (code: string) => boolean): string {
  return codesForLocale(locale).find(ok) ?? ENGLISH
}

export function resolveLanguage(locale: string, ready: (code: string) => boolean, has: (code: string) => boolean): string {
  return languageForLocale(locale, c => has(c) && ready(c))
}

export function chooseStartup(locale: string, b: BootState | null = boot): { code: string; catalog: Record<string, string> | undefined } {
  const code = resolveLanguage(locale, c => isLanguageReady(c, b), c => hasWords(c, b))
  return { code, catalog: wordsFor(code, b) }
}

// The computer's language: the one main read, so both sides pick the same; the page's own if main gave none
export const systemLocale = (b: BootState | null, own: string): string => b?.locale || own

const initial = chooseStartup(systemLocale(boot, typeof navigator === 'undefined' ? '' : navigator.language))
export const currentLanguage = initial.code
let language = currentLanguage
let catalog = initial.catalog

// Electron resolves the system locale once the app is ready.
export function applyLanguage(code: string, words?: Record<string, string>) {
  language = code
  catalog = words ?? CATALOGS[code]
}

const ACCENTS: Record<string, string> = { a: 'á', e: 'é', i: 'í', o: 'ó', u: 'ú', A: 'Á', E: 'É', I: 'Í', O: 'Ó', U: 'Ú' }
export const pseudo = (text: string): string =>
  `[${text.replace(/[aeiouAEIOU]/g, v => ACCENTS[v])}${'~'.repeat(Math.ceil(text.length * 0.3))}]`

if (typeof document !== 'undefined' && document.documentElement) {
  document.documentElement.lang = currentLanguage === PSEUDO ? 'en' : currentLanguage.replace(/_/g, '-')
}

// Same key as scripts/i18n-extract.mjs: the English with ${…} parts as {{v0}}, {{v1}}…
export function translated(found: Record<string, string> | undefined, strings: readonly string[], values: unknown[]): string {
  const text = found?.[strings.reduce((acc, str, i) => acc + str + (i < values.length ? `{{v${i}}}` : ''), '')]
  if (text) return text.replace(/\{\{v(\d+)\}\}/g, (_, i) => String(values[Number(i)]))
  return strings.reduce((acc, str, i) => acc + str + (i < values.length ? String(values[i]) : ''), '')
}

// A name that's also data, marked with n() (i18n/mark.ts), translated for showing
export function tName(name: string): string {
  return language === PSEUDO ? pseudo(name) : catalog?.[name] || name
}

export function t(strings: TemplateStringsArray, ...values: unknown[]): string {
  if (language === PSEUDO) return pseudo(translated(undefined, strings, values))
  return translated(catalog, strings, values)
}

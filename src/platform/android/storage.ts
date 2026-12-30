import { readLegacyClientPrefs } from '../../utils/clientPrefs'
import { startupPrefsFrom, type FileEvent, type HandCache } from '../../practice/librarySql'
import { androidPracticeDatabase } from './practiceDatabase'

function read<T>(key: string, fallback: T): T {
  try { return JSON.parse(localStorage.getItem('praxiano.android.' + key) ?? 'null') ?? fallback }
  catch { return fallback }
}
export const androidStorage = androidPracticeDatabase(() => {
  const ids = read<Record<string, string>>('songIds', {})
  return Object.entries(ids).flatMap(([path, id]) => {
    const data = read<unknown>('practice.' + id, null)
    return data === null ? [] : [{ path, data }]
  })
}, () => {
  const ids = read<Record<string, string>>('songIds', {})
  const hands = read<Partial<HandCache>>('hands', {})
  return {
    prefs: read('prefs', {}),
    logs: Object.entries(ids).map(([path, id]) => [path, read<FileEvent[]>('log.' + id, [])]),
    handCache: {
      readings: Array.isArray(hands.readings) ? hands.readings : [],
      done: Array.isArray(hands.done) ? hands.done : [],
    },
  }
}, () => {
  const client = readLegacyClientPrefs(localStorage)
  const storedLanguage = read<string | null>('language', null)
  return { ...startupPrefsFrom(read('prefs', {})), ...(storedLanguage ? { language: storedLanguage } : {}), ...client }
})

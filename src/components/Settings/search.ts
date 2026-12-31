import { GROUPS, SETTINGS, type GroupInfo, type SettingInfo } from './catalog'

export const MIN_CARD_WIDTH = 220
export const CARD_GAP = 12

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

const searchIndex = SETTINGS.map(setting => ({
  setting,
  text: norm([setting.name, setting.summary, setting.description, setting.keywords].join(' ')),
}))

// Every word of the query must appear in the setting's name, description or
// keywords. Results come back grouped, in group order then setting order.
export function searchSettings(query: string): { group: GroupInfo; settings: SettingInfo[] }[] {
  const words = norm(query).split(/\s+/).filter(Boolean)
  if (words.length === 0) return []
  const hits = searchIndex.filter(({ text }) => words.every(w => text.includes(w))).map(hit => hit.setting)
  return GROUPS
    .map(group => ({ group, settings: hits.filter(s => s.group === group.id) }))
    .filter(r => r.settings.length > 0)
}

// 3 across (2 for a two-setting group), fewer when the cards would get
// narrower than MIN_CARD_WIDTH; never 0 (width 0 = not measured yet).
export function gridColumns(count: number, width: number): number {
  const wanted = count === 2 ? 2 : Math.min(3, Math.max(1, count))
  const fits = Math.floor((width + CARD_GAP) / (MIN_CARD_WIDTH + CARD_GAP))
  return Math.max(1, Math.min(wanted, fits))
}

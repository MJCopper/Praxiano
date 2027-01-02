import { GROUPS, SETTINGS, SETTING_BY_ID } from './catalog'
import { searchSettings, gridColumns, MIN_CARD_WIDTH, CARD_GAP } from './search'

export function runCatalogTest(): number {
  console.group('[settings catalog] self-check')
  let pass = 0, fail = 0
  const check = (c: boolean, m: string) => { c ? pass++ : (fail++, console.error('FAIL:', m)) }

  // Group order and labels
  check(GROUPS.map(g => g.id).join() === 'audio,midi,keyboard,playback-editing,practice,notation,piano-roll,sync,advanced,devtools', 'group order')
  check(GROUPS.filter(g => g.id !== 'devtools').length === 9, 'nine settings categories')
  check(GROUPS.every(g => g.intro.length > 5 && g.intro.length <= 40 && !g.intro.includes('Praxiano')), 'short heading (no "Praxiano") on every group')

  // 2. unique ids, every setting in a known group, every group non-empty, sizes per spec §4
  const ids = SETTINGS.map(s => s.id)
  check(new Set(ids).size === ids.length, 'unique setting ids')
  const count = (g: string) => SETTINGS.filter(s => s.group === g).length
  check([4, 10, 4, 7, 16, 11, 8, 1, 4, 20].join() === GROUPS.map(g => count(g.id)).join(), `group sizes ${GROUPS.map(g => count(g.id))}`)
  check(SETTINGS.every(s => s.name && s.summary && (s.id === 'fullscreen' ? !s.description : s.description)), 'Fullscreen omits the setting description')
  check(SETTINGS.every(s => s.summary.split('\n').length <= 2 && s.summary.length <= 90), 'summaries are short (one line, or two at most)')

  // 2b. a tabbed group's tabs hold each of its settings exactly once
  for (const g of GROUPS.filter(g => g.tabs)) {
    const keys = g.tabs!.map(tab => tab.key)
    check(keys.every(Boolean) && new Set(keys).size === keys.length, `${g.id} has distinct search destinations`)
    const inTabs = g.tabs!.flatMap(tb => [...tb.ids, ...(tb.wide ?? [])])
    const own = SETTINGS.filter(s => s.group === g.id).map(s => s.id)
    check(inTabs.length === own.length && own.every(id => inTabs.includes(id)), `${g.id} tabs cover its settings once`)
  }

  check(['fullscreen', 'appZoom'].every(id => searchSettings('appearance').some(r =>
    r.group.id === 'piano-roll' && r.settings.some(s => s.id === id))), 'Appearance finds display options under Visuals')
  check(SETTING_BY_ID.vstInstrument.group === 'audio', 'VST3 in Audio')
  for (const name of ['Subtle', 'Glow', 'Mist', 'Cinematic', 'Classic', 'Neon Mist'])
    check(searchSettings(name).some(r => r.settings.some(s => s.id === 'visualEffects')), 'find waterfall effects by ' + name)
  for (const query of ['show playbar', 'playbar distance', 'dim below playbar']) {
    check(searchSettings(query).some(r => r.settings.some(s => s.id === 'playbar')), 'find ' + query)
  }

  // 4. search: name, description, keywords; case + accent insensitive; all words must match
  check(searchSettings('').length === 0 && searchSettings('   ').length === 0, 'empty query -> no results')
  const ids0 = (q: string) => searchSettings(q).flatMap(r => r.settings.map(s => s.id))
  check(ids0('hand assignment').includes('maxFingers'), 'hand limits remain searchable')
  check(ids0('learning preferences').includes('learningPreferences'), 'learning preferences are searchable')
  check(GROUPS.find(g => g.id === 'practice')?.tabs?.find(t => t.key === 'learning')?.ids.includes('learningPreferences') === true, 'Home learning shortcut target')
  check(ids0('tempo warnings').includes('tempoWarnings'), 'by name')
  check(ids0('TEMPO WARNINGS').includes('tempoWarnings'), 'case-insensitive')
  check(ids0('solfege').includes('displaySystem'), 'accent-insensitive (Solfège)')
  check(ids0('soundfont').includes('soundFonts'), 'by keyword')
  check(ids0('tempo warnings').includes('tempoWarnings') && !ids0('tempo warnings').includes('tempoDisplay'), 'all words must match')
  const grouped = searchSettings('show')
  check(grouped.every((r, i) => i === 0 || GROUPS.indexOf(r.group) > GROUPS.indexOf(grouped[i - 1].group)), 'results in group order')
  check(searchSettings('zzzqqq').length === 0, 'no match -> empty')

  // 5. grid columns: 3 (or 2 for a 2-setting group) when wide, fewer when narrow, never 0
  const wide = 3 * MIN_CARD_WIDTH + 2 * CARD_GAP + 40
  check(gridColumns(7, wide) === 3 && gridColumns(2, wide) === 2 && gridColumns(1, wide) === 1, 'wide: 3 / 2 / 1')
  check(gridColumns(7, 2 * MIN_CARD_WIDTH + CARD_GAP + 5) === 2, 'mid width: 2')
  check(gridColumns(7, 300) === 1 && gridColumns(7, 0) === 1, 'narrow / unmeasured: 1')


  console.log(`settings catalog: ${pass} passed, ${fail} failed`)
  console.groupEnd()
  return fail
}

import { DEFS } from './defs'
export function runDefsCoverageTest(): number {
  let fail = 0
  for (const s of SETTINGS) if (!DEFS[s.id]) { fail++; console.error('FAIL: no def for', s.id) }
  for (const id of Object.keys(DEFS)) if (!SETTINGS.some(s => s.id === id)) { fail++; console.error('FAIL: def without catalog entry', id) }
  console.log(`defs coverage: ${fail} failed`)
  return fail
}

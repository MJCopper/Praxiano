// Freeze the sample before scoring. Source staff names are weak labels only.
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join, basename } from 'node:path'
import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import assert from 'node:assert/strict'
import midiPackage from '@tonejs/midi'
import { lessonReader } from '../../src/practice/lessonReader'
import { blindHands } from '../../src/practice/blindHands'
const { Midi } = midiPackage
const [mode, manifest, out] = process.argv.slice(2)
const root = 'release/MIDI',
  folder = 'Sources/MIDI-Organized/'
const hash = (data) => createHash('sha256').update(data).digest('hex')
const clean = (s) =>
  s
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
function title(file) {
  return clean(
    basename(file)
      .replace(/\.midi?$/i, '')
      .replace(/ - (easy|medium|hard|simple)$/i, '')
      .replace(/^.*? - /, '')
      .replace(/\(theme\)/gi, ''),
  )
}
function motifs(notes) {
  const patterns = []
  for (let i = 12; i < notes.length; i++) {
    let key = ''
    for (let j = i - 11; j <= i; j++) key += String.fromCharCode(128 + notes[j] - notes[j - 1])
    patterns.push(key)
  }
  return patterns
}
function hand(name) {
  const s = name.toLowerCase().replace(/[.\-_]/g, ' ')
  const r = /\b(right|rh|r h|rechts|main droite|mano destra)\b/.test(s)
  const l = /\b(left|lh|l h|links|main gauche|mano sinistra)\b/.test(s)
  return r === l ? null : r ? 'R' : 'L'
}
function load(buf) {
  const tracks = new Midi(buf).tracks.filter((t) => t.notes.length)
  if (
    tracks.length !== 2 ||
    tracks.some((t) => t.instrument.percussion || t.instrument.number > 7 || t.notes.length < 25)
  )
    return
  const hands = tracks.map((t) => hand(t.name))
  if (!hands[0] || !hands[1] || hands[0] === hands[1]) return
  const notes = tracks.flatMap((t, j) =>
    t.notes.map((n) => ({ midi: n.midi, time: n.time, duration: n.duration, tick: n.ticks, hand: hands[j] })),
  )
  if (
    notes.length < 150 ||
    notes.length > 6000 ||
    notes.some((n) => !Number.isFinite(n.time + n.duration) || n.duration <= 0)
  )
    return
  notes.sort((a, b) => a.time - b.time || a.midi - b.midi || a.duration - b.duration)
  return { notes, names: tracks.map((t) => t.name) }
}
if (mode === 'select' || mode === 'select-engine') {
  const db = new DatabaseSync(join(root, 'Hand-Training/lesson-review/training.sqlite'), { readOnly: true })
  const seen = new Set(),
    excluded = new Set(),
    titles = new Set(),
    paths = new Set()
  for (const { file, source, sha256, rowid } of db.prepare('select rowid,* from lessons').all()) {
    titles.add(title(file))
    titles.add(title(source))
    paths.add(source)
    excluded.add(sha256)
    if (source && existsSync(join(root, source))) excluded.add(hash(readFileSync(join(root, source))))
    for (const key of motifs(
      db
        .prepare('select pitch from notes where song=? order by position')
        .all(rowid)
        .map((x) => x.pitch),
    ))
      seen.add(key)
  }
  db.close()
  if (mode === 'select-engine') {
    for (const {file, sha256} of JSON.parse(readFileSync(join(root, 'Hand-Training/external-v2.json')))) {
      const buf = readFileSync(join(root, file))
      assert.equal(hash(buf), sha256)
      excluded.add(sha256)
      titles.add(title(file))
      for (const key of motifs(load(buf).notes.map(n => n.midi))) seen.add(key)
    }
  }
  const choices = readFileSync(join(root, folder, 'Catalog.tsv'), 'utf8')
    .split(/\r?\n/)
    .slice(1)
    .map((line) => line.split('\t')[0])
    .filter((p) => p.startsWith('MIDI-Organized/') && /\.midi?$/i.test(p) && !/format0/i.test(p))
        .filter((p) => mode !== 'select-engine' || p.startsWith('MIDI-Organized/Classical/'))
    .map((p) => ({ file: 'Sources/' + p, key: hash((mode === 'select-engine' ? 'Praxiano-engine-' : 'Praxiano-v2-external-') + p) }))
    .sort((a, b) => a.key.localeCompare(b.key))
  const selected = [],
    artists = new Map()
  let scanned = 0
  for (const { file } of choices) {
    if (selected.length === 20) break
    const artist = file.split('/').at(-2)
    if (
      (artists.get(artist) || 0) >= 3 ||
      paths.has(file) ||
      titles.has(title(file)) ||
      !existsSync(join(root, file))
    )
      continue
    const buf = readFileSync(join(root, file)),
      sha256 = hash(buf)
    if (excluded.has(sha256)) continue
    let parsed
    try {
      parsed = load(buf)
    } catch {
      continue
    }
    if (!parsed) continue
    scanned++
    const patterns = motifs(parsed.notes.map((n) => n.midi))
    if (patterns.some((x) => seen.has(x))) continue
    selected.push({ file, sha256, tracks: parsed.names, notes: parsed.notes.length })
    artists.set(artist, (artists.get(artist) || 0) + 1)
    excluded.add(sha256)
    titles.add(title(file))
    patterns.forEach((x) => seen.add(x))
  }
  console.log(scanned, selected.length)
  assert(selected.length > 0)
  writeFileSync(manifest, JSON.stringify(selected, null, 2), { flag: 'wx' })
} else if (mode === 'score') {
  const sample = JSON.parse(readFileSync(manifest, 'utf8'))
  const candidate = lessonReader(JSON.parse(readFileSync(join(out, 'model.json'), 'utf8')))
  // Recheck separation against this run too, in case lessons have been added.
  const db = new DatabaseSync(join(out, 'training.sqlite'), { readOnly: true })
  const forbidden = new Set(),
    paths = new Set(),
    titles = new Set(),
    patterns = new Set()
  for (const { file, source, sha256, rowid } of db.prepare('select rowid,* from lessons').all()) {
    forbidden.add(sha256)
    paths.add(source)
    titles.add(title(file))
    titles.add(title(source))
    if (source && existsSync(join(root, source))) forbidden.add(hash(readFileSync(join(root, source))))
    for (const m of motifs(
      db
        .prepare('select pitch from notes where song=? order by position')
        .all(rowid)
        .map((r) => r.pitch),
    ))
      patterns.add(m)
  }
  db.close()
  const totals = {},
    table = []
  for (const { file, sha256 } of sample) {
    const buf = readFileSync(join(root, file))
    assert.equal(hash(buf), sha256)
    assert(
      file.startsWith(folder) && !paths.has(file) && !titles.has(title(file)) && !forbidden.has(sha256),
      file,
    )
    const { notes } = load(buf)
    const keys = motifs(notes.map((n) => n.midi))
    assert(!keys.some((k) => patterns.has(k)), file)
    keys.forEach((k) => patterns.add(k))
    forbidden.add(sha256)
    const input = notes.map(({ midi, time, duration }) => ({ midi, time, duration }))
    const deployed = blindHands(input, { lhMaxFingers: 5, rhMaxFingers: 5 })
    const choices = {
      Combined: deployed.map((p) => p.hand),
      V4: deployed.map((p) => p.model),
      Candidate: Array.from(candidate(input), (p) => (p >= 0.5 ? 'R' : 'L')),
      Source: notes.map((n) => n.hand),
    }
    for (const [model, hands] of Object.entries(choices)) {
      const stats = {
        notes: notes.length,
        matches: 0,
        left: 0,
        leftMatch: 0,
        right: 0,
        rightMatch: 0,
        chords: 0,
        exact: 0,
        severe: 0,
      }
      const groups = new Map()
      notes.forEach((n, i) => {
        const side = n.hand === 'L' ? 'left' : 'right'
        stats[side]++
        if (n.hand === hands[i]) {
          stats.matches++
          stats[side + 'Match']++
        }
        if (!groups.has(n.tick)) groups.set(n.tick, [])
        groups.get(n.tick).push(i)
      })
      for (const g of groups.values()) {
        if (g.length < 2) continue
        stats.chords++
        stats.exact += Number(g.every((i) => hands[i] === notes[i].hand))
        stats.severe += Number(
          ['L', 'R'].some((h) => {
            const keys = g.filter((i) => hands[i] === h).map((i) => notes[i].midi)
            return new Set(keys).size > 5 || Math.max(...keys) - Math.min(...keys) > 15
          }),
        )
      }
      totals[model] ??= {}
      for (const [k, v] of Object.entries(stats)) totals[model][k] = (totals[model][k] || 0) + v
      table.push({ file, model, ...stats })
    }
  }
  for (const s of Object.values(totals)) s.percent = (100 * s.matches) / s.notes
  writeFileSync(
    join(out, 'external.tsv'),
    [Object.keys(table[0]), ...table.map((r) => Object.values(r))].map((r) => r.join('\t')).join('\n'),
  )
  writeFileSync(join(out, 'external.json'), JSON.stringify({ sample, totals }, null, 2))
  const held = JSON.parse(readFileSync(join(out, 'summary.json'), 'utf8')).test
  const report = [
    '# Comparing the hand readers',
    '',
    'The external sample contains ' +
      sample.length +
      ' two-track piano files from MIDI-Organized. The sample was fixed before scoring. Both hands are explicitly named. Names and channel information are withheld during prediction.',
    '',
    '|External sample|Note agreement|Left|Right|Exact chords|Severe positions|',
    '|---|---:|---:|---:|---:|---:|',
  ]
  const pct = (x, n) => (n ? ((100 * x) / n).toFixed(2) + '%' : '—')
  for (const [name, s] of Object.entries(totals)) {
    if (name === 'Source') continue
    report.push(
      [
        '',
        name,
        pct(s.matches, s.notes),
        pct(s.leftMatch, s.left),
        pct(s.rightMatch, s.right),
        pct(s.exact, s.chords),
        s.severe,
        '',
      ].join('|'),
    )
  }
  report.push(
    '',
    totals.Source.notes +
      ' source notes across ' +
      totals.Source.chords +
      ' chords. The source tracks themselves contain ' +
      totals.Source.severe +
      ' severe positions. A severe position assigns more than five simultaneous keys or a span greater than 15 semitones to a hand.',
    '',
    '|Held-out lessons|All candidate notes|Severe positions|',
    '|---|---:|---:|',
  )
  for (const [name, key] of [
    ['Installed engine', 'installed'],
    ['Candidate engine', 'new'],
  ]) {
    if (key + ' all' in held) report.push('|' + name + '|' + pct(held[key + ' all'], held.all) + '|' + held[key + ' severe'] + '|')
  }
  report.push(
    '',
    'The lesson test split was reused for regression testing. Both earlier networks influenced label selection. The external sample excludes indexed sources, matching titles, file hashes and shared sequences of 13 consecutive pitches including transpositions. Unidentified alternate arrangements may remain. Combined uses the installed hand engine. Candidate measures only the newly trained weights.',
    '',
    'These figures measure agreement with file labels. Neither collection has independent pianist verification. V4 and Candidate show raw predictions. Combined includes the physical checks.',
  )
  writeFileSync(join(out, 'comparison.md'), report.join('\n'))
  console.table(totals)
} else throw Error('Expected select or score')

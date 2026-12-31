import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
import { blindHands, defaults } from '../src/practice/blindHands'
import { engineVersion } from '../src/practice/handAnalysis'

const limits = { lhMaxFingers: 5, rhMaxFingers: 5 }
const rates = ['notes', 'L', 'R', 'chords', 'crossings', 'agreement', 'mixed', 'override']
const methods = ['rule', 'model', 'hand']
const tally = () => Object.fromEntries(rates.map((k) => [k, [0, 0]]))
function add(t, k, ok) {
  t[k][0] += Number(ok)
  t[k][1]++
}
function report(t) {
  return Object.fromEntries(
    Object.entries(t).map(([key, [correct, total]]) => [
      key,
      { correct, total, rate: total ? correct / total : null },
    ]),
  )
}
function validate(n) {
  assert(Number.isInteger(n.midi) && n.midi >= 0 && n.midi <= 127)
  assert(Number.isFinite(n.time) && n.time >= 0 && Number.isFinite(n.duration) && n.duration > 0)
  assert(['L', 'R'].includes(n.hand))
  assert(n.finger === undefined || (Number.isInteger(n.finger) && n.finger >= 1 && n.finger <= 5))
  return n
}
// PIG v1 text. Signed strike finger identifies hand. Reject incomplete labels.
export function pig(text) {
  return text
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter((s) => s && !s.startsWith('//') && !s.startsWith('#'))
    .map((line) => {
      const fields = line.split(/\s+/)
      assert.equal(fields.length, 8)
      const [, on, off, pitch, , , , finger] = fields
      const m = /^([A-G])([#b]*)(-?\d+)$/.exec(pitch)
      assert(m && /^-?[1-5](_-?[1-5])?$/.test(finger), 'Unsupported pitch or finger')
      const midi =
        12 * (Number(m[3]) + 1) +
        [9, 11, 0, 2, 4, 5, 7]['ABCDEFG'.indexOf(m[1])] +
        (m[2].startsWith('b') ? -1 : 1) * m[2].length
      const f = Number(finger.split('_')[0])
      return validate({
        time: Number(on),
        duration: Number(off) - Number(on),
        midi,
        hand: f < 0 ? 'L' : 'R',
        finger: Math.abs(f),
      })
    })
}
function frames(notes) {
  const result = []
  for (const n of notes) {
    if (!result.length || n.time - result.at(-1)[0].time > 0.001) result.push([])
    result.at(-1).push(n)
  }
  return result
}
export function references(manifest, base) {
  const ids = new Set(),
    splits = new Map(),
    seen = new Map()
  return manifest.map((r) => {
    for (const field of ['composition', 'pianist', 'source', 'permission', 'style', 'split'])
      assert(typeof r[field] === 'string' && r[field].trim(), field)
    assert(['development', 'validation', 'test'].includes(r.split))
    const id = JSON.stringify([r.composition, r.pianist])
    assert(!ids.has(id), 'Duplicate pianist and composition')
    ids.add(id)
    const notes = (r.pig ? pig(readFileSync(resolve(base, r.pig), 'utf8')) : r.notes.map(validate)).sort(
      (a, b) => a.time - b.time || a.midi - b.midi || a.duration - b.duration,
    )
    assert(notes.length)
    const pattern = JSON.stringify(frames(notes).map((g) => g.map((n) => n.midi)))
    for (const [map, key] of [
      [splits, r.composition],
      [seen, pattern],
    ]) {
      assert(
        !map.has(key) || map.get(key) === r.split,
        'Composition or duplicate note sequence leaked across splits',
      )
      map.set(key, r.split)
    }
    return { ...r, notes }
  })
}
function profile(pieces) {
  const spans = [],
    jumps = [],
    intervals = [],
    sizes = [],
    holds = [],
    density = [],
    fingers = {},
    registers = {}
  let crossed = 0,
    simultaneous = 0,
    substitutions = 0,
    repeats = 0,
    stable = 0
  for (const { notes } of pieces) {
    const last = {},
      owner = new Map(),
      patterns = new Map()
    let active = []
    for (const g of frames(notes)) {
      const time = g[0].time
      active = active.filter((n) => n.time + n.duration > time + 0.09)
      density.push(g.length)
      const code = g.map((n) => n.midi).join(',')
      const split = g.map((n) => n.hand).join('')
      if (patterns.has(code)) {
        repeats++
        stable += Number(patterns.get(code) === split)
      }
      patterns.set(code, split)
      for (const n of g) {
        if (n.finger) {
          const f = n.hand + n.finger
          fingers[f] = (fingers[f] ?? 0) + 1
        }
        const reg = n.hand + Math.floor(n.midi / 12)
        registers[reg] = (registers[reg] ?? 0) + 1
        const prior = owner.get(n.midi)
        if (prior && prior.hand !== n.hand && time - prior.time < 1) substitutions++
        owner.set(n.midi, n)
      }
      const left = g.filter((n) => n.hand === 'L'),
        right = g.filter((n) => n.hand === 'R')
      if (left.length && right.length) {
        simultaneous++
        if (left.at(-1).midi > right[0].midi) crossed++
      }
      for (const part of [left, right]) {
        if (!part.length) continue
        const h = part[0].hand,
          centre = (part.at(-1).midi + part[0].midi) / 2
        if (part.length > 1) spans.push(part.at(-1).midi - part[0].midi)
        sizes.push(part.length)
        holds.push(active.filter((n) => n.hand === h).length)
        if (last[h]) {
          const dt = time - last[h].time
          if (dt < 1) {
            jumps.push(Math.abs(centre - last[h].centre))
            intervals.push(dt)
          }
        }
        last[h] = { time, centre }
      }
      active.push(...g)
    }
  }
  const stats = (a) => {
    a.sort((x, y) => x - y)
    return {
      count: a.length,
      median: a[Math.floor(a.length * 0.5)] ?? null,
      p95: a[Math.floor(a.length * 0.95)] ?? null,
    }
  }
  return {
    spans: stats(spans),
    jumps: stats(jumps),
    intervals: stats(intervals),
    sizes: stats(sizes),
    holds: stats(holds),
    density: stats(density),
    crossed,
    simultaneous,
    repeats,
    stable,
    substitutions,
    fingers,
    registers,
  }
}
function evaluate(pieces, weights, width) {
  const scores = Object.fromEntries(methods.map((k) => [k, tally()]))
  const styles = new Map(),
    byComposition = new Map(),
    interpretations = new Map()
  let severe = 0
  for (const { composition, pianist, style, notes } of pieces) {
    const predictions = blindHands(notes, limits, width, weights)
    if (!styles.has(style)) styles.set(style, tally())
    if (!byComposition.has(composition)) byComposition.set(composition, [])
    const row = tally()
    byComposition.get(composition).push({ pianist, row })
    const signature = JSON.stringify([composition, notes.map((n) => [n.time, n.midi, n.duration])])
    if (!interpretations.has(signature)) interpretations.set(signature, [])
    interpretations.get(signature).push({ notes, predictions })
    let i = 0
    for (const g of frames(notes)) {
      const left = g.filter((n) => n.hand === 'L'),
        right = g.filter((n) => n.hand === 'R')
      const crossed = left.length && right.length && left.at(-1).midi > right[0].midi
      const pred = predictions.slice(i, i + g.length)
      i += g.length
      if (
        ['L', 'R'].some((h) => {
          const keys = g.filter((_, j) => pred[j].hand === h).map((n) => n.midi)
          return new Set(keys).size > 5 || Math.max(...keys) - Math.min(...keys) > 15
        })
      )
        severe++
      for (const method of methods) {
        const targets = method === 'hand' ? [scores.hand, styles.get(style), row] : [scores[method]]
        for (const t of targets) {
          let exact = true
          g.forEach((n, j) => {
            const p = pred[j],
              ok = p[method] === n.hand
            exact &&= ok
            add(t, 'notes', ok)
            add(t, n.hand, ok)
            if (method === 'hand')
              add(
                t,
                p.hand !== p.model
                  ? 'override'
                  : p.model === p.rule && p.confidence >= 0.9
                    ? 'agreement'
                    : 'mixed',
                ok,
              )
          })
          if (g.length > 1) add(t, 'chords', exact)
          if (crossed) add(t, 'crossings', exact)
        }
      }
    }
  }
  const consensus = { unanimous: [0, 0], anyPianist: [0, 0], pianistsAgree: [0, 0] }
  for (const group of interpretations.values())
    if (group.length > 1)
      group[0].predictions.forEach((p, i) => {
        const choices = new Set(group.map((r) => r.notes[i].hand))
        add(consensus, 'pianistsAgree', choices.size === 1)
        if (choices.size === 1) add(consensus, 'unanimous', choices.has(p.hand))
        add(consensus, 'anyPianist', choices.has(p.hand))
      })
  const compositions = [...byComposition].map(([composition, rows]) => ({
    composition,
    readings: rows.map(({ pianist, row }) => ({ pianist, ...report(row) })),
    mean: rows.reduce((sum, r) => sum + r.row.notes[0] / r.row.notes[1], 0) / rows.length,
  }))
  return {
    weights,
    width,
    severe,
    compositionMean: compositions.reduce((s, c) => s + c.mean, 0) / compositions.length,
    compositions,
    consensus: report(consensus),
    styles: Object.fromEntries([...styles].map(([s, t]) => [s, report(t)])),
    ...Object.fromEntries(methods.map((k) => [k, report(scores[k])])),
  }
}
// Fixed production settings only. No profiling, parameter search or note export.
export function validateOnly(rows) {
  assert(rows.length && rows.every(r => r.split === 'test'), 'Expected test annotations only')
  function scores(width) {
    const { severe, compositionMean, consensus, rule, model, hand } = evaluate(rows, defaults, width)
    return { width, severe, compositionMean, consensus, rule, model, hand }
  }
  return {
    engineVersion,
    pieces: new Set(rows.map(r => r.composition)).size,
    annotations: rows.length,
    runtime: scores(4),
    offline: scores(12),
  }
}

export function benchmark(rows) {
  const split = (s) => rows.filter((r) => r.split === s)
  const dev = split('development'),
    validation = split('validation'),
    test = split('test')
  assert(dev.length && validation.length && test.length, 'Need all three splits')
  const development = profile(dev)
  const movement = Math.min(2, Math.max(0.5, 10 / Math.max(1, development.jumps.p95 ?? 10)))
  const physical = Math.min(2, Math.max(0.5, 12 / Math.max(1, development.spans.p95 ?? 12)))
  const continuity = development.repeats ? 0.5 + development.stable / development.repeats : 1
  const trials = [defaults, ...[0.75, 1, 1.25].map((model) => ({ model, movement, physical, continuity }))]
  const evaluated = trials.map((weights) => evaluate(validation, weights, 4))
  const chosen = evaluated
    .slice()
    .sort((a, b) => a.severe - b.severe || b.compositionMean - a.compositionMean)[0]
  const selected = evaluate(test, chosen.weights, 4)
  const baseline = chosen === evaluated[0] ? selected : evaluate(test, defaults, 4)
  return {
    engineVersion,
    development,
    validation: evaluated,
    selected,
    baseline,
    offline: evaluate(test, chosen.weights, 12),
    targets: Object.fromEntries(
      Object.entries({ notes: 0.98, L: 0.97, R: 0.97, chords: 0.95, crossings: 0.9 }).map(([k, target]) => [
        k,
        { target, passed: selected.hand[k].rate === null ? null : selected.hand[k].rate >= target },
      ]),
    ),
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [manifest, dest] = process.argv.slice(2)
  assert(manifest && dest, 'Expected local reference manifest and new output JSON file')
  const rows = references(JSON.parse(readFileSync(manifest, 'utf8')), dirname(manifest))
  const result = benchmark(rows)
  writeFileSync(dest, JSON.stringify(result, null, 2), { flag: 'wx' })
  console.log(result.selected.hand, result.targets)
}

import { scoreDocument, scoreRoot } from '../../server/musicXml.mjs'
export { scoreDocument }
import type { MusicalDocument } from '../practice/musicalDocument'

function children(node: Element, name?: string) {
  const result: Element[] = []
  for (let child = node.firstChild; child; child = child.nextSibling)
    if (child.nodeType === 1 && (!name || (child as Element).localName === name)) result.push(child as Element)
  return result
}
function value(node: Element, name: string) {
  return children(node, name)[0]?.textContent?.trim() || null
}
function detail(node: Element): unknown {
  const attrs = Object.fromEntries(Array.from(node.attributes, a => [a.name, a.value]))
  const nested = children(node)
  return [node.localName, attrs, nested.length ? nested.map(detail) : node.textContent]
}
function pitchOf(note: Element) {
  const pitch = children(note, 'pitch')[0]
  if (!pitch) return null
  const step = 'CDEFGAB'.indexOf(value(pitch, 'step') ?? '?')
  const octave = value(pitch, 'octave')
  if (step < 0 || octave === null) return null
  const number = (Number(octave) + 1) * 12 + [0,2,4,5,7,9,11][step] + Number(value(pitch, 'alter'))
  return Number.isFinite(number) ? number : null
}

// Written order, before repeat expansion, transposition or staff splitting.
// Times are quarter notes relative to the measure. Staff is not an inferred hand.
export function indexScore(bytes: Uint8Array): MusicalDocument {
  const root = scoreRoot(bytes)
  const creators = Array.from(root.getElementsByTagNameNS('*', 'creator'))
  const out: MusicalDocument = {
    format: 'musicxml',
    title: root.getElementsByTagNameNS('*', 'work-title')[0]?.textContent?.trim() || value(root, 'movement-title') || '',
    composer: creators.filter(e => e.getAttribute('type') === 'composer').map(e => e.textContent?.trim()).join(', '),
    credits: JSON.stringify(children(root, 'identification').map(detail)),
    parts: Array.from(root.getElementsByTagNameNS('*', 'score-part'), p =>
      ({ id: p.getAttribute('id') || '', name: value(p, 'part-name') || '' })),
    measures: [], events: [],
  }
  const divisions = new Map<string, number>()
  function measure(part: string, index: number, label: string, body: Element) {
    let scale = divisions.get(part) || 1, cursor = 0, last = 0, length = 0
    for (const [order, e] of children(body).entries()) {
      const kind = e.localName
      if (kind === 'attributes' && value(e, 'divisions')) {
        scale = Number(value(e, 'divisions'))
        if (!(scale > 0 && Number.isFinite(scale))) throw Error('Invalid MusicXML divisions')
        divisions.set(part, scale)
      }
      const duration = Number(value(e, 'duration')) / scale
      if (!Number.isFinite(duration) || duration < 0) throw Error('Invalid MusicXML duration')
      if (kind === 'backup') { cursor -= duration; continue }
      if (kind === 'forward') { cursor += duration; length = Math.max(length, cursor); continue }
      const note = kind === 'note'
      const chord = note && children(e, 'chord').length > 0
      const onset = chord ? last : cursor + Number(value(e, 'offset')) / scale
      if (!Number.isFinite(onset)) throw Error('Invalid MusicXML offset')
      if (note && !chord) { last = cursor; cursor += duration }
      if (note) length = Math.max(length, onset + duration)
      const fingers = Array.from(e.getElementsByTagNameNS('*', 'fingering'), f => f.textContent?.trim()).join(',')
      const lyrics = children(e, 'lyric').map(l => children(l, 'text').map(t => t.textContent).join('')).join('\n')
      const marks = note ? children(e).filter(c => ['notations','tie','beam','grace','time-modification','articulations'].includes(c.localName)) : [e]
      const harmony = kind === 'harmony' ? children(e, 'root').map(r =>
        (value(r, 'root-step') || '') + ({'-1':'b','1':'#'}[value(r, 'root-alter') || ''] || '') + ' ' + (value(e, 'kind') || '')).join('/') : ''
      out.events.push({ part, measure: index, order, kind: note && children(e,'rest').length ? 'rest' : kind,
        onset, duration, voice: value(e,'voice'), staff: value(e,'staff'), pitch: note ? pitchOf(e) : null,
        fingers: fingers || null, lyrics: lyrics || null, harmony: harmony || null,
        markings: marks.length ? JSON.stringify(marks.map(detail)) : null })
    }
    out.measures.push({ part, index, label, length })
  }
  if (root.localName === 'score-partwise') {
    for (const p of children(root, 'part'))
      children(p, 'measure').forEach((m,i) => measure(p.getAttribute('id') || '', i, m.getAttribute('number') || '', m))
  } else {
    children(root, 'measure').forEach((m,i) => {
      for (const p of children(m, 'part')) measure(p.getAttribute('id') || '', i, m.getAttribute('number') || '', p)
    })
  }
  if (!out.measures.length) throw Error('MusicXML score contains no measures')
  return out
}

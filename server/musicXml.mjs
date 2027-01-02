import { DOMParser } from '@xmldom/xmldom'
import { unzipSync } from 'fflate'

function parse(bytes) {
  const encoding = bytes[0] === 255 ? 'utf-16le' : bytes[0] === 254 ? 'utf-16be' : 'utf-8'
  const xml = new TextDecoder(encoding).decode(bytes)
  const fail = () => { throw Error('Invalid MusicXML document') }
  if (/<!ENTITY\s/i.test(xml)) fail()
  const root = new DOMParser({ errorHandler: { error: fail, fatalError: fail, warning: () => {} } })
    .parseFromString(xml, 'application/xml').documentElement
  if (!root) throw Error('Missing MusicXML document')
  return root
}

// Read the declared root score only. Do not extract attachments to the filesystem.
export function scoreDocument(bytes) {
  const max = 32 * 1024 * 1024
  if (bytes.length > max) throw Error('MusicXML file exceeds 32 MB')
  if (bytes[0] !== 80 || bytes[1] !== 75) return bytes
  function member(path) {
    let found = false
    const result = unzipSync(bytes, { filter: entry => {
      if (entry.name !== path) return false
      if (found) throw Error('Ambiguous MusicXML archive member')
      found = true
      if (entry.originalSize > max) throw Error('Uncompressed MusicXML exceeds 32 MB')
      return true
    } })[path]
    if (!result) throw Error('Missing MusicXML archive member')
    return result
  }
  const container = parse(member('META-INF/container.xml'))
  const path = container.getElementsByTagNameNS('*', 'rootfile')[0]?.getAttribute('full-path')
  if (!path) throw Error('Missing MusicXML root file')
  return member(path)
}

export function scoreRoot(bytes) {
  const root = parse(bytes)
  if (!['score-partwise', 'score-timewise'].includes(root.localName) ||
      !root.getElementsByTagNameNS('*', 'measure').length)
    throw Error('Expected a MusicXML score with measures')
  return root
}

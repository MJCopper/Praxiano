import assert from 'node:assert/strict'
import { changeLayout, currentLayout, usePianoLayout } from './pianoLayout'
import { DEFAULT_HAND_LH, DEFAULT_HAND_RH, handColorWarnings } from '../../utils/handPalette'

export function runPianoLayoutTest() {
  const before = usePianoLayout.getState()
  try {
    assert.equal(DEFAULT_HAND_LH, '#F17A35')
    assert.equal(DEFAULT_HAND_RH, '#579FE4')
    assert.deepEqual(handColorWarnings(DEFAULT_HAND_LH, DEFAULT_HAND_RH), [])
    usePianoLayout.setState({ size: 'desktop' })
    changeLayout({ staff: true, labels: 'notes' })
    usePianoLayout.setState({ size: 'short' })
    assert.equal(currentLayout().staff, false)
    changeLayout({ info: 'pedals' })
    usePianoLayout.setState({ size: 'desktop', focus: true })
    assert.equal(currentLayout().staff, true)
    assert.equal(currentLayout().labels, 'notes')
    changeLayout({}, true)
    assert.equal(usePianoLayout.getState().focus, false)
    assert.equal(currentLayout().staff, false)
    usePianoLayout.setState({ size: 'short' })
    assert.equal(currentLayout().info, 'pedals')
    return 0
  } finally {
    usePianoLayout.setState(before)
  }
}

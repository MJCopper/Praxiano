import assert from 'node:assert/strict'
import { changeLayout, currentLayout, phoneViewport, usePianoLayout } from './pianoLayout'
import { DEFAULT_HAND_LH, DEFAULT_HAND_RH, colorDistance } from '../../utils/handPalette'

export function runPianoLayoutTest() {
  const before = usePianoLayout.getState()
  try {
    assert.equal(DEFAULT_HAND_LH, '#F17A35')
    assert.equal(DEFAULT_HAND_RH, '#579FE4')
    assert.ok(colorDistance(DEFAULT_HAND_LH, DEFAULT_HAND_RH) > 0.1)
    assert.equal(phoneViewport(true, 390, 844), true)
    assert.equal(phoneViewport(true, 844, 390), true)
    assert.equal(phoneViewport(true, 600, 960), false)
    assert.equal(phoneViewport(false, 550, 400), false)
    usePianoLayout.setState({ size: 'desktop', phone: false })
    changeLayout({ staff: true, labels: 'notes' })
    usePianoLayout.setState({ size: 'short' })
    assert.equal(currentLayout().staff, false)
    changeLayout({ info: 'pedals' })
    usePianoLayout.setState({ size: 'desktop' })
    assert.equal(currentLayout().staff, true)
    assert.equal(currentLayout().labels, 'notes')
    changeLayout({}, true)
    assert.equal(currentLayout().staff, false)
    usePianoLayout.setState({ size: 'short' })
    assert.equal(currentLayout().info, 'pedals')
    changeLayout({ staff: true, idleSeconds: 10, guides: true, labels: 'fingers' })
    usePianoLayout.setState({ phone: true })
    assert.deepEqual(currentLayout(), { info: 'none', labels: 'fingers', staff: false, guides: false, idleSeconds: 0 })
    changeLayout({ labels: 'computer' })
    assert.equal(currentLayout().labels, 'computer')
    usePianoLayout.setState({ phone: false })
    assert.equal(currentLayout().info, 'pedals')
    assert.equal(currentLayout().staff, true)
    return 0
  } finally {
    usePianoLayout.setState(before)
  }
}

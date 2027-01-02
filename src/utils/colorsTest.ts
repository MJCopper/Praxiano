import assert from 'node:assert/strict'
import { createTrackColorPicker, distinctTrackColor, pianoFamilyColor } from './colors'

export function runTrackColorsTest(): number {
  const mixed = () => {
    const picker = createTrackColorPicker()
    return Array.from({ length: 16 }, (_, i) => {
      const color = i % 4 === 0 ? pianoFamilyColor(i / 4) : picker.next()
      picker.add(color)
      return color
    })
  }
  const colours = mixed()
  assert.equal(colours[0], '#F17A35')
  assert.equal(colours[4], '#579FE4')
  assert.deepEqual(mixed(), colours)
  assert.equal(distinctTrackColor(['#E8D77A']), distinctTrackColor(['#e8d77a']))
  return 0
}

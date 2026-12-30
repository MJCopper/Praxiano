import assert from 'node:assert/strict'
import { createTrackColorPicker, distinctTrackColor, pianoFamilyColor } from './colors'
import { applyHandColors, handHex } from './handPalette'

export function runTrackColorsTest(): number {
  const before = handHex()
  const mixed = () => {
    const picker = createTrackColorPicker()
    return Array.from({ length: 16 }, (_, i) => {
      const color = i % 4 === 0 ? pianoFamilyColor(i / 4) : picker.next()
      picker.add(color)
      return color
    })
  }
  try {
    applyHandColors('#6270A5', '#CB636C')
    assert.equal(mixed().join(), '#6270A5,#e8d77a,#d6b8e8,#7fae6f,#CB636C,#a78bfa,#2dd4bf,#5b9bd5,#e8a027,#c47bb8,#b5c45a,#8f8f6a,#2dd4bf,#c47bb8,#e8d77a,#a78bfa')
    assert.equal(distinctTrackColor(['#E8D77A']), distinctTrackColor(['#e8d77a']))
    applyHandColors('#2dd4bf', '#5b9bd5')
    assert.equal(mixed().join(), '#2dd4bf,#e8d77a,#d6b8e8,#8f8f6a,#5b9bd5,#c47bb8,#a78bfa,#b5c45a,#e8a027,#7fae6f,#a78bfa,#e8d77a,#7fae6f,#c47bb8,#b5c45a,#d6b8e8')
  } finally {
    applyHandColors(before.lh, before.rh)
  }
  return 0
}

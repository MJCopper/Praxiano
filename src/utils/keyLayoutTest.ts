import { isBlackKey } from './midiParser'
import {
  KEYBOARD_SIZES, PORTABLE_SIZES, PIANO_RANGES, keyLightBounds, keyLightSpan, buildKeyLayoutRatios, buildKeyLayoutView, buildKeyLayoutViewPx, viewOfRange, whitesBelow,
  rangeOf, octaveLimits, clampOctave, foldIntoRange, isPortableSize,
  portableFloatWidth, rollView, FLOAT_MAX_W,
} from './keyLayout'
import { fitKeyboard } from './keyboardRange'
import { keyHeightFor, labelScaleFor } from './keyView'

// The layout before portable keyboards (flex row of whites + 0.70 offset black
// keys), kept here to prove the shared formula still draws 61/73/88 identically.
function oldLayout(min: number, max: number) {
  const whites: number[] = []
  for (let m = min; m <= max; m++) if (!isBlackKey(m)) whites.push(m)
  const n = whites.length
  const out: { x: number; width: number }[] = []
  let wi = 0
  for (let m = min; m <= max; m++) {
    if (!isBlackKey(m)) { out.push({ x: wi / n, width: 1 / n }); wi++ }
    else out.push({ x: (wi - 0.30) / n, width: 0.60 / n })
  }
  return out
}

export function runKeyLayoutTest(): number {
  console.group('[keyLayout] self-check')
  let pass = 0, fail = 0
  const check = (c: boolean, m: string) => { c ? pass++ : (fail++, console.error('FAIL:', m)) }
  const near = (a: number, b: number) => Math.abs(a - b) < 1e-9

  // every size draws exactly as before
  for (const size of KEYBOARD_SIZES) {
    const { min, max } = PIANO_RANGES[size]
    check(max - min + 1 === size, `${size} keys match the label`)
    check(fitKeyboard({ low: min, high: max }).size === size, `${size} keys auto-detected`)
    const a = buildKeyLayoutRatios(min, max), b = oldLayout(min, max)
    const bounds = keyLightBounds(a, min)
    for (let i = 0; i < a.length; i++) {
      const { left, right } = bounds[i]
      if (isBlackKey(i + min)) {
        check(left === -1 && right === 1, 'black keys retain their own glow')
        continue
      }
      const center = a[i].x + a[i].width / 2
      const half = a[i].width * keyLightSpan / 2
      check(left < 0 && right > 0 && a.every((key, j) => !isBlackKey(j + min) ||
        key.x + key.width <= center + left * half + 1e-9 || key.x >= center + right * half - 1e-9),
        `${size} keys: white glow at ${i + min} clears raised keys`)
    }
    check(a.length === b.length && a.every((k, i) => near(k.x, b[i].x) && near(k.width, b[i].width)), `${size} keys: same layout as before`)
  }

  // The 32-key KeyStep starts on F, unlike the C-to-C controllers.
  for (const size of [25, 37, 49]) {
    const { min, max } = PIANO_RANGES[size]
    check(max - min + 1 === size && min % 12 === 0 && max % 12 === 0, `${size} keys run C to C`)
  }
  const nested = KEYBOARD_SIZES.filter(n => n !== 32).every((n, i, all) => i === 0 || (PIANO_RANGES[all[i - 1]].min >= PIANO_RANGES[n].min && PIANO_RANGES[all[i - 1]].max <= PIANO_RANGES[n].max))
  check(nested, 'standard C-to-C and larger ranges nest')
  check(rangeOf(32).min === 41 && rangeOf(32).max === 72, 'KeyStep mk2 F2 to C5')
  for (let octave = -3; octave <= 3; octave++) {
    const { min, max } = rangeOf(32, octave)
    const fit = fitKeyboard({ low: min, high: max })
    check(fit.size === 32 && fit.octave === octave, 'KeyStep mk2 octave ' + octave)
  }
  check(clampOctave(32, -4) === -3 && clampOctave(32, 4) === 3, 'KeyStep mk2 octave limits')
  check(PORTABLE_SIZES.every(isPortableSize) && !isPortableSize(61), 'portable sizes are 25, 32, 37, 49')

  // white keys counted from note 0
  check(whitesBelow(0) === 0 && whitesBelow(12) === 7 && whitesBelow(60) === 35 && whitesBelow(61) === 36 && whitesBelow(62) === 36, 'white keys below C0, C1, C4, C#4, D4')
  check(viewOfRange(21, 108).vw === 52 && viewOfRange(36, 96).vw === 36 && viewOfRange(48, 72).vw === 15, '88 = 52 white keys, 61 = 36, 25 = 15')

  // a view half-way between two sizes: keys keep their order and widths stay equal
  const mid = { v0: (whitesBelow(36) + whitesBelow(48)) / 2, vw: (36 + 15) / 2 }
  const lay = buildKeyLayoutView(mid, 36, 96)
  check(lay.every((k, i) => i === 0 || k.x > lay[i - 1].x), 'mid-glide: keys stay in order')
  check(near(lay[60 - 36].width, 1 / mid.vw), 'mid-glide: a white key is 1/vw wide')

  // octave buttons
  check(JSON.stringify(octaveLimits(25)) === '{"down":-4,"up":4}', `25 keys: 4 octaves down, 4 up (${JSON.stringify(octaveLimits(25))})`)
  check(JSON.stringify(octaveLimits(49)) === '{"down":-1,"up":2}', '49 keys: 1 down, 2 up')
  check(JSON.stringify(octaveLimits(61)) === '{"down":0,"up":0}', '61 keys: no octave buttons')
  check(clampOctave(25, 9) === 4 && clampOctave(25, -9) === -4 && clampOctave(37, 9) === 3 && clampOctave(37, -9) === -3, 'controller octave limits')
  const up1 = rangeOf(25, 1)
  check(up1.min === 60 && up1.max === 84, '25 keys up an octave: C4–C6')
  check(rangeOf(61, 2).min === 36, 'a standard size ignores the octave')

  // notes beyond the edges
  check(foldIntoRange(30, 48, 72) === 54, 'F#1 shows on F#3')
  check(foldIntoRange(90, 48, 72) === 66, 'F#6 shows on F#4')
  check(foldIntoRange(60, 48, 72) === 60, 'a note inside stays')

  // a USB keyboard picks its own size
  check(fitKeyboard({ low: 48, high: 72 }).size === 25, '25-key keyboard → 25')
  check(fitKeyboard({ low: 29, high: 60 }).size === 32, '32 keys shifted down one octave')
  const shifted = fitKeyboard({ low: 60, high: 84 })
  check(shifted.size === 25 && shifted.octave === 1, '25-key keyboard an octave up → 25 at +1')
  check(fitKeyboard({ low: 36, high: 84 }).size === 49, '49-key keyboard → 49')
  check(fitKeyboard({ low: 21, high: 108 }).size === 88, '88-key keyboard → 88')

  // key height: 61/73/88 exactly as before (80–140 px, 4 × key width)
  const before = (w: number, whites: number) => Math.round(Math.max(80, Math.min(140, (w / whites) * 4.0)))
  for (const [size, whites] of [[61, 36], [73, 43], [76, 45], [88, 52], [97, 57]] as const) {
    const { min, max } = PIANO_RANGES[size]
    for (const w of [700, 1200, 1600, 2560]) {
      check(keyHeightFor(w, viewOfRange(min, max), 1000) === before(w, whites), `${size} keys at ${w} px: same height as before`)
    }
  }
  const h25 = keyHeightFor(1600, viewOfRange(48, 72), 1000), h37 = keyHeightFor(1600, viewOfRange(48, 84), 1000)
  check(h25 === 140 && h37 === 140, `portable keys are no taller than the others (${h25}, ${h37})`)
  check(labelScaleFor(viewOfRange(48, 72)) <= 1.2, 'labels grow only a little')
  check(labelScaleFor(viewOfRange(36, 96)) === 1 && labelScaleFor(viewOfRange(48, 72)) > 1, 'labels grow only on portable sizes')

  // Floating keyboards keep their existing compact panel geometry.
  const whiteW = (FLOAT_MAX_W - 2) / 36
  for (const n of PORTABLE_SIZES) {
    const v = viewOfRange(PIANO_RANGES[n].min, PIANO_RANGES[n].max)
    check(Math.abs((portableFloatWidth(n) - 2) / v.vw - whiteW) < 0.05, `${n} keys float with a widest-61's key width (${portableFloatWidth(n)} px)`)
  }
  for (const size of KEYBOARD_SIZES) {
    const { min, max } = rangeOf(size, 1)
    const view = viewOfRange(min, max)
    for (const [width, left] of [[375, 0], [812, 0], [613.5, 87.25]]) {
      const keys = buildKeyLayoutView(view, min, max)
      const lanes = buildKeyLayoutViewPx(width, view, min, max, left)
      check(lanes.every((lane, i) => Math.abs(lane.x + lane.width / 2 -
        (left + (keys[i].x + keys[i].width / 2) * width)) < 1e-9),
        `${size}-key lanes align with white and black key centres at width ${width} and offset ${left}`)
    }
    const roll = rollView(view, min, max)
    check(roll.view === view && roll.lo === min && roll.hi === max, `docked ${size}-key waterfall follows the exact keyboard view and octave`)
  }
  const auto37 = fitKeyboard({ low: 48, high: 84 })
  check(auto37.size === 37 && auto37.octave === 0, 'measured 37-key controller selects the 37-key view')
  const v61 = viewOfRange(36, 96)
  check(rollView(v61, 36, 96).view === v61, 'the roll of 61/73/88 is unchanged')
  const r25 = rollView(viewOfRange(48, 72), 48, 72, true)
  check(r25.view.vw === 36 && r25.lo <= 48 && r25.hi >= 72, 'a 25-key roll has 61 keys of lanes around its keys')
  const v25 = viewOfRange(48, 72)
  check(Math.abs(r25.view.v0 + r25.view.vw / 2 - (v25.v0 + v25.vw / 2)) < 1e-9, '…centred on them')
  const low = rollView(viewOfRange(rangeOf(25, -2).min, rangeOf(25, -2).max), rangeOf(25, -2).min, rangeOf(25, -2).max, true)
  check(low.view.v0 >= whitesBelow(21) && low.lo >= 21, 'a low 25-key roll stays on the piano')

  console.log(`keyLayout: ${pass} passed, ${fail} failed`)
  console.groupEnd()
  return fail
}

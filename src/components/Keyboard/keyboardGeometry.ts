import type { KeyLayout } from '../../utils/keyLayout'

// Floating keyboard motion does not trigger ResizeObserver.
const listeners = new Set<() => void>()
export function keyboardMoved() {
  for (const fn of listeners) fn()
}
export function onKeyboardMove(fn: () => void) {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

export const blackKeyHeight = .65
type Key = { element: HTMLElement; left: number; right: number }
type Rows = { black: Key[]; white: Key[] }
const layouts = new WeakMap<HTMLElement, Rows>()

// Reuse the same percentages as the DOM. Each row is rendered in pitch
// order, including cropped keys. A slide only needs the row's screen rect.
export function registerKeys(root: HTMLElement, ratios: KeyLayout[], min: number) {
  const rows: Rows = { black: [], white: [] }
  for (const element of root.querySelectorAll<HTMLElement>('[data-android-note]')) {
    const { x, width } = ratios[Number(element.dataset.androidNote) - min]
    const row = element.hasAttribute('data-black-key') ? rows.black : rows.white
    row.push({ element, left: x, right: x + width })
  }
  layouts.set(root, rows)
  keyboardMoved()
  return () => { layouts.delete(root); keyboardMoved() }
}

function rowAt(row: Key[], x: number) {
  let lo = 0, hi = row.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (row[mid].right <= x) lo = mid + 1
    else hi = mid
  }
  const key = row[lo]
  if (key && x >= key.left) return key.element
}

export function measureKeys(root: HTMLElement) {
  const rows = layouts.get(root)
  // The inner rows exclude the keyboard's top border.
  const layer = root.firstElementChild ?? root
  const area = layer.getBoundingClientRect()
  const locate = (x: number, y: number) => {
    if (!rows || x < area.left || x >= area.right || y < area.top || y >= area.bottom) return
    const position = (x - area.left) / area.width
    if (y < area.top + area.height * blackKeyHeight) {
      const key = rowAt(rows.black, position)
      if (key) return key
    }
    return rowAt(rows.white, position)
  }
  locate.current = () => {
    const r = layer.getBoundingClientRect()
    return r.left === area.left && r.top === area.top && r.width === area.width && r.height === area.height
  }
  return locate
}

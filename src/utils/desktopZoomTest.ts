import { desktopFit, desktopZoomLimit, resolveDesktopZoom, MIN_DESKTOP } from './desktopZoom'

export function runDesktopZoomTest(): number {
  let failures = 0
  function check(ok: boolean, message: string) {
    if (!ok) { console.error(message); failures++ }
  }
  check(desktopFit(1366, 768) === 1, 'Laptop at native scale')
  check(desktopFit(1280, 680) === 1, 'Fit threshold')
  check(desktopFit(1920, 600) === 600 / 680, 'Short window')
  check(desktopFit(1024, 768) === 874 / 1130, 'Narrow window reserves caption space')
  check(desktopFit(0, 0) === 1, 'Minimized window')
  check(desktopZoomLimit(1366, 768) === 125, 'Laptop supports manual enlargement')
  check(desktopZoomLimit(2560, 1440) === 200, 'Large display supports full zoom')
  for (const w of [1024, 1152, 1280, 1366, 1440, 1920]) {
    for (const h of [576, 680, 720, 768, 900, 1080]) {
      const factor = desktopFit(w,h) * desktopZoomLimit(w,h) / 100
      check(w / factor >= MIN_DESKTOP.width && h / factor >= MIN_DESKTOP.height, 'Clipped at '+w+'x'+h)
    }
  }
  const small = resolveDesktopZoom(1280, 680, 175)
  check(small.percent === 110 && small.preferred === 175 && small.capped, 'Temporarily limit zoom')
  const blocked = resolveDesktopZoom(1280, 680, small.preferred, 125)
  check(blocked.preferred === 175 && blocked.percent === 110, 'Blocked shortcut preserves preferred zoom')
  const restored = resolveDesktopZoom(2560, 1440, blocked.preferred)
  check(restored.percent === 175 && restored.factor === 1.75 && !restored.capped, 'Restore preferred zoom')
  const reset = resolveDesktopZoom(1280, 680, 175, 100)
  check(reset.preferred === 100 && reset.factor === 1, 'Explicit reset clears larger preference')
  check(resolveDesktopZoom(1920, 1080, 100, NaN).percent === 100, 'Ignore invalid zoom')
  return failures
}

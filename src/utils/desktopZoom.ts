export const ZOOM_STEPS = [80, 90, 100, 110, 125, 150, 175, 200]
export const MIN_DESKTOP = { width: 1024, height: 576 }

// At 100% keep the compact desktop layout at native scale on 1280 × 680
// laptops. The OS caption buttons stay at their original size when zooming.
const captionWidth = 150
export function desktopFit(width: number, height: number) {
  if (width <= 0 || height <= 0) return 1
  return Math.max(0.25, Math.min(1, (width - captionWidth) / (1280 - captionWidth), height / 680))
}

export function desktopZoomLimit(width: number, height: number) {
  const fit = desktopFit(width, height)
  const limit = Math.min(width / MIN_DESKTOP.width, height / MIN_DESKTOP.height) / fit
  return ZOOM_STEPS.reduce((max, step) => step / 100 <= limit ? step : max, 100)
}

// Keep the preferred step across temporary size limits. Pressing zoom-in
// at the limit should leave a larger saved preference intact.
export function resolveDesktopZoom(width: number, height: number, preferred: number, request?: number) {
  const max = desktopZoomLimit(width, height)
  const next = request !== undefined && ZOOM_STEPS.includes(request) && request <= max ? request : preferred
  const percent = Math.min(next, max)
  return {
    preferred: next, percent, max,
    capped: (request ?? next) > max,
    factor: Math.max(0.25, desktopFit(width, height) * percent / 100),
  }
}

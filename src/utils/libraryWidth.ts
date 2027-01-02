// Large desktops can expand the drawer while preserving space for the piano.
export const PHONE_LIBRARY = '(max-width: 700px), (max-height: 520px) and (max-width: 1050px)'
export const phoneLibrary = () => window.matchMedia(PHONE_LIBRARY).matches

export const LIBRARY_MIN_WIDTH = 260
export const LIBRARY_MAX_WIDTH = 600
const SMALLEST_WINDOW = 900            // BrowserWindow minWidth in main.ts

/** A remembered or dragged width, kept inside the range. */
export function clampLibraryWidth(w: number): number {
  if (!Number.isFinite(w)) return LIBRARY_MIN_WIDTH
  return Math.round(Math.min(LIBRARY_MAX_WIDTH, Math.max(LIBRARY_MIN_WIDTH, w)))
}

/** The width actually used: the chosen one, as far as this window has room for it. */
export function libraryPanelWidth(chosen: number, windowWidth: number): number {
  const room = LIBRARY_MIN_WIDTH + Math.max(0, windowWidth - SMALLEST_WINDOW)
  return Math.min(clampLibraryWidth(chosen), room)
}

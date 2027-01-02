// Source extensions only. Derived playback files never get separate sync IDs.
export const nativeFormats = ['mid', 'midi', 'kar']
export const sourceFormats = [...nativeFormats, 'musicxml', 'xml', 'mxl']
export const sourceExtension = (path: string) => path.match(/\.([^.\/]+)$/)?.[1].toLowerCase() ?? ''
export const syncSource = (path: string) => sourceFormats.includes(sourceExtension(path))
export const syncSourceSql = sourceFormats.map(ext => `lower(path) GLOB '*.${ext}'`).join(' OR ')

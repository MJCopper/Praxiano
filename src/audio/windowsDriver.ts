// Only these tokens may be used as filenames or helper arguments.
export const windowsDrivers = ['standard', 'shared', 'exclusive', 'asio'] as const
export type WindowsDriver = typeof windowsDrivers[number]

export function windowsDriver(value: unknown): WindowsDriver {
  return windowsDrivers.find(driver => driver === value) ?? 'standard'
}

// PRAXIANO_DEVICE reports the opened device independently of total latency.
export function parseVstDevice(summary: string) {
  const match = /^(overload )?(asio|shared|exclusive) (\d+) (\d+) (\d+) (.+)$/.exec(summary)
  if (!match) return null
  const [, warning, mode, hz, frames, plugin, deviceName] = match
  const rate = Number(hz), bufferFrames = Number(frames), instrumentFrames = Number(plugin)
  if (![rate, bufferFrames, instrumentFrames].every(Number.isSafeInteger) || !rate || !bufferFrames) return null
  return { overloaded: !!warning, mode, rate, bufferFrames, instrumentFrames, deviceName }
}

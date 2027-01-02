// Text protocol consumed by the native VST3 companion. MIDI values remain
// 7-bit until JUCE converts them to normalized VST3 events.
export function vstMidiCommand(command: unknown): string | null {
  if (!Array.isArray(command) || command.length < 2 || command.length > 3) return null
  const [status, data, velocity] = command
  if (!Number.isInteger(status) || status < 128 || status >= 240) return null
  if (!Number.isInteger(data) || data < 0 || data > 127) return null
  if (command.length === 3 && (!Number.isInteger(velocity) || velocity < 0 || velocity > 127)) return null
  return `m ${status} ${data} ${velocity ?? 0}\n`
}

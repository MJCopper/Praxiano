// Values needed before the renderer imports its UI modules.
export const clientPrefKeys = ['language', 'devToolsUnlocked', 'devAutoPlug', 'androidOrientation', 'androidKeyboardSize', 'androidLastSong'] as const
type ClientPref = typeof clientPrefKeys[number]
type ClientPrefs = Partial<Record<ClientPref, string>>
let current: ClientPrefs = {}

export function clientPrefsFrom(values: Record<string, unknown>): ClientPrefs {
  const result: ClientPrefs = {}
  for (const key of clientPrefKeys) {
    if (typeof values[key] === 'string') result[key] = values[key]
  }
  return result
}

export function readLegacyClientPrefs(storage: Pick<Storage, 'getItem'>): ClientPrefs {
  return clientPrefsFrom({
    language: storage.getItem('praxiano-language'),
    devToolsUnlocked: storage.getItem('praxiano-dev-tools'),
    devAutoPlug: storage.getItem('praxiano-dev-autoplug'),
    androidOrientation: storage.getItem('praxiano.android.orientation'),
    androidKeyboardSize: storage.getItem('praxiano.android.keyboardSize'),
    androidLastSong: storage.getItem('praxiano.android.lastSong'),
  })
}

export function initializeClientPrefs(values: Record<string, unknown>) { current = clientPrefsFrom(values) }
export function clientPref(key: ClientPref) { return current[key] }

export async function setClientPref(key: ClientPref, value: string | undefined) {
  current[key] = value
  // Null crosses the IPC bridge consistently and represents an absent client value.
  await window.electronAPI.setPrefs({ [key]: value ?? null })
}

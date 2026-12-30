import { initializeClientPrefs, readLegacyClientPrefs } from './utils/clientPrefs'

async function start() {
  let legacy = {}
  try { legacy = readLegacyClientPrefs(localStorage) } catch {}
  try {
    const prefs = await window.electronAPI?.importClientPrefs?.(legacy)
    if (prefs) initializeClientPrefs(prefs)
  } catch (error) { console.error('[Praxiano] Could not load startup settings:', error) }
  const { mountApp } = await import('./mountApp')
  mountApp()
}

void start()

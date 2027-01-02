import { base64ToBytes, bytesToBase64 } from './base64'
export { base64ToBytes, bytesToBase64 }
import { t } from './i18n'
// ── Foreign Format Import ─────────────────────────────────────────────────
// Converts MusicXML, Guitar Pro, and Capella files to Standard MIDI File
// bytes using alphaTab's importer + midi namespaces only (no renderer, no
// audio engine). Loaded lazily via dynamic import() to keep it out of the
// startup bundle.

import { useStore } from '../store';
import { confirmDialog } from './confirmController';

import { convertForeignFileToMidiBuffer, detectForeignFormat, type ForeignFormat } from './scoreConversion'
export { convertForeignFileToMidiBuffer, detectForeignFormat, SOURCE_PREFIX, type ForeignFormat } from './scoreConversion'

// ── Compute cache path inside the library's Praxiano/ subfolder ─────────────
// Falls back to a sibling path only if no library folder is configured.
export function getCachePath(sourcePath: string, libraryFolder: string | null): string {
  const fileName = sourcePath.replace(/\\/g, '/').split('/').pop()!;
  const lastDot  = fileName.lastIndexOf('.');
  const stem     = lastDot > -1 ? fileName.slice(0, lastDot) : fileName;

  if (libraryFolder) {
    return `${libraryFolder.replace(/\\/g, '/')}/Praxiano/${stem}_PRAXIANO_IMPORTED.mid`;
  }
  // Fallback: write beside the source (rare — user hasn't configured a library folder).
  const dir = sourcePath.replace(/\\/g, '/').split('/').slice(0, -1).join('/');
  return `${dir}/${stem}_PRAXIANO_IMPORTED.mid`;
}

// ── Resolve source file to playable MIDI base64 ───────────────────────────
// Native MIDI/KAR: pass through unchanged, isPendingSave = false.
// Foreign format with valid on-disk cache: load it, isPendingSave = false.
// Foreign format with no cache: convert in memory only, isPendingSave = true.
// Caller is responsible for setting pendingImportedFile in the store when
// isPendingSave is true. This function does NOT write to disk.
export async function resolveToMidiBase64(
  filePath: string,
  originalBase64: string,
  libraryFolder: string | null
): Promise<{ base64: string; resolvedPath: string; isPendingSave: boolean }> {
  const format = detectForeignFormat(filePath);
  if (!format) {
    return { base64: originalBase64, resolvedPath: filePath, isPendingSave: false };
  }

  if (format === 'musicxml') {
    // Library reads already supply the cached SMF (MThd). A direct file drop can still supply XML.
    const base64 = originalBase64.startsWith('TVRoZA')
      ? originalBase64
      : bytesToBase64(new Uint8Array(await convertForeignFileToMidiBuffer(base64ToBytes(originalBase64), format)))
    return { base64, resolvedPath: filePath, isPendingSave: false }
  }

  const cachePath = getCachePath(filePath, libraryFolder);
  // getCachedImport and writeCachedImport are wired in Task 5.
  // Cast via any to avoid type errors in this task.
  const cached = await (window.electronAPI as any).getCachedImport(filePath, cachePath);
  if (cached) {
    return { base64: cached, resolvedPath: cachePath, isPendingSave: false };
  }

  const srcBytes   = base64ToBytes(originalBase64);
  const midiBuf    = await convertForeignFileToMidiBuffer(srcBytes, format);
  const midiBase64 = bytesToBase64(new Uint8Array(midiBuf));

  // Android already owns a private copy of the score. Preserve its path so
  // same-name arrangements keep separate histories and PDF associations.
  const mobile = typeof document !== 'undefined' && document.documentElement.classList.contains('praxiano-android')
  return { base64: midiBase64, resolvedPath: filePath, isPendingSave: !mobile };
}

// ── Resolve a freshly-loaded file's bytes to playable MIDI, tracking + immediately
// prompting to save any freshly-converted foreign format ("on load", not deferred
// to the next file switch). Every load entry point (Studio file picker,
// drag-drop, library click) must route through this single function so the
// save-as-midi prompt behaves identically everywhere. ─────────────────────────────
export async function resolveAndTrackImport(
  filePath: string,
  originalBase64: string,
  fileName: string,
  libraryFolder: string | null,
  current: () => boolean,
  confirmSave: typeof confirmDialog,
) {
  const resolved = await resolveToMidiBase64(filePath, originalBase64, libraryFolder);

  if (!current()) return null;
  if (!resolved.isPendingSave) {
    // resolvedPath is either the original (native MIDI/KAR) or an existing on-disk cache .mid —
    // when it's the cache, the display name must follow it too, or the player keeps showing the
    // foreign source's name (e.g. "song.gp4") forever even though it's really the cached .mid.
    const resolvedName = resolved.resolvedPath === filePath ? fileName : baseName(resolved.resolvedPath);
    return { base64: resolved.base64, filePath: resolved.resolvedPath, fileName: resolvedName, pending: null };
  }

  const pending = {
    sourcePath: filePath,
    format: detectForeignFormat(filePath)!,
    midiBase64: resolved.base64,
    fileName,
  };

  const cachePath = getCachePath(filePath, libraryFolder);
  const choice = await confirmSave({
    message: t`Save "${fileName}" as a MIDI file?`,
    detail: t`This saves a copy at:\n${cachePath}\n\nThe original ${fileName} is never modified. You can save it later too — via the Library refresh icon.`,
    buttons: [t`Save as MID`, t`Don't Save`],
  });
  if (!current()) return null;
  if (choice === 0) {
    await (window.electronAPI as any).writeCachedImport(cachePath, resolved.base64);
    useStore.getState().notifyLibrarySaved(cachePath);
    // Saved to disk — track the real .mid cache path and name from here on, not the foreign source.
    return { base64: resolved.base64, filePath: cachePath, fileName: baseName(cachePath), pending: null };
  }

  // "Don't Save" — still only in memory, _filePath stays the foreign source
  return { base64: resolved.base64, filePath, fileName, pending };
}

function baseName(p: string): string {
  return p.replace(/\\/g, '/').split('/').pop() ?? p;
}

// ── Prompt to save pending imported file before switching to another file ─
// Returns true if the caller should proceed with the load, false if the
// user hit Cancel (abort the switch entirely).
export async function confirmPendingImportBeforeSwitch(
  newFilePath: string,
  current: () => boolean,
): Promise<boolean> {
  const { pendingImportedFile, setPendingImportedFile } = useStore.getState();
  const libraryFolder = (useStore.getState() as any).libraryFolder as string | null ?? null;

  if (!pendingImportedFile) return true;
  if (pendingImportedFile.sourcePath === newFilePath) return true; // same-file reload — no prompt

  const cachePath = getCachePath(pendingImportedFile.sourcePath, libraryFolder);

  const choice = await confirmDialog({
    message: t`Save imported file "${pendingImportedFile.fileName}" as a MIDI file?`,
    detail: t`This saves a copy at:\n${cachePath}\n\nThe original ${pendingImportedFile.fileName} is never modified.`,
    buttons: [t`Save as MID`, t`Don't Save`, t`Cancel`],
  });

  if (!current() || choice === 2) return false; // Cancel

  if (choice === 0) {
    // Save as MID — write cache to disk via IPC
    await (window.electronAPI as any).writeCachedImport(cachePath, pendingImportedFile.midiBase64);
    const state = useStore.getState();
    state.notifyLibrarySaved(cachePath);
    if (state.pendingImportedFile === pendingImportedFile) setPendingImportedFile(null);
  }
  // A discarded import is replaced only once the next song actually opens.
  return current();
}

// ── Gate before opening any Praxiano editing tool (MIDI Playback Editor, Note
// Editor) on the currently loaded file — editing an imported foreign-format
// file that only exists in memory has nowhere real to save its _PRAXIANO_v1,
// so it must be written to disk as an actual .mid first. Unlike
// confirmPendingImportBeforeSwitch, "Don't Save" isn't offered here — there's
// no sensible "edit but don't save the base file" option. Returns true (and
// patches the store's midi._filePath to the new on-disk cache path, so save
// operations compute their suffix from a real .mid name) if the caller
// should proceed, false if the user cancelled. ─────────────────────────────
export async function confirmPendingImportBeforeEdit(): Promise<boolean> {
  const { pendingImportedFile, setPendingImportedFile, midi } = useStore.getState();
  if (!pendingImportedFile) return true;

  const libraryFolder = (useStore.getState() as any).libraryFolder as string | null ?? null;
  const cachePath = getCachePath(pendingImportedFile.sourcePath, libraryFolder);

  const choice = await confirmDialog({
    message: t`Save "${pendingImportedFile.fileName}" as a MIDI file before editing?`,
    detail: t`Praxiano's editing tools only work on real .mid files. This saves a copy at:\n${cachePath}\n\nThe original ${pendingImportedFile.fileName} is never modified.`,
    buttons: [t`Save as MID`, t`Cancel`],
  });

  if (choice !== 0) return false; // Cancel

  await (window.electronAPI as any).writeCachedImport(cachePath, pendingImportedFile.midiBase64);
  setPendingImportedFile(null);
  useStore.getState().notifyLibrarySaved(cachePath);
  if (midi) useStore.setState({ midi: { ...(midi as any), _filePath: cachePath, fileName: baseName(cachePath) } as any });
  return true;
}

// ── Dev Tools › Start fresh: how the fresh Praxiano is started (main.ts) ────────
// It must run on its own files, never this window's: this window closes right
// after, and what it leaves behind goes with it.
// - npm run dev: its own electron-vite, so its own page server.
// - Portable: the portable .exe again, so it unpacks its own copy. Running the
//   unpacked Praxiano.exe of this window instead lost the Studio and Native sound
//   files the moment this window closed: the portable launcher deletes its
//   unpacked folder then (7. 12., the user's work PC).
// - Installed: Praxiano.exe from the install folder, which stays.
// Its memory folder comes in PRAXIANO_FRESH_HOME: the portable launcher sets
// PORTABLE_EXECUTABLE_DIR itself and would point it at the real Praxiano-Data.

export interface FreshLaunchFrom {
  isPackaged: boolean
  execPath: string
  appPath: string
  /** PORTABLE_EXECUTABLE_FILE: the portable .exe, when this Praxiano is one */
  portableFile?: string
  /** npm_node_execpath (npm run dev) */
  nodePath?: string
  debugPort?: string
}

export interface FreshLaunch { command: string; args: string[]; cwd?: string; hidden: boolean }

export function freshLaunch(f: FreshLaunchFrom, join: (...p: string[]) => string): FreshLaunch {
  if (!f.isPackaged) {
    return {
      command: f.nodePath || 'node',
      args: [join(f.appPath, 'node_modules', 'electron-vite', 'bin', 'electron-vite.js'), 'dev', ...(f.debugPort ? [`--remoteDebuggingPort=${f.debugPort}`] : [])],
      cwd: f.appPath, hidden: true,
    }
  }
  const args = f.debugPort ? [`--remote-debugging-port=${f.debugPort}`] : []
  return { command: f.portableFile || f.execPath, args, hidden: false }
}

/** The settings folder: a fresh Praxiano's own first, then a portable copy's, else none (the system's) */
export function dataHome(env: NodeJS.ProcessEnv): string | null {
  return env.PRAXIANO_FRESH_HOME || env.PORTABLE_EXECUTABLE_DIR || null
}

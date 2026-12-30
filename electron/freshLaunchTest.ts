import { posix } from 'node:path'
import { freshLaunch, dataHome } from './freshLaunch'

export function runFreshLaunchTest(): number {
  console.group('[freshLaunch] self-check')
  let pass = 0, fail = 0
  const check = (c: boolean, m: string) => { c ? pass++ : (fail++, console.error('FAIL:', m)) }
  const j = posix.join

  const portable = freshLaunch({ isPackaged: true, execPath: '/tmp/x1/Praxiano.exe', appPath: '/tmp/x1/resources/app.asar', portableFile: '/d/Praxiano-portable.exe' }, j)
  check(portable.command === '/d/Praxiano-portable.exe', 'portable: the portable .exe again, never the unpacked copy that gets deleted')
  const installed = freshLaunch({ isPackaged: true, execPath: '/p/Praxiano/Praxiano.exe', appPath: '/p/Praxiano/resources/app.asar' }, j)
  check(installed.command === '/p/Praxiano/Praxiano.exe' && installed.args.length === 0, 'installed: Praxiano.exe from the install folder')
  const dev = freshLaunch({ isPackaged: false, execPath: '/e/electron.exe', appPath: '/e/Praxiano', nodePath: '/n/node.exe', debugPort: '9446' }, j)
  check(dev.command === '/n/node.exe' && dev.args[0] === '/e/Praxiano/node_modules/electron-vite/bin/electron-vite.js' && dev.args.includes('--remoteDebuggingPort=9446') && dev.hidden,
    'npm run dev: its own electron-vite, hidden, debug port passed on')

  check(dataHome({ PRAXIANO_FRESH_HOME: '/t/fresh', PORTABLE_EXECUTABLE_DIR: '/d' }) === '/t/fresh', 'a fresh Praxiano keeps its own memory even when the portable launcher sets its folder')
  check(dataHome({ PORTABLE_EXECUTABLE_DIR: '/d' }) === '/d', 'portable copy: beside the .exe')
  check(dataHome({}) === null, 'installed: the system folder')

  console.log(`${pass} passed, ${fail} failed`)
  console.groupEnd()
  return fail
}

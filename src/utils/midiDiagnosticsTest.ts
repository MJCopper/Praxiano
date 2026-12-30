import { recordNote, getStats, clearDiagnostics, buildPerformanceLog } from './midiDiagnostics'

export function runMidiDiagnosticsTest(): number {
  console.group('[midiDiagnostics] self-check')
  let pass = 0, fail = 0
  const check = (c: boolean, m: string) => { c ? pass++ : (fail++, console.error('FAIL:', m)) }

  clearDiagnostics()
  recordNote(1000, 1001.5, 1002, 60, 80, 'usb')    // USB: stamped 1.5 ms before the handler
  recordNote(2000, 2002.5, 2003, 62, 80, 'usb')
  recordNote(0, 3000, 3001, 64, 80, 'usb')          // no stamp
  recordNote(3100, 3000, 3001, 64, 80, 'usb')       // stamp after the handler started
  recordNote(1000, 4200, 4201, 65, 80, 'ble')       // 3.2 s "before": a stale stamp
  let s = getStats()
  check(s.notes === 5, `every note counted, got ${s.notes}`)
  check(s.avgInputMs === 2 && s.worstInputMs === 2.5, `average/worst from usable stamps only, got ${s.avgInputMs}/${s.worstInputMs}`)
  check(s.implausibleInputs === 1, `one stale stamp, got ${s.implausibleInputs}`)
  check(s.lastInputMs === null, 'last note unusable → no last input time')
  check(buildPerformanceLog().notes[4].inputMs === 3200, 'log keeps the raw value')

  // Bluetooth on macOS, as logged: every note carries the stamp of the first,
  // so "input" grows with the time played — under a second at first
  clearDiagnostics()
  recordNote(9000, 9002, 9003, 60, 80, 'usb')
  recordNote(9100, 9109.5, 9110, 62, 80, 'usb')     // a real 9.5 ms wait stays in
  recordNote(5000, 5000.5, 5001, 60, 80, 'ble')
  recordNote(5000, 5893, 5894, 62, 80, 'ble')
  s = getStats()
  check(s.worstInputMs === 893, `under a second it can't be told apart yet, got ${s.worstInputMs}`)
  recordNote(5000, 7000, 7001, 64, 80, 'ble')
  s = getStats()
  check(s.avgInputMs === 5.75 && s.worstInputMs === 9.5, `one stale stamp drops all of that keyboard's, got ${s.avgInputMs}/${s.worstInputMs}`)
  check(s.implausibleInputs === 3, `three Bluetooth notes left out, got ${s.implausibleInputs}`)
  check(s.notes === 5 && s.avgHandleMs === 0.8, `every note still counted and its handling measured, got ${s.notes}/${s.avgHandleMs}`)
  clearDiagnostics()

  for (let i = 1; i <= 503; i++) recordNote(i * 10, i * 10 + i % 7, i * 10 + 8, 60, 80, 'usb')
  const wrapped = buildPerformanceLog().notes
  check(wrapped.length === 500 && wrapped[0].at === 44 && wrapped.at(-1)?.at === 5036, 'rolling log retains the newest 500 events in order')
  check(getStats().lastInputMs === 6, 'latest input timing follows the log after wrapping')
  clearDiagnostics()
  check(getStats().notes === 0, 'clearing a wrapped log resets its write position')

  console.log(`midiDiagnostics: ${pass} passed, ${fail} failed`)
  console.groupEnd()
  return fail
}

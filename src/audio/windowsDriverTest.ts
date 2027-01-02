import assert from 'node:assert/strict'
import { parseVstDevice, windowsDriver, windowsDrivers } from './windowsDriver'

export function runWindowsDriverTest() {
  for (const driver of windowsDrivers) assert.equal(windowsDriver(driver), driver)
  for (const invalid of [undefined, null, '../other', 'shared.xml', 'ASIO', {}, 3]) {
    assert.equal(windowsDriver(invalid), 'standard')
  }
  for (const mode of ["asio", "shared", "exclusive"]) {
    assert.deepEqual(parseVstDevice(`${mode} 44100 128 64 USB · Piano 1`), {
      overloaded: false, mode, rate: 44100, bufferFrames: 128, instrumentFrames: 64, deviceName: "USB · Piano 1"
    })
  }
  assert.equal(parseVstDevice("asio 48000 256 0 USB")?.instrumentFrames, 0)
  for (const invalid of ["", "USB · 48000 Hz · 256 frames", "asio 0 256 0 USB", "shared 48000 0 0 USB"]) {
    assert.equal(parseVstDevice(invalid), null)
  }
  assert.equal(parseVstDevice('overload asio 48000 64 0 USB')?.overloaded, true)
  return 0
}

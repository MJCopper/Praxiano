// Regenerate platform-specific icon formats from the supplied Praxiano artwork.
import { execFileSync } from 'node:child_process'
import { copyFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

process.chdir(fileURLToPath(new URL('..', import.meta.url)))
const logo = 'assets/Praxiano-Logo.png'
copyFileSync('assets/Praxiano.ico', 'public/icon.ico')
copyFileSync(logo, 'android/app/src/main/res/drawable-nodpi/praxiano_launcher.png')

function raster(size, width = size, height = size, bmp = false) {
  const bg = bmp ? '0x03030f' : 'black@0'
  return execFileSync('ffmpeg', ['-v', 'error', '-i', logo, '-vf',
    `scale=${size}:${size}:flags=lanczos,format=rgba,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:${bg}`,
    '-frames:v', '1', '-pix_fmt', bmp ? 'bgr24' : 'rgba', '-f', 'image2pipe', '-vcodec', bmp ? 'bmp' : 'png', '-'])
}
for (const n of [44, 150, 310]) writeFileSync(`build/appx/Square${n}x${n}Logo.png`, raster(n))
writeFileSync('build/appx/StoreLogo.png', raster(50))
writeFileSync('build/appx/Wide310x150Logo.png', raster(150, 310, 150))
writeFileSync('build/installerHeader.bmp', raster(57, 150, 57, true))
for (const name of ['installer', 'uninstaller']) {
  writeFileSync(`build/${name}Sidebar.bmp`, raster(164, 164, 314, true))
}

function chunk(type, data) {
  const header = Buffer.alloc(8)
  header.write(type)
  header.writeUInt32BE(data.length + 8, 4)
  return Buffer.concat([header, data])
}
const sizes = { icp4: 16, icp5: 32, icp6: 64, ic07: 128, ic08: 256, ic09: 512, ic10: 1024,
  ic11: 32, ic12: 64, ic13: 256, ic14: 512 }
const icons = Object.entries(sizes).map(([type, size]) => chunk(type, raster(size)))
writeFileSync('build/icon.icns', chunk('icns', Buffer.concat(icons)))

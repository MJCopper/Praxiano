// Only disposable bundler and Gradle outputs. Keep synced mobile projects,
// development binaries, shared caches, signing material and release archives.
import { rmSync, realpathSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = realpathSync(fileURLToPath(new URL('..', import.meta.url)))
for (const name of ['out', 'dist-android', 'android/app/build', 'android/build']) {
  const path = resolve(root, name)
  if (!existsSync(path)) continue
  if (realpathSync(path) !== path) throw new Error(`Refusing to clean linked directory: ${name}`)
  rmSync(path, { recursive: true })
  console.log('Removed', name)
}

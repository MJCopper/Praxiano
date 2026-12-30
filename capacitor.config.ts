import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'com.squarebow.praxiano',
  appName: 'Praxiano',
  webDir: 'dist-android',
  plugins: { SystemBars: { initialViewportFitValueHint: 'cover' } },
}
export default config

import { effectDependencyGuard } from './scripts/effectDependencyGuard'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import pkg from './package.json'

export default defineConfig({
  worker: { rollupOptions: { output: { inlineDynamicImports: true } } },
  base: './',
  plugins: [
    effectDependencyGuard(),
    react(),
    {
      name: 'praxiano-android-entry',
      transformIndexHtml: {
        order: 'pre',
        handler: html => html
          .replace('/src/main.tsx', '/src/main.android.tsx')
          .replace('initial-scale=1.0', 'initial-scale=1.0, viewport-fit=cover'),
      },
      generateBundle() {
        for (const name of ['LICENSE.md', 'THIRD_PARTY_LICENSES.md']) {
          this.emitFile({ type: 'asset', fileName: name, source: readFileSync(new URL(name, import.meta.url)) })
        }
      },
    },
  ],
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __NEXT_VERSION__: JSON.stringify(pkg.version),
  },
  resolve: { alias: { path: fileURLToPath(new URL('./src/platform/android/path.ts', import.meta.url)) } },
  optimizeDeps: { exclude: ['spessasynth_lib', 'spessasynth_core'] },
  esbuild: { legalComments: 'inline' },
  build: { outDir: 'dist-android', target: ['chrome105', 'safari15'] },
})

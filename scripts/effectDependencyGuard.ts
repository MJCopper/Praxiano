import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Plugin } from 'vite'

// Check the dependency graph even for externalised packages. Also check the
// resolved module IDs and emitted banners for aliases and vendored copies.
export function effectDependencyGuard(): Plugin {
  const forbidden = /(?:^|[/\\])gsap(?:$|[/\\.?])|greensock|gsap\.com/i
  return {
    name: 'praxiano-effect-dependencies',
    apply: 'build',
    buildStart() {
      for (const file of ['package.json', 'package-lock.json']) {
        const data = JSON.parse(readFileSync(resolve(process.cwd(), file), 'utf8'))
        for (const [path, pkg] of Object.entries<any>(data.packages ?? { '': data })) {
          const deps = { ...pkg.dependencies, ...pkg.optionalDependencies, ...pkg.devDependencies }
          if (forbidden.test(path) || forbidden.test(pkg.name ?? '') ||
              Object.entries(deps).some(([id, version]) => forbidden.test(id) || /^npm:gsap@/i.test(String(version)))) {
            this.error('Unexpected GSAP dependency in ' + file + ' ' + path)
          }
        }
      }
    },
    generateBundle(_, bundle) {
      for (const id of this.getModuleIds()) {
        if (forbidden.test(id)) this.error('Unexpected animation module ' + id)
      }
      for (const output of Object.values(bundle)) {
        if (output.type === 'chunk' && /greensock|gsap\.com|\bgsap\s+v?3\./i.test(output.code)) {
          this.error('Unexpected animation runtime in ' + output.fileName)
        }
      }
    },
  }
}

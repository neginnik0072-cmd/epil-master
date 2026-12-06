import { existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
if (!existsSync('node_modules/payload/package.json')) {
  execFileSync('npm', ['ci', '--no-fund', '--no-audit'], { stdio: 'inherit' })
}
await import('./server.js')

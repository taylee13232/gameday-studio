// Cloudflare refuses static assets over 25 MiB. The on-device AI ships a
// 14 MB WebAssembly runtime, so fail the build early if anything grows past the limit.
import { readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

const LIMIT = 25 * 1024 * 1024
const root = '.cloudflare/output'
const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walk(join(dir, d.name)) : [join(dir, d.name)]))
const tooBig = walk(root).filter((f) => statSync(f).size > LIMIT)
if (tooBig.length) {
  console.error(`These files are over Cloudflare's 25 MiB asset limit:\n${tooBig.map((f) => `  ${f} (${(statSync(f).size / 1048576).toFixed(1)} MiB)`).join('\n')}`)
  process.exit(1)
}
console.log('Asset sizes OK (all under 25 MiB).')

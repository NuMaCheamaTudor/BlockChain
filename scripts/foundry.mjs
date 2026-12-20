import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'

// Use the lockfile's native executable directly, including its exit status.
export function binary(tool) {
  const arch = process.arch === 'x64' ? 'amd64' : process.arch
  const suffix = process.platform === 'win32' ? '.exe' : ''
  return createRequire(import.meta.url).resolve(
    `@foundry-rs/${tool}-${process.platform}-${arch}/bin/${tool}${suffix}`
  )
}

if (['forge', 'anvil', 'cast'].includes(process.argv[2]) && /foundry\.mjs$/.test(process.argv[1])) {
  execFileSync(binary(process.argv[2]), process.argv.slice(3), { stdio: 'inherit' })
}

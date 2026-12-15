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

if (process.argv[2] === 'forge') {
  execFileSync(binary('forge'), process.argv.slice(3), { stdio: 'inherit' })
}

// Long-running local Alto for the lab chain. Start the chain and deploy first, then: npm run bundler
// Ctrl-C stops Alto. RPC_URL (default http://127.0.0.1:8545) and BUNDLER_PORT (default 4337) stay on loopback.
import { readFileSync } from 'node:fs'
import { assertPortFree, attestEntryPoint, entryPoint, localChain, startAlto } from './local.mjs'

const url = process.env.RPC_URL ?? 'http://127.0.0.1:8545'
const bundlerPort = Number(process.env.BUNDLER_PORT ?? 4337)
const { version } = JSON.parse(readFileSync('node_modules/@pimlico/alto/package.json'))

const provider = await localChain(url)
await attestEntryPoint(provider)
await assertPortFree(bundlerPort)
const admin = (await provider.listAccounts())[0]
const { bundler, child, executor, redact } = await startAlto({ url, admin, port: bundlerPort })
provider.destroy()

console.log(`Alto ${version} ready at ${bundler}`)
console.log(`  chain 31337 via ${url}, EntryPoint v0.8.0 ${entryPoint}, executor ${executor} funded with 10 ETH`)
console.log('  health, chain ID and supported EntryPoints verified. Press Ctrl-C to stop.')
for (const stream of [child.stdout, child.stderr]) stream.on('data', data => process.stdout.write(redact(String(data))))
child.on('exit', code => {
  console.error(`Alto exited unexpectedly with code ${code}`)
  process.exit(1)
})

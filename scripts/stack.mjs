// Starts the whole local demo stack in one process: Anvil, the attested deployment, Alto, Kubo and Vite.
//   node scripts/stack.mjs                      fresh in-memory chain, disposable Kubo repository
//   node scripts/stack.mjs --state DIR          keep chain state and the Kubo repository in DIR across restarts
// Options: --app-port N (default APP_PORT or 5173), --no-ipfs, --keep-oracle-fresh.
// Anvil 8545, Alto 4337 and Kubo 5001 keep their documented loopback ports because the app and MetaMask use them.
// Ctrl-C or SIGTERM stops every service. With --state, Anvil writes its state before it exits.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { Contract } from 'ethers'
import { binary } from './foundry.mjs'
import { deployStack, manifestPath } from './deploy.mjs'
import { assertPortFree, attestEntryPoint, localChain, rpc, start, startAlto, stop } from './local.mjs'

const RPC = 'http://127.0.0.1:8545'
const KUBO_API = 'http://127.0.0.1:5001/api/v0'
const args = process.argv.slice(2)
const option = name => {
  const i = args.indexOf(name)
  if (i === -1) return undefined
  assert(args[i + 1] && !args[i + 1].startsWith('--'), `${name} needs a value`)
  return args[i + 1]
}
const known = new Set(['--state', '--app-port', '--no-ipfs', '--keep-oracle-fresh'])
for (const [i, arg] of args.entries()) {
  if (arg.startsWith('--')) assert(known.has(arg), `Unknown option ${arg}`)
  else assert(['--state', '--app-port'].includes(args[i - 1]), `Unexpected argument ${arg}`)
}
const stateDir = option('--state') && resolve(option('--state'))
const appPort = Number(option('--app-port') ?? process.env.APP_PORT ?? 5173)
const withIpfs = !args.includes('--no-ipfs')
const keepOracleFresh = args.includes('--keep-oracle-fresh')
const ipfsBin = process.env.IPFS_BIN ?? 'ipfs'
const ok = (name, detail) => console.log(`  ok  ${name.padEnd(8)} ${detail}`)

const cleanups = []
const shutdown = code => {
  for (const fn of cleanups.reverse()) { try { fn() } catch { /* best effort */ } }
  stop()
  process.exit(code)
}
process.removeAllListeners('SIGINT')
process.removeAllListeners('SIGTERM')
process.on('SIGINT', () => shutdown(130))
process.on('SIGTERM', () => shutdown(143))

for (const port of [8545, 4337, appPort, ...(withIpfs ? [5001] : [])]) await assertPortFree(port)
if (stateDir) mkdirSync(stateDir, { recursive: true })

// 1. Anvil. --state loads the previous chain if present and writes it on exit and every 10 seconds.
const anvilArgs = ['--host', '127.0.0.1', '--port', '8545', '--chain-id', '31337', '--hardfork', 'prague', '--silent']
if (stateDir) anvilArgs.push('--state', join(stateDir, 'anvil-state.json'), '--state-interval', '10')
const anvil = await start(binary('anvil'), anvilArgs, RPC)
anvil.on('exit', code => { console.error(`Anvil exited (${code})`); shutdown(1) })
const provider = await localChain(RPC)
ok('anvil', `${RPC} chain 31337 at block ${await provider.getBlockNumber()}`)

// 2. Deployment. Reuse the manifest only if every contract it names is live on this chain.
let deployment = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath)) : null
const live = async d => d && d.chainId === '31337' &&
  (await Promise.all([d.entryPoint, d.factory, d.demoToken, d.ethUsdOracle].map(a => a && provider.getCode(a))))
    .every(code => code && code !== '0x')
if (await live(deployment)) {
  await attestEntryPoint(provider)
  ok('deploy', `reused ${manifestPath} (factory ${deployment.factory})`)
} else {
  deployment = await deployStack(RPC)
  mkdirSync(dirname(manifestPath), { recursive: true })
  const tmp = `${manifestPath}.${process.pid}.tmp`
  writeFileSync(tmp, JSON.stringify(deployment, null, 2) + '\n')
  renameSync(tmp, manifestPath)
  ok('deploy', `deployed and wrote ${manifestPath} (factory ${deployment.factory})`)
}

// 3. Oracle freshness for long-running demos. The reader rejects rounds older than one hour,
// so the simulated feed's operator (Anvil account 0) re-posts the same $2,000 answer when it ages.
const admin = (await provider.listAccounts())[0]
if (keepOracleFresh) {
  const oracle = new Contract(deployment.ethUsdOracle, ['function feed() view returns (address)'], provider)
  const feed = new Contract(await oracle.feed(), [
    'function setRound(int256,uint256)', 'function latestRoundData() view returns (uint80,int256,uint256,uint256,uint80)'
  ], admin)
  const refresh = async () => {
    const [, , , updatedAt] = await feed.latestRoundData()
    const now = BigInt(Math.floor(Date.now() / 1000))
    if (now - updatedAt < 1800n) return
    const latest = await provider.getBlock('latest')
    // Never post a round from the future relative to the block that will carry it.
    await (await feed.setRound(2_000n * 10n ** 8n, BigInt(latest.timestamp) > now ? BigInt(latest.timestamp) : now)).wait()
    console.log(`  oracle round refreshed at ${new Date().toISOString()}`)
  }
  await refresh()
  const timer = setInterval(() => refresh().catch(e => console.error('Oracle refresh failed:', e.shortMessage ?? e.message)), 300_000)
  cleanups.push(() => clearInterval(timer))
  ok('oracle', 'simulated ETH/USD round kept within the one-hour freshness window')
}

// 4. Alto on 127.0.0.1:4337 with a fresh executor funded by account 0.
const { bundler, child: alto } = await startAlto({ url: RPC, admin, port: 4337 })
alto.on('exit', code => { console.error(`Alto exited (${code})`); shutdown(1) })
ok('alto', `${bundler} EntryPoint v0.8.0`)

// 5. Kubo, offline, API on loopback only. The wallet keeps working if IPFS is unavailable.
if (withIpfs) {
  let version
  try { version = execFileSync(ipfsBin, ['version', '--number'], { encoding: 'utf8' }).trim() } catch { /* not installed */ }
  if (!version) {
    console.log(`  --  ipfs     ${ipfsBin} not found; receipt archiving is disabled (set IPFS_BIN or use --no-ipfs)`)
  } else {
    const repo = stateDir ? join(stateDir, 'ipfs') : mkdtempSync(join(tmpdir(), 'wallet-kubo-'))
    if (!stateDir) cleanups.push(() => rmSync(repo, { recursive: true, force: true }))
    const env = { ...process.env, IPFS_PATH: repo }
    if (!existsSync(join(repo, 'config'))) {
      execFileSync(ipfsBin, ['init', '--profile=server'], { env, stdio: 'ignore' })
      execFileSync(ipfsBin, ['config', 'Addresses.API', '/ip4/127.0.0.1/tcp/5001'], { env })
      execFileSync(ipfsBin, ['config', 'Addresses.Gateway', ''], { env })
    }
    const daemon = spawn(ipfsBin, ['daemon', '--offline'], { env, stdio: ['ignore', 'ignore', 'pipe'] })
    let log = ''
    daemon.stderr.on('data', d => { log = (log + d).slice(-2000) })
    cleanups.push(() => daemon.kill())
    for (let i = 0; i < 120; i++) {
      assert.equal(daemon.exitCode, null, `Kubo exited: ${log}`)
      try {
        const res = await fetch(`${KUBO_API}/version`, { method: 'POST', signal: AbortSignal.timeout(1000) })
        if (res.ok) break
      } catch { /* not bound yet */ }
      await sleep(250)
    }
    daemon.on('exit', code => { console.error(`Kubo exited (${code})`); shutdown(1) })
    ok('ipfs', `Kubo ${version} offline, API ${KUBO_API}, repository ${repo}`)
  }
}

// 6. Vite with the same-origin /bundler proxy and the receipt archive route.
const { createServer } = await import('vite')
const vite = await createServer({ server: { host: '127.0.0.1', port: appPort, strictPort: true }, clearScreen: false, logLevel: 'warn' })
await vite.listen()
cleanups.push(() => vite.close())
const appUrl = `http://127.0.0.1:${appPort}/`
assert.equal((await fetch(appUrl)).status, 200)
assert.equal(await rpc(`${appUrl}bundler`, 'eth_chainId'), '0x7a69')
ok('app', `${appUrl} (bundler proxy verified)`)
// The oracle refresher keeps using the provider; otherwise it is no longer needed.
if (keepOracleFresh) cleanups.push(() => provider.destroy())
else provider.destroy()
console.log(`Stack ready: ${appUrl}`)

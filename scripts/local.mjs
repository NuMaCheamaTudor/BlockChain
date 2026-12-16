import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { setTimeout as sleep } from 'node:timers/promises'
import {
  Contract, ContractFactory, JsonRpcProvider, Wallet, concat,
  getAddress, getCreate2Address, keccak256, parseEther
} from 'ethers'
import { binary } from './foundry.mjs'

const host = '127.0.0.1'
const children = []
export const stop = () => children.forEach(child => child.kill())
process.on('exit', stop)
process.on('SIGINT', () => process.exit(130))
process.on('SIGTERM', () => process.exit(143))

export async function port() {
  const server = createServer()
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, host, resolve))
  const number = server.address().port
  await new Promise(resolve => server.close(resolve))
  return number
}

export async function start(command, args, url, env) {
  const child = spawn(command, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env })
  children.push(child)
  let log = ''
  const capture = data => { log = (log + data).slice(-2000) }
  child.stdout.on('data', capture)
  child.stderr.on('data', capture)
  for (let i = 0; i < 150 && child.exitCode === null; i++) {
    await sleep(200)
    try {
      if (await rpc(url, 'eth_chainId') === '0x7a69') return
    } catch { /* wait for RPC readiness */ }
  }
  throw Error('Local RPC did not start: ' + log.replace(/0x[0-9a-f]{64}/gi, '[redacted]'))
}

export async function rpc(url, method, params = []) {
  const response = await fetch(url, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    signal: AbortSignal.timeout(10000), redirect: 'error'
  })
  const { result, error } = await response.json()
  if (error) throw Error(method + ': ' + JSON.stringify(error))
  return result
}

export const artifact = path => JSON.parse(readFileSync(path))
const reference = artifact('node_modules/@account-abstraction/contracts/artifacts/EntryPoint.json')
const deployer = '0x4e59b44847b379578588920ca78fbf26c0b4956c'
// eth-infinitism/account-abstraction v0.8.0, hardhat.config.ts
const salt = '0x0a59dbff790c23c976a548690c27297883cc66b4c67024f9117b0238995e35e9'
export const entryPoint = getAddress('0x4337084d9e255ff0702461cf8895ce9e3b5ff108')

export async function local(test) {
  const anvilPort = await port()
  const url = `http://${host}:${anvilPort}`
  let provider
  try {
    await start(binary('anvil'), ['--host', host, '--port', String(anvilPort),
      '--chain-id', '31337', '--hardfork', 'prague', '--silent'], url)
    assert.equal(execFileSync(binary('cast'), ['chain-id', '--rpc-url', url], { encoding: 'utf8' }).trim(), '31337')
    provider = new JsonRpcProvider(url, 31337, { cacheTimeout: -1, pollingInterval: 100 })
    const [admin, a, b, c, , recipient] = await provider.listAccounts()
    assert.equal(getCreate2Address(deployer, salt, keccak256(reference.bytecode)), entryPoint)
    await (await admin.sendTransaction({ to: deployer, data: concat([salt, reference.bytecode]) })).wait()
    assert.notEqual(await provider.getCode(entryPoint), '0x')
    const ep = new Contract(entryPoint, reference.abi, admin)
    console.log('Anvil, Cast, EntryPoint v0.8.0', entryPoint)

    // Deploy only the shared Pimlico helper and the v0.8 simulation helper.
    async function helper(path) {
      const json = artifact(`node_modules/@pimlico/alto/esm/contracts/${path}.json`)
      const contract = await new ContractFactory([], json.bytecode.object, admin).deploy()
      await contract.waitForDeployment()
      return contract.target
    }
    const pimlico = await helper('PimlicoSimulations.sol/PimlicoSimulations')
    const simulations = await helper('EntryPointSimulations.sol/EntryPointSimulations08')
    const executor = Wallet.createRandom()
    await (await admin.sendTransaction({ to: executor.address, value: parseEther('10') })).wait()
    const altoPort = await port()
    const bundler = `http://${host}:${altoPort}`
    await start(process.execPath, ['--import', './scripts/loopback.mjs',
      'node_modules/@pimlico/alto/esm/cli/alto.js', '--port', String(altoPort),
      '--rpc-url', url, '--entrypoints', entryPoint, '--no-deploy-simulations-contract',
      '--pimlico-simulation-contract', pimlico, '--entrypoint-simulation-contract-v8', simulations,
      // Private Anvil has no shared mempool. Alto's Geth tracer misreads Anvil traces.
      '--no-safe-mode', '--no-eip-7702-support', '--no-refilling-wallets', '--supports-eip7623', '--log-level', 'warn'
    ], bundler, {
      PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, DOTENV_CONFIG_PATH: '.env.example',
      ALTO_EXECUTOR_PRIVATE_KEYS: executor.privateKey
    })
    const alto = (method, ...params) => rpc(bundler, method, params)
    assert.deepEqual((await alto('eth_supportedEntryPoints')).map(getAddress), [entryPoint])
    console.log('Alto advertises only v0.8')
    await test({ url, provider, admin, owners: [a, b, c], recipient, ep, alto })
  } finally {
    provider?.destroy()
    stop()
  }
}

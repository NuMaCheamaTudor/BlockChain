// Local deployment: Forge broadcast, attestation of the mined state, then the v1 address manifest.
//   node scripts/deploy.mjs            product WalletFactory on RPC_URL, writes src/contracts/addresses.json
//   add --fresh                        own ephemeral Anvil on a free loopback port, discarded at exit, no manifest
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { Contract, getAddress } from 'ethers'
import { binary } from './foundry.mjs'
import { artifact, attestEntryPoint, entryPoint, localChain, port, rpc, start, stop } from './local.mjs'

const SUPPLY = 1_000_000n * 10n ** 18n
const SEED = 10_000n * 10n ** 18n
export const manifestPath = 'src/contracts/addresses.json'

/** Starts a disposable Anvil on a free loopback port. It stops when the process exits. */
export async function freshChain() {
  const url = `http://127.0.0.1:${await port()}`
  await start(binary('anvil'), ['--host', '127.0.0.1', '--port', new URL(url).port,
    '--chain-id', '31337', '--hardfork', 'prague', '--silent'], url)
  return url
}

/** Deploys and attests EntryPoint, factory and DemoToken on url. Returns the v1 manifest object. */
export async function deployStack(url) {
  const provider = await localChain(url)
  try {
    // Keep draining the disposable Anvil child's pipes while Forge broadcasts.
    const forge = async (args, env = {}) => {
      const child = spawn(binary('forge'), [...args, '--root', 'contracts'], {
        stdio: 'inherit', env: { ...process.env, ...env },
      })
      const [code, signal] = await once(child, 'close')
      assert.equal(code, 0, `Forge ${args[0]} failed (${signal ?? code})`)
    }
    await forge(['build'])
    // Account 0 deploys and keeps the token remainder. Accounts 1-3 are the demo owners.
    const [deployer, ...others] = (await rpc(url, 'eth_accounts')).map(getAddress)
    const seeds = others.slice(0, 3)
    assert(deployer && seeds.length === 3, 'Expected unlocked Anvil development accounts')
    await forge(['script', 'contracts/script/Deploy.s.sol:Deploy', '--rpc-url', url, '--broadcast', '--slow',
      '--unlocked', '--sender', deployer], {
      SEED_ACCOUNTS: seeds.join(',')
    })

    // Trust only mined receipts and live reads, not the simulation.
    const run = artifact('contracts/broadcast/Deploy.s.sol/31337/run-latest.json')
    const returned = name => getAddress(run.returns[name].value)
    const deployed = { entryPoint: returned('entryPoint'), factory: returned('factory'), demoToken: returned('token'),
      ethUsdOracle: returned('oracle') }
    let fromBlock
    for (const { hash } of run.transactions) {
      const receipt = await provider.getTransactionReceipt(hash)
      assert.equal(receipt?.status, 1, `Transaction ${hash} not confirmed`)
      fromBlock = Math.min(fromBlock ?? receipt.blockNumber, receipt.blockNumber)
    }
    assert(fromBlock !== undefined, 'Nothing was broadcast')
    for (const [name, address] of Object.entries(deployed)) {
      assert.notEqual(await provider.getCode(address), '0x', `${name} has no code`)
    }
    assert.equal(deployed.entryPoint, entryPoint)
    await attestEntryPoint(provider)
    const factory = new Contract(deployed.factory, artifact('src/contracts/abi/IWalletFactory.json'), provider)
    assert.equal(await factory.entryPoint(), entryPoint)
    const token = new Contract(deployed.demoToken, artifact('src/contracts/abi/IDemoToken.json'), provider)
    assert.deepEqual([await token.name(), await token.symbol(), await token.decimals(), await token.totalSupply()],
      ['Demo Token', 'TKN', 18n, SUPPLY])
    for (const seed of seeds) assert.equal(await token.balanceOf(seed), SEED)
    assert.equal(await token.balanceOf(deployer), SUPPLY - SEED * BigInt(seeds.length))
    const oracle = new Contract(deployed.ethUsdOracle, [
      'function readPrice() view returns (uint256 price, uint8 decimals, uint256 updatedAt)'
    ], provider)
    const [price, decimals, updatedAt] = await oracle.readPrice()
    assert(price === 2_000n * 10n ** 8n && decimals === 8n && updatedAt > 0n, 'Unexpected simulated ETH/USD quote')

    const addresses = { chainId: '31337', ...deployed, fromBlock: String(fromBlock) }
    console.log(`Attested WalletFactory deployment on ${url}`, addresses)
    return addresses
  } finally {
    provider.destroy()
  }
}

if (/deploy\.mjs$/.test(process.argv[1])) {
  const flags = process.argv.slice(2)
  for (const flag of flags) assert(flag === '--fresh', `Unknown option ${flag}`)
  const fresh = flags.includes('--fresh')
  const url = fresh ? await freshChain() : process.env.RPC_URL ?? 'http://127.0.0.1:8545'
  try {
    const addresses = await deployStack(url)
    if (!fresh) {
      mkdirSync(dirname(manifestPath), { recursive: true })
      const tmp = `${manifestPath}.${process.pid}.tmp`
      writeFileSync(tmp, JSON.stringify(addresses, null, 2) + '\n')
      renameSync(tmp, manifestPath)
      console.log('Wrote', manifestPath)
    }
  } finally {
    stop()
  }
}

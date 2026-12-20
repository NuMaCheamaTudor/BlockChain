// Local deployment: Forge broadcast, attestation of the mined state, then the v1 address manifest.
//   node scripts/deploy.mjs            product WalletFactory on RPC_URL, writes src/contracts/addresses.json
//   node scripts/deploy.mjs --fixture  test-only factory over the Phase 0 probe, writes .work/fixture/addresses.json
//   add --fresh                        own ephemeral Anvil on a free loopback port, discarded at exit, no manifest
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { Contract, getAddress } from 'ethers'
import { binary } from './foundry.mjs'
import { artifact, attestEntryPoint, entryPoint, localChain, port, rpc, start, stop } from './local.mjs'

const SUPPLY = 1_000_000n * 10n ** 18n
const SEED = 10_000n * 10n ** 18n
export const manifestPath = fixture => fixture ? '.work/fixture/addresses.json' : 'src/contracts/addresses.json'

/** Starts a disposable Anvil on a free loopback port. It stops when the process exits. */
export async function freshChain() {
  const url = `http://127.0.0.1:${await port()}`
  await start(binary('anvil'), ['--host', '127.0.0.1', '--port', new URL(url).port,
    '--chain-id', '31337', '--hardfork', 'prague', '--silent'], url)
  return url
}

/** Deploys and attests EntryPoint, factory and DemoToken on url. Returns the v1 manifest object. */
export async function deployStack(url, { fixture }) {
  const factoryName = fixture ? 'Phase0WalletFactory' : 'WalletFactory'
  const provider = await localChain(url)
  try {
    const forge = (args, env = {}) =>
      execFileSync(binary('forge'), [...args, '--root', 'contracts'], { stdio: 'inherit', env: { ...process.env, ...env } })
    forge(['build'])
    if (!existsSync(`contracts/out/${factoryName}.sol/${factoryName}.json`)) {
      throw Error(`${factoryName} is not built. The product factory binds M1's MultiSigAccount, ` +
        'which is not merged yet. Use --fixture for the test-only Phase 0 factory.')
    }

    // Account 0 deploys and keeps the token remainder. Accounts 1-3 are the demo owners.
    const [deployer, ...others] = (await rpc(url, 'eth_accounts')).map(getAddress)
    const seeds = others.slice(0, 3)
    assert(deployer && seeds.length === 3, 'Expected unlocked Anvil development accounts')
    forge(['script', 'contracts/script/Deploy.s.sol:Deploy', '--rpc-url', url, '--broadcast', '--slow',
      '--unlocked', '--sender', deployer], {
      FACTORY_ARTIFACT: `${factoryName}.sol:${factoryName}`, SEED_ACCOUNTS: seeds.join(',')
    })

    // Trust only mined receipts and live reads, not the simulation.
    const run = artifact('contracts/broadcast/Deploy.s.sol/31337/run-latest.json')
    const returned = name => getAddress(run.returns[name].value)
    const deployed = { entryPoint: returned('entryPoint'), factory: returned('factory'), demoToken: returned('token') }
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

    const addresses = { chainId: '31337', ...deployed, fromBlock: String(fromBlock) }
    console.log(`Attested ${factoryName} deployment on ${url}`, addresses)
    return addresses
  } finally {
    provider.destroy()
  }
}

if (/deploy\.mjs$/.test(process.argv[1])) {
  const flags = process.argv.slice(2)
  for (const flag of flags) assert(['--fixture', '--fresh'].includes(flag), `Unknown option ${flag}`)
  const fixture = flags.includes('--fixture')
  const fresh = flags.includes('--fresh')
  const url = fresh ? await freshChain() : process.env.RPC_URL ?? 'http://127.0.0.1:8545'
  const addresses = await deployStack(url, { fixture })
  if (!fresh) {
    const manifest = manifestPath(fixture)
    mkdirSync('.work', { recursive: true })
    mkdirSync(dirname(manifest), { recursive: true })
    writeFileSync('.work/addresses.json.tmp', JSON.stringify(addresses, null, 2) + '\n')
    renameSync('.work/addresses.json.tmp', manifest)
    console.log('Wrote', manifest)
  }
  stop()
}

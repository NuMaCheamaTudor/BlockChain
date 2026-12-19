import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import assert from 'node:assert/strict'
import { Fragment, Interface } from 'ethers'

const out = 'src/contracts/abi'
mkdirSync(out, { recursive: true })
for (const name of ['IMultiSigAccount', 'IWalletFactory', 'IDemoToken', 'EntryPoint']) {
  const path = name === 'EntryPoint'
    ? 'node_modules/@account-abstraction/contracts/artifacts/EntryPoint.json'
    : `contracts/out/${name}.sol/${name}.json`
  const { abi } = JSON.parse(readFileSync(path))
  const parsed = new Interface(abi)
  assert.equal(parsed.fragments.length, abi.length, `Invalid ABI for ${name}`)
  const file = `${out}/${name}.json`
  if (process.argv.includes('--check')) assert.deepEqual(JSON.parse(readFileSync(file)), abi, file)
  else writeFileSync(file, JSON.stringify(abi, null, 2) + '\n')
  console.log(name, abi.length, 'ABI entries')
}

// Built product contracts expose exactly their frozen interface. Constructors are deployment-only.
const surface = name => JSON.parse(readFileSync(`contracts/out/${name}.sol/${name}.json`)).abi
  .filter(fragment => fragment.type !== 'constructor').map(f => Fragment.from(f).format('minimal')).sort()
for (const [name, frozen] of [['DemoToken', 'IDemoToken'], ['WalletFactoryBase', 'IWalletFactory'],
  ['WalletFactory', 'IWalletFactory'], ['MultiSigAccount', 'IMultiSigAccount']]) {
  if (!existsSync(`contracts/out/${name}.sol/${name}.json`)) {
    console.log(name, 'not built yet')
    continue
  }
  assert.deepEqual(surface(name), surface(frozen), `${name} surface differs from ${frozen}`)
  console.log(name, 'surface matches', frozen)
}

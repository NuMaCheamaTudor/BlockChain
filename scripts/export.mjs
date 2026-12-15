import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import assert from 'node:assert/strict'
import { Interface } from 'ethers'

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

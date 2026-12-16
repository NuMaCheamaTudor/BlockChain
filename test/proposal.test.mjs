// Offline checks of the M2 approval codec and proposal file boundary (node --test, no chain needed).
// Untrusted input must be rejected before any network access: ctx.provider is null on purpose.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { TypedDataEncoder, Wallet, concat, toBeHex } from 'ethers'
import { build } from 'vite'
import { addApproval, encodeSignatures, signApproval, verifyApprovals } from '../src/utils/SignatureUtils.js'
import { exportProposal, importProposal, pack } from '../src/utils/UserOperation.js'

const text = readFileSync('docs/proposal.example.json', 'utf8')
const vector = JSON.parse(text)
const hash = vector.userOpHash
// Anvil accounts 1, 2 and 3: the fixture's owners, in their constructor order.
const owners = ['0x70997970C51812dc3A010C7d01b50e0d17dc79C8', '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC',
  '0x90F79bf6EB2c4f870365E785982E1f101E93b906']
const [low, high] = vector.signatures
const ctx = {
  provider: null, bundlerUrl: 'http://127.0.0.1:9', wallet: vector.userOperation.sender,
  deployment: { chainId: '31337', entryPoint: vector.entryPoint, factory: owners[0], demoToken: '0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0', fromBlock: '1' }
}
const code = expected => error => error.code === expected || assert.fail(`${error.code}: ${error.message}`)
const unsigned = { ...vector, signatures: [] }

test('frozen vector: pack reproduces the hash and two owners encode to 130 ascending bytes', () => {
  const domain = { name: 'ERC4337', version: '1', chainId: 31337, verifyingContract: vector.entryPoint }
  const types = { PackedUserOperation: ['address sender', 'uint256 nonce', 'bytes initCode', 'bytes callData',
    'bytes32 accountGasLimits', 'uint256 preVerificationGas', 'bytes32 gasFees', 'bytes paymasterAndData']
    .map(field => ({ type: field.split(' ')[0], name: field.split(' ')[1] })) }
  assert.equal(TypedDataEncoder.hash(domain, types, pack(vector.userOperation)), hash)
  assert.deepEqual(verifyApprovals(hash, vector.signatures, owners, 2), vector.signatures)
  assert.equal(encodeSignatures(vector, owners, 2), concat([low.signature, high.signature]))
})

test('rejects duplicate, descending, outsider, mismatched, non-canonical and excess approvals', async () => {
  const outsider = await signApproval(Wallet.createRandom(), hash)
  const s = BigInt('0x' + low.signature.slice(66, 130))
  const N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n
  const v = low.signature.slice(130) === '1b' ? '1c' : '1b'
  const highS = concat([low.signature.slice(0, 66), toBeHex(N - s, 32), '0x' + v])
  for (const [label, approvals] of [
    ['duplicate', [low, low]], ['descending', [high, low]], ['outsider', [outsider]],
    ['claimed signer differs', [{ signer: high.signer, signature: low.signature }]],
    // ethers reads v 0/1 as 27/28 and recovers the same signer, while the contract rejects them.
    ['v 0 that ethers would accept', [{ ...high, signature: high.signature.slice(0, 130) + '00' }]],
    ['v 1 that ethers would accept', [{ ...low, signature: low.signature.slice(0, 130) + '01' }]],
    ['high s', [{ ...low, signature: highS }]], ['truncated', [{ ...low, signature: low.signature.slice(0, -2) }]],
    ['uppercase hex', [{ ...low, signature: low.signature.toUpperCase().replace('0X', '0x') }]],
    ['extra key', [{ ...low, note: 'x' }]], ['over threshold', [low, high, outsider]]
  ]) assert.throws(() => verifyApprovals(hash, approvals, owners, 2), code('INVALID_SIGNATURE'), label)
})

test('addApproval sorts, never double counts and never mutates', async () => {
  const one = addApproval(unsigned, high, owners, 2)
  assert.deepEqual(one.signatures, [high])
  assert.throws(() => addApproval(one, high, owners, 2), code('INVALID_SIGNATURE'))
  const outsider = await signApproval(Wallet.createRandom(), hash)
  assert.throws(() => addApproval(one, outsider, owners, 2), code('INVALID_SIGNATURE'))
  const otherHash = '0x' + 'ab'.repeat(32)
  assert.throws(() => addApproval({ ...one, userOpHash: otherHash }, low, owners, 2), code('INVALID_SIGNATURE'))
  assert.throws(() => encodeSignatures(one, owners, 2), code('INSUFFICIENT_SIGNATURES'))
  const both = addApproval(one, low, owners, 2)
  assert.deepEqual(both.signatures, [low, high], 'ascending by address regardless of arrival order')
  assert.deepEqual(one.signatures, [high], 'input unchanged')
  assert.throws(() => addApproval(both, low, owners, 2), code('INVALID_SIGNATURE'))
})

test('export is canonical: the frozen file round-trips byte for byte', () => {
  assert.equal(exportProposal(JSON.parse(text)), text)
  const reordered = Object.fromEntries(Object.entries(vector).reverse())
  assert.equal(exportProposal(reordered), text)
  assert.throws(() => exportProposal({ ...vector, extra: 1 }), code('INVALID_PROPOSAL'))
})

test('import rejects malformed, altered or foreign proposals before any RPC', async () => {
  const op = vector.userOperation
  const edit = change => JSON.stringify(change(structuredClone(vector)))
  const cases = [
    ['oversized', text + ' '.repeat(64 * 1024), 'INVALID_PROPOSAL'],
    ['not JSON', text.slice(0, -3), 'INVALID_PROPOSAL'],
    ['duplicate key', text.replace('"nonce": "0x0",', '"nonce": "0x0",\n    "nonce": "0x0",'), 'INVALID_PROPOSAL'],
    ['unknown key', edit(p => ({ ...p, comment: 'hi' })), 'INVALID_PROPOSAL'],
    ['missing key', edit(p => { delete p.userOperation.callGasLimit; return p }), 'INVALID_PROPOSAL'],
    ['string schemaVersion', edit(p => ({ ...p, schemaVersion: '1' })), 'INVALID_PROPOSAL'],
    ['lowercase address', edit(p => ({ ...p, userOperation: { ...op, sender: op.sender.toLowerCase() } })), 'INVALID_PROPOSAL'],
    ['non-minimal quantity', edit(p => ({ ...p, userOperation: { ...op, nonce: '0x00' } })), 'INVALID_PROPOSAL'],
    ['gas above 2^120-1', edit(p => ({ ...p, userOperation: { ...op, callGasLimit: '0x1' + '0'.repeat(30) } })), 'INVALID_PROPOSAL'],
    ['tip above cap', edit(p => ({ ...p, userOperation: { ...op, maxPriorityFeePerGas: '0xb2d05e01' } })), 'INVALID_PROPOSAL'],
    ['nonzero nonce key', edit(p => ({ ...p, userOperation: { ...op, nonce: '0x10000000000000000' } })), 'INVALID_PROPOSAL'],
    ['fee changed after signing', edit(p => ({ ...p, userOperation: { ...op, maxFeePerGas: '0xb2d05e01' } })), 'INVALID_PROPOSAL'],
    ['recipient changed after signing', edit(p => ({ ...p, userOperation: { ...op, callData: op.callData.replace('9965507d', '9965507e') } })), 'INVALID_PROPOSAL'],
    ['arbitrary call', edit(p => ({ ...p, userOperation: { ...op, callData: '0xdeadbeef' } })), 'INVALID_PROPOSAL'],
    ['other chain', edit(p => ({ ...p, chainId: '1' })), 'DOMAIN'],
    ['other wallet', edit(p => ({ ...p, userOperation: { ...op, sender: owners[2] } })), 'DOMAIN']
  ]
  for (const [label, input, expected] of cases) await assert.rejects(importProposal(ctx, input), code(expected), label)
})

test('browser modules bundle with Vite and use no Node built-ins', async () => {
  for (const file of ['src/utils/UserOperation.js', 'src/utils/SignatureUtils.js']) {
    const imports = [...readFileSync(file, 'utf8').matchAll(/^import .* from '([^']+)'/gm)].map(m => m[1])
    assert(imports.every(spec => spec === 'ethers' || spec.startsWith('./') || spec.startsWith('../contracts/abi/')), file)
  }
  const [output] = await build({
    logLevel: 'silent', configFile: false,
    build: { write: false, lib: { entry: ['src/utils/UserOperation.js', 'src/utils/SignatureUtils.js'], formats: ['es'] } }
  })
  const code = output.output.map(chunk => chunk.code ?? '').join('\n')
  assert(code.includes('eth_sendUserOperation') && !/from ['"]node:/.test(code))
})

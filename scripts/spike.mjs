import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'
import { personalSign, recoverPersonalSignature } from '@metamask/eth-sig-util'
import {
  BrowserProvider, ContractFactory, Interface, TypedDataEncoder, Wallet, concat, getAddress,
  getBytes, hashMessage, parseEther, solidityPacked, toQuantity, verifyMessage
} from 'ethers'
import { artifact, entryPoint, local, rpc } from './local.mjs'

const accountABI = new Interface(artifact('src/contracts/abi/IMultiSigAccount.json'))
const pair = (high, low) => solidityPacked(['uint128', 'uint128'], [high, low])

function pack(op, signature = '0x') {
  return {
    sender: op.sender, nonce: op.nonce, initCode: '0x', callData: op.callData,
    accountGasLimits: pair(op.verificationGasLimit, op.callGasLimit),
    preVerificationGas: op.preVerificationGas,
    gasFees: pair(op.maxPriorityFeePerGas, op.maxFeePerGas),
    paymasterAndData: '0x', signature
  }
}

function independentHash(op) {
  const fields = ['address sender', 'uint256 nonce', 'bytes initCode', 'bytes callData',
    'bytes32 accountGasLimits', 'uint256 preVerificationGas', 'bytes32 gasFees', 'bytes paymasterAndData']
  const PackedUserOperation = fields.map(field => {
    const [type, name] = field.split(' ')
    return { type, name }
  })
  return TypedDataEncoder.hash({
    name: 'ERC4337', version: '1', chainId: 31337, verifyingContract: entryPoint
  }, { PackedUserOperation }, pack(op))
}

await local(async ({ url, provider, admin, owners, recipient, ep, alto }) => {
  const probe = artifact('contracts/out/Phase0Account.sol/Phase0Account.json')
  const account = await new ContractFactory(probe.abi, probe.bytecode.object, admin)
    .deploy(owners.map(o => o.address), 2, entryPoint)
  await account.waitForDeployment()
  const sender = account.target
  assert.deepEqual([...await account.getOwners()], owners.map(o => o.address))
  assert.equal(await account.threshold(), 2n)
  assert.equal(await account.entryPoint(), entryPoint)
  const amount = parseEther('0.01')
  await (await admin.sendTransaction({ to: sender, value: amount * 3n })).wait()
  await (await ep.depositTo(sender, { value: parseEther('1') })).wait()
  const before = await provider.getBalance(recipient.address)
  const nonce = await ep.getNonce(sender, 0)
  assert.equal(nonce, 0n)
  const callData = accountABI.encodeFunctionData('execute', [recipient.address, amount, '0x'])
  const op = {
    sender, nonce: toQuantity(nonce), callData,
    callGasLimit: toQuantity(100000), verificationGasLimit: toQuantity(200000),
    preVerificationGas: toQuantity(100000),
    maxFeePerGas: toQuantity(3000000000n), maxPriorityFeePerGas: toQuantity(1000000000n)
  }
  // Estimate with placeholder bytes. Fixed local ceilings keep the reference vector stable.
  const estimate = await alto('eth_estimateUserOperationGas',
    { ...op, signature: '0x' + 'ff'.repeat(130) }, entryPoint)
  for (const key of ['callGasLimit', 'verificationGasLimit', 'preVerificationGas']) {
    assert(BigInt(estimate[key]) > 0n && BigInt(estimate[key]) <= BigInt(op[key]), key)
  }
  console.log('Alto estimate', estimate)
  const hash = await ep.getUserOpHash(pack(op))
  assert.equal(independentHash(op), hash)

  // EIP-1193 transport backed exclusively by this run's unlocked Anvil accounts.
  const browser = new BrowserProvider({ request: async ({ method, params }) => {
    if (method === 'personal_sign') assert.equal(params[0], hash)
    return rpc(url, method, params)
  } })
  async function sign({ address }) {
    const signer = await browser.getSigner(address)
    const signature = await signer.signMessage(getBytes(hash))
    assert.equal(verifyMessage(getBytes(hash), signature), address)
    assert.equal(getAddress(recoverPersonalSignature({ data: hash, signature })), address)
    return { signer: address, signature }
  }
  const order = (a, b) => BigInt(a.signer) < BigInt(b.signer) ? -1 : 1
  const signatures = [await sign(owners[0]), await sign(owners[1])].sort(order)
  // A genuine MetaMask-format signature must still fail membership checks.
  const outsider = Wallet.createRandom()
  const stranger = {
    signer: outsider.address,
    signature: personalSign({ privateKey: Buffer.from(getBytes(outsider.privateKey)), data: hash })
  }
  assert.equal(verifyMessage(getBytes(hash), stranger.signature), stranger.signer)
  browser.destroy()
  const encode = list => concat(list.map(s => s.signature))
  const signature = encode(signatures)
  const [first, second] = signatures
  const proposal = { schemaVersion: 1, chainId: '31337', entryPoint, userOperation: op, userOpHash: hash, signatures }
  console.log('JS = EntryPoint', hash, 'EIP-191', hashMessage(getBytes(hash)))

  async function rejected(label, packed, reason) {
    await assert.rejects(ep.handleOps.staticCall([packed], admin.address), err =>
      err.revert?.name === 'FailedOp' && err.revert.args[1] === reason)
    console.log(label, reason)
  }
  for (const [label, invalid] of [
    ['insufficient', first.signature], ['duplicate', encode([first, first])],
    ['outsider', encode([first, stranger].sort(order))], ['descending', encode([second, first])],
    ['truncated', signature.slice(0, -2)]
  ]) await rejected(label, pack(op, invalid), 'AA24 signature error')
  await rejected('changed fee', pack({ ...op, maxFeePerGas: toQuantity(3000000001n) }, signature),
    'AA24 signature error')
  const validation = accountABI.encodeFunctionData('validateUserOp', [pack(op, signature), hash, 0])
  for (const data of [callData, validation]) {
    await assert.rejects(owners[0].call({ to: sender, data }),
      err => err.data === accountABI.getError('OnlyEntryPoint').selector)
  }
  console.log('direct owner execution and validation blocked')

  await assert.rejects(alto('eth_sendUserOperation', { ...op, signature: first.signature }, entryPoint),
    /Invalid UserOp signature|AA24 signature error/)
  assert.equal(await ep.getNonce(sender, 0), nonce)
  assert.equal(await provider.getBalance(recipient.address), before)
  console.log('Alto rejected a single approval, funds and nonce unchanged')
  assert.equal(await alto('eth_sendUserOperation', { ...op, signature }, entryPoint), hash)
  let result
  for (let i = 0; i < 80 && !result; ++i) {
    await sleep(250)
    result = await alto('eth_getUserOperationReceipt', hash)
  }
  assert(result, 'No UserOperation receipt within 20 seconds')
  assert.equal(result.success, true)
  assert.equal(result.userOpHash, hash)
  assert.equal(getAddress(result.sender), sender)
  const receipt = await provider.getTransactionReceipt(result.receipt.transactionHash)
  assert.equal(receipt.status, 1)
  assert.equal(receipt.to, entryPoint)
  const event = receipt.logs.filter(l => l.address === entryPoint)
    .map(l => ep.interface.parseLog(l)).find(e => e?.name === 'UserOperationEvent' && e.args.userOpHash === hash)
  assert(event?.args.success && event.args.sender === sender && event.args.nonce === nonce)
  const executed = receipt.logs.filter(l => l.address === sender)
    .map(l => accountABI.parseLog(l)).find(e => e?.name === 'Executed')
  assert(executed?.args.target === recipient.address && executed.args.value === amount && executed.args.data === '0x')
  assert.equal(parseEther('1') - await ep.balanceOf(sender), event.args.actualGasCost)
  assert.equal(await provider.getBalance(recipient.address) - before, amount)
  assert.equal(await ep.getNonce(sender, 0), nonce + 1n)
  console.log('2-of-3 executed', receipt.hash, 'wei', amount, 'gas', event.args.actualGasUsed)
  await rejected('replay', pack(op, signature), 'AA25 invalid account nonce')
  if (process.argv.includes('--write-vector')) {
    writeFileSync('docs/proposal.example.json', JSON.stringify(proposal, null, 2) + '\n')
  } else assert.deepEqual(proposal, artifact('docs/proposal.example.json'), 'Frozen vector drift')
})

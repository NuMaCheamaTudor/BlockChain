// Minimal end-to-end proof of the local ERC-4337 stack, not the Phase 1.3 client modules:
// factory wallet, bundler fee and gas estimate, prefund, owner approvals, eth_sendUserOperation,
// receipt, on-chain effects and rejections at the bundler.
//   node scripts/e2e.mjs --fixture          against npm run chain, npm run deploy -- --fixture, npm run bundler
//   node scripts/e2e.mjs --fresh --fixture  disposable chain and bundler on free loopback ports (npm run check)
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'
import { Contract, Interface, concat, getAddress, getBytes, parseEther, solidityPacked, toQuantity } from 'ethers'
import { deployStack, freshChain, manifestPath } from './deploy.mjs'
import {
  artifact, assertBundler, attestEntryPoint, entryPoint, localChain, port, reference, rpc, startAlto, stop
} from './local.mjs'

const flags = process.argv.slice(2)
for (const flag of flags) assert(['--fixture', '--fresh'].includes(flag), `Unknown option ${flag}`)
const fixture = flags.includes('--fixture')
const fresh = flags.includes('--fresh')
// v1 local floors for 2-of-3 and the 125% headroom rule.
const FLOOR = { callGasLimit: 100000n, verificationGasLimit: 200000n, preVerificationGas: 100000n }
const withHeadroom = (estimate, floor) => {
  const scaled = (BigInt(estimate) * 125n + 99n) / 100n
  return scaled > floor ? scaled : floor
}
const pair = (high, low) => solidityPacked(['uint128', 'uint128'], [high, low])
const pack = (op, signature = '0x') => ({
  sender: op.sender, nonce: op.nonce, initCode: '0x', callData: op.callData,
  accountGasLimits: pair(op.verificationGasLimit, op.callGasLimit), preVerificationGas: op.preVerificationGas,
  gasFees: pair(op.maxPriorityFeePerGas, op.maxFeePerGas), paymasterAndData: '0x', signature
})

let url, bundler, addresses
if (fresh) {
  url = await freshChain()
  addresses = await deployStack(url, { fixture })
  const chain = await localChain(url)
  ;({ bundler } = await startAlto({ url, admin: (await chain.listAccounts())[0], port: await port() }))
  chain.destroy()
} else {
  url = process.env.RPC_URL ?? 'http://127.0.0.1:8545'
  bundler = process.env.BUNDLER_URL ?? 'http://127.0.0.1:4337'
  const path = manifestPath(fixture)
  if (!existsSync(path)) throw Error(`No manifest at ${path}. Run npm run deploy${fixture ? ' -- --fixture' : ''}.`)
  addresses = artifact(path)
}
const provider = await localChain(url)
try {
  await attestEntryPoint(provider)
  await assertBundler(bundler)
  if (await provider.getCode(addresses.factory) === '0x') throw Error('Manifest is stale. Run npm run deploy again.')
  const alto = (method, ...params) => rpc(bundler, method, params)
  const [admin, a, b, c, creator, recipient] = await provider.listAccounts()
  const accountABI = new Interface(artifact('src/contracts/abi/IMultiSigAccount.json'))
  const ep = new Contract(entryPoint, reference.abi, admin)
  const factory = new Contract(addresses.factory, artifact('src/contracts/abi/IWalletFactory.json'), creator)

  // A new 2-of-3 wallet, located through the factory log in the mined receipt.
  const created = await (await factory.createAccount([a.address, b.address, c.address], 2)).wait()
  const event = created.logs.filter(log => log.address === factory.target)
    .map(log => factory.interface.parseLog(log)).find(e => e?.name === 'AccountCreated')
  assert(event && event.args.creator === creator.address && event.args.threshold === 2n)
  const sender = event.args.account
  const wallet = new Contract(sender, accountABI, provider)
  assert.equal(await wallet.entryPoint(), entryPoint)
  assert.equal(await wallet.threshold(), 2n)
  const amount = parseEther('0.01')
  await (await admin.sendTransaction({ to: sender, value: amount * 3n })).wait()
  console.log('Wallet', sender, 'created in', created.hash, 'and funded with', amount * 3n, 'wei')

  // Unsigned operation, bundler fee quote and an estimate with placeholder approvals.
  const nonce = await ep.getNonce(sender, 0)
  assert.equal(nonce, 0n)
  const { standard } = await alto('pimlico_getUserOperationGasPrice')
  const op = {
    sender, nonce: toQuantity(nonce), callData: accountABI.encodeFunctionData('execute', [recipient.address, amount, '0x']),
    callGasLimit: toQuantity(FLOOR.callGasLimit), verificationGasLimit: toQuantity(FLOOR.verificationGasLimit),
    preVerificationGas: toQuantity(FLOOR.preVerificationGas),
    maxFeePerGas: toQuantity(BigInt(standard.maxFeePerGas)), maxPriorityFeePerGas: toQuantity(BigInt(standard.maxPriorityFeePerGas))
  }
  const cost = () => (BigInt(op.callGasLimit) + BigInt(op.verificationGasLimit) + BigInt(op.preVerificationGas)) *
    BigInt(op.maxFeePerGas)
  const estimateGas = () =>
    alto('eth_estimateUserOperationGas', { ...op, signature: '0x' + 'ff'.repeat(65 * 2) }, entryPoint)

  // Prefund boundary: the account pays nothing during validation, so the bundler refuses an empty deposit.
  assert.equal(await ep.balanceOf(sender), 0n)
  await assert.rejects(estimateGas(), /AA21/)
  console.log('Bundler rejected the operation without EntryPoint deposit: AA21')
  await (await ep.depositTo(sender, { value: cost() })).wait()
  const estimate = await estimateGas()
  for (const key of Object.keys(FLOOR)) op[key] = toQuantity(withHeadroom(estimate[key], FLOOR[key]))
  const maxCost = cost()
  const deposited = await ep.balanceOf(sender)
  if (deposited < maxCost) await (await ep.depositTo(sender, { value: maxCost - deposited })).wait()
  const deposit = await ep.balanceOf(sender)
  assert(deposit >= maxCost)
  const hash = await ep.getUserOpHash(pack(op))
  console.log('Estimate', estimate, 'signed limits', op, 'max cost', maxCost, 'deposit', deposit, 'hash', hash)

  // Owners 1 and 2 approve the 32-byte hash with personal_sign. Approvals ascend by address.
  const approve = async signer => ({ signer: signer.address, signature: await signer.signMessage(getBytes(hash)) })
  const approvals = [await approve(a), await approve(b)].sort((x, y) => BigInt(x.signer) < BigInt(y.signer) ? -1 : 1)
  const both = concat(approvals.map(x => x.signature))
  const send = signature => alto('eth_sendUserOperation', { ...op, signature }, entryPoint)
  const unchanged = async (label, recipientBefore) => {
    assert.equal(await ep.getNonce(sender, 0), nonce, `${label}: nonce moved`)
    assert.equal(await provider.getBalance(recipient.address), recipientBefore, `${label}: recipient balance moved`)
  }
  const recipientBefore = await provider.getBalance(recipient.address)


  // One approval is below the threshold.
  await assert.rejects(send(approvals[0].signature), /AA24|Invalid UserOp signature/)
  await unchanged('one approval', recipientBefore)
  console.log('Bundler rejected a single approval: AA24, nonce and recipient unchanged')

  const walletBefore = await provider.getBalance(sender)
  assert.equal(await send(both), hash)
  let result
  for (let i = 0; i < 80 && !result; ++i) {
    await sleep(250)
    result = await alto('eth_getUserOperationReceipt', hash)
  }
  assert(result, 'No UserOperation receipt within 20 seconds')
  assert(result.success && result.userOpHash === hash && getAddress(result.sender) === sender)
  const receipt = await provider.getTransactionReceipt(result.receipt.transactionHash)
  assert.equal(receipt.status, 1)
  assert.equal(receipt.to, entryPoint)
  const opEvent = receipt.logs.filter(l => l.address === entryPoint).map(l => ep.interface.parseLog(l))
    .find(e => e?.name === 'UserOperationEvent' && e.args.userOpHash === hash)
  assert(opEvent?.args.success && opEvent.args.sender === sender && opEvent.args.nonce === nonce)
  const executed = receipt.logs.filter(l => l.address === sender).map(l => accountABI.parseLog(l))
    .find(e => e?.name === 'Executed')
  assert(executed?.args.target === recipient.address && executed.args.value === amount)
  assert.equal(await provider.getBalance(recipient.address) - recipientBefore, amount)
  assert.equal(walletBefore - await provider.getBalance(sender), amount)
  assert.equal(await ep.getNonce(sender, 0), nonce + 1n)
  assert.equal(await ep.balanceOf(sender), deposit - opEvent.args.actualGasCost)
  assert(opEvent.args.actualGasCost <= maxCost)
  console.log('UserOperation', hash, 'executed in transaction', receipt.hash, 'block', receipt.blockNumber,
    'recipient +', amount, 'wei, nonce 0 -> 1, actualGasUsed', opEvent.args.actualGasUsed,
    'actualGasCost', opEvent.args.actualGasCost, 'of max', maxCost)

  // Restore the full prefund so the replay can fail only on the consumed nonce.
  await (await ep.depositTo(sender, { value: maxCost - await ep.balanceOf(sender) })).wait()
  await assert.rejects(send(both), /AA25/)
  assert.equal(await ep.getNonce(sender, 0), nonce + 1n)
  console.log('Bundler rejected the funded replay: AA25')
} finally {
  provider.destroy()
  stop()
}

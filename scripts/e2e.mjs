// End-to-end proof of the M2 client modules on the local ERC-4337 stack. Two independent owner contexts
// exchange a proposal file, then the second submits through the real Alto bundler.
// Signers are ethers BrowserProviders over an EIP-1193 bridge to Anvil's unlocked test accounts: the
// same personal_sign path MetaMask serves, but not MetaMask itself.
//   node scripts/e2e.mjs --fixture          against npm run chain, npm run deploy -- --fixture, npm run bundler
//   node scripts/e2e.mjs --fresh --fixture  disposable chain and bundler on free loopback ports (npm run check)
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'
import { BrowserProvider, Contract, Interface, parseEther, parseUnits } from 'ethers'
import { deployStack, freshChain, manifestPath } from './deploy.mjs'
import { artifact, assertBundler, attestEntryPoint, entryPoint, localChain, port, reference, rpc, startAlto, stop } from './local.mjs'
import { addApproval, signApproval } from '../src/utils/SignatureUtils.js'
import { exportProposal, importProposal, inspect, pack, prepare, quote, receipt, submit } from '../src/utils/UserOperation.js'

const flags = process.argv.slice(2)
for (const flag of flags) assert(['--fixture', '--fresh'].includes(flag), `Unknown option ${flag}`)
const fixture = flags.includes('--fixture')
const fresh = flags.includes('--fresh')

let url, bundlerUrl, deployment
if (fresh) {
  url = await freshChain()
  deployment = await deployStack(url, { fixture })
  const chain = await localChain(url)
  ;({ bundler: bundlerUrl } = await startAlto({ url, admin: (await chain.listAccounts())[0], port: await port() }))
  chain.destroy()
} else {
  url = process.env.RPC_URL ?? 'http://127.0.0.1:8545'
  bundlerUrl = process.env.BUNDLER_URL ?? 'http://127.0.0.1:4337'
  const path = manifestPath(fixture)
  if (!existsSync(path)) throw Error(`No manifest at ${path}. Run npm run deploy${fixture ? ' -- --fixture' : ''}.`)
  deployment = artifact(path)
}

const provider = await localChain(url)
// One BrowserProvider per owner, as each owner's own browser and wallet would be.
const browser = () => new BrowserProvider({ request: ({ method, params }) => rpc(url, method, params ?? []) }, 31337)
const rejectsWith = async (promise, code, label) => {
  await assert.rejects(promise, error => error.code === code || assert.fail(`${label}: ${error.code} ${error.message}`))
  console.log(`  rejected ${label}: ${code}`)
}
const throwsWith = (fn, code, label) => rejectsWith(Promise.resolve().then(fn), code, label)
try {
  await attestEntryPoint(provider)
  await assertBundler(bundlerUrl)
  if (await provider.getCode(deployment.factory) === '0x') throw Error('Manifest is stale. Run npm run deploy again.')
  const [admin, a, b, c, creator, recipient, outsider] = await provider.listAccounts()
  const ownerA = browser()
  const ownerB = browser()
  const ep = new Contract(entryPoint, reference.abi, admin)
  const factoryABI = new Interface(artifact('src/contracts/abi/IWalletFactory.json'))

  // 1. A 2-of-3 wallet from the factory, found through the mined log and owner discovery.
  const factory = new Contract(deployment.factory, factoryABI, await ownerA.getSigner(creator.address))
  const created = await (await factory.createAccount([a.address, b.address, c.address], 2)).wait()
  const wallet = created.logs.filter(log => log.address === factory.target).map(log => factoryABI.parseLog(log))
    .find(event => event?.name === 'AccountCreated').args.account
  assert((await factory.getAccountsByOwner(b.address)).includes(wallet))
  const amount = parseEther('0.01')
  await (await admin.sendTransaction({ to: wallet, value: amount * 3n })).wait()
  console.log(`1. Wallet ${wallet} (owners 1-3, threshold 2) created in ${created.hash}, funded 0.03 ETH`)

  const ctxA = { provider: ownerA, bundlerUrl, deployment, wallet }
  const ctxB = { provider: ownerB, bundlerUrl, deployment, wallet }
  const transfer = { asset: 'ETH', recipient: recipient.address, amount }

  // 2-3. Owner A quotes. The first attempt reports the deposit estimation needs.
  let required
  await assert.rejects(quote(ctxA, transfer), error => error.code === 'INSUFFICIENT_FUNDS' && (required = error.required) > 0n)
  await (await ep.depositTo(wallet, { value: required })).wait()
  const offer = await quote(ctxA, transfer)
  const gas = values => `call ${values.callGasLimit}, verification ${values.verificationGasLimit}, ` +
    `preVerification ${values.preVerificationGas}`
  console.log(`2. Quote: estimate ${gas(offer.estimate)}; recommended ${gas(offer.recommended)}; ` +
    `maxFee ${offer.fees.maxFeePerGas}, tip ${offer.fees.maxPriorityFeePerGas}; estimated ${offer.estimatedCost} wei, ` +
    `max ${offer.maxCost} wei, deposit ${offer.deposit} wei`)
  assert(offer.estimatedCost <= offer.maxCost && offer.deposit === required)
  // Owner A raises the call limit before anyone signs. Lower than recommended is refused.
  const callGasLimit = offer.recommended.callGasLimit + 50000n
  await rejectsWith(prepare(ctxA, transfer, { callGasLimit: offer.recommended.callGasLimit - 1n }), 'ESTIMATION',
    'call limit below the recommendation')
  const proposal = await prepare(ctxA, transfer, { callGasLimit })
  const view = await inspect(ctxA, proposal)
  assert.equal(BigInt(proposal.userOperation.callGasLimit), callGasLimit)
  assert.equal(BigInt(proposal.userOperation.verificationGasLimit), offer.recommended.verificationGasLimit)
  assert.equal(BigInt(proposal.userOperation.preVerificationGas), offer.recommended.preVerificationGas)
  assert(view.maxCost > view.deposit, 'the raised limit should exceed the estimation deposit')
  console.log(`3. Proposal ${proposal.userOpHash} with call limit ${callGasLimit}: max cost ${view.maxCost} wei ` +
    `> deposit ${view.deposit} wei`)

  // 4-5. Owner A approves and exports the partially signed file.
  const approvalA = await signApproval(await ownerA.getSigner(a.address), proposal.userOpHash)
  const partial = addApproval(proposal, approvalA, view.owners, view.threshold)
  const partialText = exportProposal(partial)
  console.log(`4-5. Owner ${approvalA.signer} approved; exported ${partialText.length} bytes with 1 of 2 approvals`)
  await throwsWith(() => addApproval(partial, approvalA, view.owners, view.threshold), 'INVALID_SIGNATURE', 'duplicate approval')
  assert.equal(partial.signatures.length, 1)
  const stranger = await signApproval(await ownerA.getSigner(outsider.address), proposal.userOpHash)
  await throwsWith(() => addApproval(partial, stranger, view.owners, view.threshold), 'INVALID_SIGNATURE', 'non-owner approval')
  await rejectsWith(submit(ctxA, partial), 'INSUFFICIENT_SIGNATURES', 'submission below threshold')

  // 6-7. Owner B imports the file independently, re-inspects and adds the second approval.
  const imported = await importProposal(ctxB, partialText)
  const seen = await inspect(ctxB, imported)
  assert.deepEqual(seen.transfer, transfer)
  const approvalB = await signApproval(await ownerB.getSigner(b.address), imported.userOpHash)
  const complete = addApproval(imported, approvalB, seen.owners, seen.threshold)
  const completeText = exportProposal(complete)
  console.log(`6-7. Owner ${approvalB.signer} imported, saw ${seen.transfer.amount} wei to ${seen.transfer.recipient}, approved: 2 of 2`)

  // An attacker raises the fee and recomputes the hash: the approvals no longer authorize it.
  const altered = structuredClone(complete)
  altered.userOperation.maxFeePerGas = '0x' + (BigInt(altered.userOperation.maxFeePerGas) + 1n).toString(16)
  altered.userOpHash = await ep.getUserOpHash(pack(altered.userOperation))
  await rejectsWith(importProposal(ctxB, JSON.stringify(altered)), 'INVALID_SIGNATURE', 'modified operation with recomputed hash')
  assert.equal(await receipt(ctxB, '0x' + '00'.repeat(32)), null)

  // 8-10. Submission is refused until the deposit covers the maximum cost, then goes through Alto.
  await rejectsWith(submit(ctxB, complete), 'INSUFFICIENT_FUNDS', 'submission with deposit below the maximum cost')
  await (await ep.depositTo(wallet, { value: view.maxCost - view.deposit })).wait()
  const recipientBefore = await provider.getBalance(recipient.address)
  const walletBefore = await provider.getBalance(wallet)
  const depositBefore = await ep.balanceOf(wallet)
  const hash = await submit(ctxB, await importProposal(ctxB, completeText))
  let result = null
  for (let i = 0; i < 80 && result === null; ++i) {
    await sleep(250)
    result = await receipt(ctxB, hash)
  }
  assert(result, 'No receipt within 20 seconds')
  assert.equal(result.status, 'success', result.reason)
  assert.equal(await provider.getBalance(recipient.address) - recipientBefore, amount)
  assert.equal(walletBefore - await provider.getBalance(wallet), amount)
  assert.equal(await ep.getNonce(wallet, 0), 1n)
  assert.equal(depositBefore - await ep.balanceOf(wallet), result.actualGasCost)
  // The charge is gas used at the effective price, min(maxFee, baseFee + tip), within the reserved maximum.
  const block = await provider.getBlock((await provider.getTransactionReceipt(result.txHash)).blockNumber)
  const op = complete.userOperation
  const tipped = block.baseFeePerGas + BigInt(op.maxPriorityFeePerGas)
  const price = tipped < BigInt(op.maxFeePerGas) ? tipped : BigInt(op.maxFeePerGas)
  assert.equal(result.actualGasCost, result.actualGasUsed * price)
  assert(result.actualGasCost <= view.maxCost)
  console.log(`  gas: estimated ${offer.estimatedCost} wei, reserved ${view.maxCost} wei, charged ${result.actualGasCost} wei ` +
    `(${result.actualGasUsed} gas × ${price} wei)`)
  console.log(`8-10. UserOperation ${hash} succeeded in ${result.txHash}: recipient +${amount} wei, nonce 0 -> 1, ` +
    `actualGasUsed ${result.actualGasUsed}, actualGasCost ${result.actualGasCost} wei`)

  // The executed file is now stale for every owner.
  await rejectsWith(importProposal(ctxA, completeText), 'STALE_NONCE', 'import of the executed proposal')
  await rejectsWith(submit(ctxA, complete), 'STALE_NONCE', 'resubmission of the executed proposal')

  // DemoToken encoding reaches the account. The Phase 0 probe is ETH-only and must refuse it.
  if (fixture) {
    const tokenABI = artifact('src/contracts/abi/IDemoToken.json')
    const token = new Contract(deployment.demoToken, tokenABI, await ownerA.getSigner(a.address))
    await (await token.transfer(wallet, parseUnits('5', 18))).wait()
    await (await ep.depositTo(wallet, { value: parseEther('0.001') })).wait()
    await assert.rejects(prepare(ctxA, { asset: 'TKN', recipient: recipient.address, amount: parseUnits('1', 18) }),
      error => error.code === 'ESTIMATION' && /InvalidCall/.test(error.message) || assert.fail(error.message))
    console.log('  fixture refused the TKN call shape during estimation: ESTIMATION InvalidCall() (ETH-only probe)')
  }
} finally {
  provider.destroy()
  stop()
}

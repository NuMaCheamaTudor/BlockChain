// M2 · ERC-4337 v0.8 UserOperation client for the multisig wallet (integration contract v1).
// Browser-safe: ethers, fetch and TextEncoder only. ctx = { provider, bundlerUrl, deployment, wallet }:
// an ethers Provider (BrowserProvider in the app), the bundler endpoint, the v1 address manifest and the
// selected smart wallet. Errors carry code DOMAIN, INVALID_PROPOSAL, STALE_NONCE, NONCE_AHEAD, INVALID_SIGNATURE,
// INSUFFICIENT_SIGNATURES, INSUFFICIENT_FUNDS, ESTIMATION, BUNDLER or RPC, and the original cause.
import { Contract, Interface, TypedDataEncoder, getAddress, solidityPacked, toQuantity } from 'ethers'
import accountAbi from '../contracts/abi/IMultiSigAccount.json' with { type: 'json' }
import entryPointAbi from '../contracts/abi/EntryPoint.json' with { type: 'json' }
import tokenAbi from '../contracts/abi/IDemoToken.json' with { type: 'json' }
import { encodeSignatures, verifyApprovals } from './SignatureUtils.js'

const ENTRY_POINT = '0x4337084D9E255Ff0702461CF8895CE9E3b5Ff108'
const CHAIN_ID = 31337n
export const MAX_PROPOSAL_BYTES = 64 * 1024
const MAX_UINT120 = (1n << 120n) - 1n
const GAS_KEYS = ['callGasLimit', 'verificationGasLimit', 'preVerificationGas']
const FEE_KEYS = ['maxFeePerGas', 'maxPriorityFeePerGas']
const OP_KEYS = ['sender', 'nonce', 'callData', ...GAS_KEYS, ...FEE_KEYS]
const PROPOSAL_KEYS = ['schemaVersion', 'chainId', 'entryPoint', 'userOperation', 'userOpHash', 'signatures']
const QUANTITY = /^0x(0|[1-9a-f][0-9a-f]*)$/
const HEX_BYTES = /^0x([0-9a-f]{2})*$/
const BYTES32 = /^0x[0-9a-f]{64}$/
const account = new Interface(accountAbi)
const entryPoint = new Interface(entryPointAbi)
const token = new Interface(tokenAbi)
const standardErrors = new Interface(['error Error(string)', 'error Panic(uint256)'])
const PACKED_USER_OPERATION = {
  PackedUserOperation: [
    { name: 'sender', type: 'address' }, { name: 'nonce', type: 'uint256' }, { name: 'initCode', type: 'bytes' },
    { name: 'callData', type: 'bytes' }, { name: 'accountGasLimits', type: 'bytes32' },
    { name: 'preVerificationGas', type: 'uint256' }, { name: 'gasFees', type: 'bytes32' },
    { name: 'paymasterAndData', type: 'bytes' }
  ]
}

// Local floors from v1, scaled for full ECDSA recovery of each approval beyond the 2-of-3 baseline.
const floors = threshold => ({
  callGasLimit: 100000n, verificationGasLimit: 100000n + 50000n * BigInt(threshold), preVerificationGas: 100000n
})

function fail(code, message, cause, details) {
  return Object.assign(new Error(message, cause === undefined ? undefined : { cause }), { code }, details)
}

const CODES = new Set(['DOMAIN', 'INVALID_PROPOSAL', 'STALE_NONCE', 'NONCE_AHEAD', 'INVALID_SIGNATURE', 'INSUFFICIENT_SIGNATURES',
  'INSUFFICIENT_FUNDS', 'ESTIMATION', 'BUNDLER', 'RPC'])
const isRejection = error => error?.code === 4001 || error?.code === 'ACTION_REJECTED' || error?.info?.error?.code === 4001

// Provider reads. User rejection passes through untouched, everything else becomes RPC.
async function read(promise, what) {
  try {
    return await promise
  } catch (error) {
    if (isRejection(error) || CODES.has(error?.code)) throw error
    throw fail('RPC', `Could not read ${what} from the chain`, error)
  }
}

const isAddress = value => {
  try {
    return typeof value === 'string' && /^0x[0-9a-fA-F]{40}$/.test(value) && getAddress(value) === value
  } catch {
    return false
  }
}

/** Human-readable revert reason for account custom errors, Error(string) and Panic. */
function decodeRevert(data) {
  if (typeof data !== 'string' || !HEX_BYTES.test(data.toLowerCase()) || data.length < 10) return data || null
  for (const iface of [account, standardErrors]) {
    try {
      const error = iface.parseError(data)
      if (error) return `${error.name}(${error.args.map(String).join(', ')})`
    } catch { /* try the next interface */ }
  }
  return data
}

function bundlerError(method, error) {
  const message = String(error?.message ?? 'Bundler error')
  const aa = /AA\d\d/.exec(message)?.[0]
  const revert = typeof error?.data === 'string' ? error.data : /reason: (0x[0-9a-fA-F]{8,})/.exec(message)?.[1]
  const reason = revert ? decodeRevert(revert) : null
  const code = {
    AA20: 'DOMAIN', AA21: 'INSUFFICIENT_FUNDS', AA22: 'INVALID_PROPOSAL', AA23: 'INVALID_SIGNATURE',
    AA24: 'INVALID_SIGNATURE', AA25: 'STALE_NONCE', AA26: 'ESTIMATION', AA94: 'INVALID_PROPOSAL', AA95: 'ESTIMATION'
  }[aa] ?? (method === 'eth_estimateUserOperationGas' ? 'ESTIMATION' : 'BUNDLER')
  return fail(code, reason && reason !== revert ? `${message} (${reason})` : message, error, { reason })
}

async function bundler(ctx, method, params) {
  let response
  try {
    response = await fetch(ctx.bundlerUrl, {
      method: 'POST', headers: { 'content-type': 'application/json' }, redirect: 'error',
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(15000)
    })
  } catch (cause) {
    throw fail('BUNDLER', `Bundler unreachable at ${ctx.bundlerUrl}`, cause)
  }
  let body
  try {
    body = await response.json()
  } catch (cause) {
    throw fail('BUNDLER', `Bundler answered HTTP ${response.status} without JSON-RPC`, cause)
  }
  if (body?.error) throw bundlerError(method, body.error)
  return body?.result
}

function exactKeys(value, keys, what) {
  if (value === null || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== keys.length ||
    !keys.every(key => Object.hasOwn(value, key))) {
    throw fail('INVALID_PROPOSAL', `${what} must have exactly: ${keys.join(', ')}`)
  }
}

// Strict v1 wire format. Returns a canonical copy, never the caller's object.
function checkProposal(proposal) {
  exactKeys(proposal, PROPOSAL_KEYS, 'Proposal')
  const { schemaVersion, chainId, entryPoint: ep, userOperation: op, userOpHash, signatures } = proposal
  if (schemaVersion !== 1) throw fail('INVALID_PROPOSAL', 'schemaVersion must be the number 1')
  if (typeof chainId !== 'string' || !/^[1-9][0-9]*$/.test(chainId)) throw fail('INVALID_PROPOSAL', 'chainId must be a decimal string')
  if (!isAddress(ep)) throw fail('INVALID_PROPOSAL', 'entryPoint must be an EIP-55 address')
  exactKeys(op, OP_KEYS, 'userOperation')
  if (!isAddress(op.sender)) throw fail('INVALID_PROPOSAL', 'sender must be an EIP-55 address')
  for (const key of ['nonce', ...GAS_KEYS, ...FEE_KEYS]) {
    if (typeof op[key] !== 'string' || !QUANTITY.test(op[key])) throw fail('INVALID_PROPOSAL', `${key} must be a minimal lowercase quantity`)
  }
  if (BigInt(op.nonce) >> 64n !== 0n) throw fail('INVALID_PROPOSAL', 'Only nonce key 0 is supported')
  for (const key of [...GAS_KEYS, ...FEE_KEYS]) {
    const value = BigInt(op[key])
    if (value === 0n || value > MAX_UINT120) throw fail('INVALID_PROPOSAL', `${key} must be between 1 and 2^120-1`)
  }
  if (BigInt(op.maxPriorityFeePerGas) > BigInt(op.maxFeePerGas)) throw fail('INVALID_PROPOSAL', 'Priority fee exceeds the fee cap')
  if (typeof op.callData !== 'string' || !HEX_BYTES.test(op.callData)) throw fail('INVALID_PROPOSAL', 'callData must be lowercase hex bytes')
  if (typeof userOpHash !== 'string' || !BYTES32.test(userOpHash)) throw fail('INVALID_PROPOSAL', 'userOpHash must be 32 lowercase hex bytes')
  if (!Array.isArray(signatures) || signatures.length > 10) throw fail('INVALID_PROPOSAL', 'signatures must be an array of at most 10 approvals')
  for (const approval of signatures) exactKeys(approval, ['signer', 'signature'], 'Approval')
  return {
    schemaVersion, chainId, entryPoint: ep,
    userOperation: Object.fromEntries(OP_KEYS.map(key => [key, op[key]])),
    userOpHash, signatures: signatures.map(({ signer, signature }) => ({ signer, signature }))
  }
}

// JSON.parse keeps the last duplicate silently. Scan the already-valid text for repeated object keys.
function assertNoDuplicateKeys(text) {
  const stack = []
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (ch === '"') {
      let end = i + 1
      while (text[end] !== '"') end += text[end] === '\\' ? 2 : 1
      const object = stack.at(-1)
      if (object?.expectKey) {
        const key = JSON.parse(text.slice(i, end + 1))
        if (object.keys.has(key)) throw fail('INVALID_PROPOSAL', `Duplicate key "${key}"`)
        object.keys.add(key)
        object.expectKey = false
      }
      i = end
    } else if (ch === '{') stack.push({ keys: new Set(), expectKey: true })
    else if (ch === '[') stack.push(null)
    else if (ch === '}' || ch === ']') stack.pop()
    else if (ch === ',' && stack.at(-1)) stack.at(-1).expectKey = true
  }
}

function checkDomainFields(ctx, proposal) {
  if (proposal.chainId !== String(CHAIN_ID) || proposal.entryPoint !== ENTRY_POINT) {
    throw fail('DOMAIN', `Proposal is for chain ${proposal.chainId} and EntryPoint ${proposal.entryPoint}`)
  }
  if (proposal.userOperation.sender !== ctx.wallet) {
    throw fail('DOMAIN', `Proposal is for wallet ${proposal.userOperation.sender}, selected wallet is ${ctx.wallet}`)
  }
}

function checkTransfer(ctx, transfer) {
  exactKeys(transfer, ['asset', 'recipient', 'amount'], 'Transfer')
  const { asset, recipient, amount } = transfer
  if (asset !== 'ETH' && asset !== 'TKN') throw fail('INVALID_PROPOSAL', 'asset must be ETH or TKN')
  let to
  try {
    to = getAddress(recipient)
  } catch (cause) {
    throw fail('INVALID_PROPOSAL', 'recipient is not a valid address', cause)
  }
  if (BigInt(to) === 0n || to === ctx.wallet) throw fail('INVALID_PROPOSAL', 'recipient must be nonzero and not the wallet itself')
  if (typeof amount !== 'bigint' || amount <= 0n || amount >> 256n !== 0n) throw fail('INVALID_PROPOSAL', 'amount must be a positive bigint in base units')
  return { asset, recipient: to, amount }
}

function encodeTransfer(ctx, { asset, recipient, amount }) {
  return asset === 'ETH'
    ? account.encodeFunctionData('execute', [recipient, amount, '0x'])
    : account.encodeFunctionData('execute', [ctx.deployment.demoToken, 0n, token.encodeFunctionData('transfer', [recipient, amount])])
}

// Accepts only the two v1 call shapes and requires byte-equal canonical re-encoding.
function decodeTransfer(ctx, callData) {
  let target, value, data
  try {
    ;[target, value, data] = account.decodeFunctionData('execute', callData)
  } catch (cause) {
    throw fail('INVALID_PROPOSAL', 'callData is not an execute call', cause)
  }
  let transfer
  if (data === '0x' && value > 0n) transfer = { asset: 'ETH', recipient: target, amount: value }
  else if (value === 0n && target === ctx.deployment.demoToken && data.length === 2 + 68 * 2) {
    try {
      const [recipient, amount] = token.decodeFunctionData('transfer', data)
      transfer = { asset: 'TKN', recipient, amount }
    } catch (cause) {
      throw fail('INVALID_PROPOSAL', 'Token call is not transfer(address,uint256)', cause)
    }
  } else throw fail('INVALID_PROPOSAL', 'Only ETH transfers and DemoToken transfers are supported')
  const canonical = checkTransfer(ctx, transfer)
  if (encodeTransfer(ctx, canonical) !== callData) throw fail('INVALID_PROPOSAL', 'callData is not canonically encoded')
  return canonical
}

const pair = (high, low) => solidityPacked(['uint128', 'uint128'], [high, low])
const maxCostOf = op => GAS_KEYS.reduce((sum, key) => sum + BigInt(op[key]), 0n) * BigInt(op.maxFeePerGas)
const localHash = op => TypedDataEncoder.hash(
  { name: 'ERC4337', version: '1', chainId: CHAIN_ID, verifyingContract: ENTRY_POINT }, PACKED_USER_OPERATION, pack(op))

/** ERC-4337 v0.8 PackedUserOperation tuple in ABI order. No factory, paymaster or authorization. */
export function pack(op, signature = '0x') {
  return {
    sender: op.sender, nonce: op.nonce, initCode: '0x', callData: op.callData,
    accountGasLimits: pair(op.verificationGasLimit, op.callGasLimit), preVerificationGas: op.preVerificationGas,
    gasFees: pair(op.maxPriorityFeePerGas, op.maxFeePerGas), paymasterAndData: '0x', signature
  }
}

// Live chain, bundler and wallet state. Every call reads afresh: nothing is cached between steps.
async function load(ctx) {
  const { provider, deployment, wallet } = ctx
  if (!deployment || deployment.chainId !== String(CHAIN_ID) || deployment.entryPoint !== ENTRY_POINT || !isAddress(deployment.demoToken)) {
    throw fail('DOMAIN', 'Deployment manifest is not the local chain 31337 v0.8.0 deployment')
  }
  if (!isAddress(wallet)) throw fail('DOMAIN', 'Select a wallet (EIP-55 address) first')
  const network = await read(provider.getNetwork(), 'the chain ID')
  if (network.chainId !== CHAIN_ID) throw fail('DOMAIN', `Connected to chain ${network.chainId}, expected ${CHAIN_ID}`)
  const [bundlerChain, supported] = await Promise.all([
    bundler(ctx, 'eth_chainId', []), bundler(ctx, 'eth_supportedEntryPoints', [])
  ])
  if (BigInt(bundlerChain) !== CHAIN_ID) throw fail('DOMAIN', `Bundler is on chain ${BigInt(bundlerChain)}, expected ${CHAIN_ID}`)
  if (!supported.map(getAddress).includes(ENTRY_POINT)) throw fail('DOMAIN', 'Bundler does not support EntryPoint v0.8.0')
  const [epCode, walletCode] = await read(Promise.all([provider.getCode(ENTRY_POINT), provider.getCode(wallet)]), 'contract code')
  if (epCode === '0x') throw fail('DOMAIN', 'No EntryPoint on this chain. Was the chain reset?')
  if (walletCode === '0x') throw fail('DOMAIN', `No wallet contract at ${wallet}. Was the chain reset?`)
  const wallets = new Contract(wallet, account, provider)
  const ep = new Contract(ENTRY_POINT, entryPoint, provider)
  const [bound, owners, threshold, nonce] = await read(Promise.all([
    wallets.entryPoint(), wallets.getOwners(), wallets.threshold(), ep.getNonce(wallet, 0)
  ]), 'the wallet policy')
  if (bound !== ENTRY_POINT) throw fail('DOMAIN', 'Wallet is bound to a different EntryPoint')
  return { ep, owners: [...owners], threshold: Number(threshold), nonce }
}

async function requireAssets(ctx, transfer) {
  const balance = transfer.asset === 'ETH'
    ? await read(ctx.provider.getBalance(ctx.wallet), 'the wallet ETH balance')
    : await read(new Contract(ctx.deployment.demoToken, token, ctx.provider).balanceOf(ctx.wallet), 'the wallet TKN balance')
  if (balance < transfer.amount) {
    throw fail('INSUFFICIENT_FUNDS', `Wallet holds ${balance} ${transfer.asset} base units, transfer needs ${transfer.amount}`,
      undefined, { required: transfer.amount, available: balance })
  }
}

async function authoritativeHash(ep, op) {
  const hash = await read(ep.getUserOpHash(pack(op)), 'the UserOperation hash')
  if (hash !== localHash(op)) throw fail('DOMAIN', 'EntryPoint hash differs from the local ERC-4337 v0.8 derivation')
  return hash
}

async function estimateTransfer(ctx, transfer, limits) {
  const canonical = checkTransfer(ctx, transfer)
  for (const [key, value] of Object.entries(limits)) {
    if (![...GAS_KEYS, ...FEE_KEYS].includes(key) || typeof value !== 'bigint' || value <= 0n || value > MAX_UINT120) {
      throw fail('INVALID_PROPOSAL', `Limit ${key} must be a positive bigint gas or fee field`)
    }
  }
  const state = await load(ctx)
  await requireAssets(ctx, canonical)
  const { standard } = await bundler(ctx, 'pimlico_getUserOperationGasPrice', []) ?? {}
  if (!standard) throw fail('BUNDLER', 'Bundler did not quote UserOperation fees')
  const fees = {
    maxFeePerGas: limits.maxFeePerGas ?? BigInt(standard.maxFeePerGas),
    maxPriorityFeePerGas: limits.maxPriorityFeePerGas ?? BigInt(standard.maxPriorityFeePerGas)
  }
  if (fees.maxPriorityFeePerGas > fees.maxFeePerGas) throw fail('INVALID_PROPOSAL', 'Priority fee exceeds the fee cap')
  const floor = floors(state.threshold)
  const op = {
    sender: ctx.wallet, nonce: toQuantity(state.nonce), callData: encodeTransfer(ctx, canonical),
    callGasLimit: toQuantity(floor.callGasLimit), verificationGasLimit: toQuantity(floor.verificationGasLimit),
    preVerificationGas: toQuantity(floor.preVerificationGas),
    maxFeePerGas: toQuantity(fees.maxFeePerGas), maxPriorityFeePerGas: toQuantity(fees.maxPriorityFeePerGas)
  }
  const deposit = await read(state.ep.balanceOf(ctx.wallet), 'the EntryPoint deposit')
  if (deposit < maxCostOf(op)) {
    throw fail('INSUFFICIENT_FUNDS', `EntryPoint deposit is ${deposit} wei. Deposit at least ${maxCostOf(op)} wei ` +
      'with depositTo(wallet) before estimating.', undefined, { required: maxCostOf(op), deposit })
  }
  const raw = await bundler(ctx, 'eth_estimateUserOperationGas',
    [{ ...op, signature: '0x' + 'ff'.repeat(65 * state.threshold) }, ENTRY_POINT])
  const estimate = {}
  const recommended = {}
  const chosen = {}
  for (const key of GAS_KEYS) {
    if (typeof raw?.[key] !== 'string' || !/^0x[0-9a-fA-F]+$/.test(raw[key])) {
      throw fail('BUNDLER', `Bundler returned no ${key} estimate`)
    }
    estimate[key] = BigInt(raw[key])
    const scaled = (estimate[key] * 125n + 99n) / 100n
    recommended[key] = scaled > floor[key] ? scaled : floor[key]
    chosen[key] = limits[key] ?? recommended[key]
    if (chosen[key] < recommended[key]) {
      throw fail('ESTIMATION', `${key} ${chosen[key]} is below the recommended ${recommended[key]}`)
    }
  }
  const total = values => GAS_KEYS.reduce((sum, key) => sum + values[key], 0n)
  const view = {
    estimate, recommended, limits: chosen, fees, deposit,
    estimatedCost: total(estimate) * fees.maxFeePerGas, maxCost: total(chosen) * fees.maxFeePerGas
  }
  for (const key of GAS_KEYS) op[key] = toQuantity(chosen[key])
  return { view, op, ep: state.ep }
}

/**
 * Read-only gas and fee quote for transfer = {asset: 'ETH'|'TKN', recipient, amount: bigint}, for display and
 * for configuring limits before anyone signs. Reads nonce key 0, quotes fees from the bundler and estimates
 * with M dummy approvals. All values are bigint:
 *   estimate     raw bundler estimate per gas field
 *   recommended  per field max(ceil(125% × estimate), floor), the lowest limit prepare accepts
 *   limits       the gas limits prepare would sign: recommended, or a reviewed higher value from limits
 *   fees         { maxFeePerGas, maxPriorityFeePerGas }: the bundler quote, or the limits overrides
 *   estimatedCost  sum(estimate) × maxFeePerGas, the estimate priced at the fee cap
 *   maxCost      sum(limits) × maxFeePerGas, reserved from the EntryPoint deposit; the actual charge,
 *                receipt.actualGasCost, is gas used × effective price and never exceeds it
 *   deposit      current EntryPoint deposit
 * Throws ESTIMATION for a limit below recommended, and INSUFFICIENT_FUNDS with required and deposit when the
 * deposit cannot cover estimation at the floor limits.
 */
export async function quote(ctx, transfer, limits = {}) {
  return (await estimateTransfer(ctx, transfer, limits)).view
}

/**
 * Builds an unsigned proposal from a fresh quote (same transfer and limits rules): every signed field is
 * frozen and the hash is the EntryPoint's. Any later change of a gas or fee field needs a new prepare and
 * new approvals.
 */
export async function prepare(ctx, transfer, limits = {}) {
  const { op, ep } = await estimateTransfer(ctx, transfer, limits)
  return {
    schemaVersion: 1, chainId: String(CHAIN_ID), entryPoint: ENTRY_POINT, userOperation: op,
    userOpHash: await authoritativeHash(ep, op), signatures: []
  }
}

/**
 * Re-derives everything from live state: domain, wallet, current nonce, canonical transfer, hash and
 * every approval. Throws on any mismatch. Costs are bigint wei, threshold a number.
 * @returns {Promise<{transfer, owners: string[], threshold: number, maxCost: bigint, deposit: bigint}>}
 */
export async function inspect(ctx, proposal) {
  const checked = checkProposal(proposal)
  checkDomainFields(ctx, checked)
  if (!isAddress(ctx.deployment?.demoToken)) throw fail('DOMAIN', 'Deployment manifest lacks demoToken')
  const transfer = decodeTransfer(ctx, checked.userOperation.callData)
  if (localHash(checked.userOperation) !== checked.userOpHash) {
    throw fail('INVALID_PROPOSAL', 'userOpHash does not match the operation fields. The proposal was altered.')
  }
  const { ep, owners, threshold, nonce } = await load(ctx)
  if (BigInt(checked.userOperation.nonce) > nonce) {
    throw fail('NONCE_AHEAD', `Proposal nonce ${BigInt(checked.userOperation.nonce)} is ahead of the wallet nonce ${nonce} your provider reports.`)
  }
  if (BigInt(checked.userOperation.nonce) !== nonce) {
    throw fail('STALE_NONCE', `Proposal nonce ${BigInt(checked.userOperation.nonce)} but the wallet is at ${nonce}. Create a new proposal.`)
  }
  await authoritativeHash(ep, checked.userOperation)
  verifyApprovals(checked.userOpHash, checked.signatures, owners, threshold)
  const deposit = await read(ep.balanceOf(ctx.wallet), 'the EntryPoint deposit')
  return { transfer, owners, threshold, maxCost: maxCostOf(checked.userOperation), deposit }
}

/** Parses untrusted proposal text (≤ 64 KiB, strict v1 schema) and inspects it against live state. */
export async function importProposal(ctx, text) {
  if (typeof text !== 'string') throw fail('INVALID_PROPOSAL', 'Proposal must be JSON text')
  if (text.length > MAX_PROPOSAL_BYTES || new TextEncoder().encode(text).length > MAX_PROPOSAL_BYTES) {
    throw fail('INVALID_PROPOSAL', 'Proposal exceeds 64 KiB')
  }
  let value
  try {
    value = JSON.parse(text)
  } catch (cause) {
    throw fail('INVALID_PROPOSAL', 'Proposal is not valid JSON', cause)
  }
  assertNoDuplicateKeys(text)
  const proposal = checkProposal(value)
  await inspect(ctx, proposal)
  return proposal
}

/** Canonical JSON text of a schema-valid proposal, for file exchange between owners. */
export function exportProposal(proposal) {
  return JSON.stringify(checkProposal(proposal), null, 2) + '\n'
}

/**
 * Inspects again, requires exactly threshold approvals and a deposit covering the maximum cost, then
 * sends once with eth_sendUserOperation. Never alters a signed field and never retries.
 * @returns {Promise<string>} the UserOperation hash
 */
export async function submit(ctx, proposal) {
  const { transfer, owners, threshold, maxCost, deposit } = await inspect(ctx, proposal)
  const checked = checkProposal(proposal)
  const signature = encodeSignatures(checked, owners, threshold)
  if (deposit < maxCost) {
    throw fail('INSUFFICIENT_FUNDS', `EntryPoint deposit ${deposit} wei is below the maximum cost ${maxCost} wei`,
      undefined, { required: maxCost, deposit })
  }
  await requireAssets(ctx, transfer)
  const args = [{ ...checked.userOperation, signature }, ENTRY_POINT]
  const estimate = await bundler(ctx, 'eth_estimateUserOperationGas', args)
  for (const key of GAS_KEYS) {
    if (typeof estimate?.[key] !== 'string' || !/^0x[0-9a-fA-F]+$/.test(estimate[key])) {
      throw fail('BUNDLER', `Bundler returned no signed ${key} estimate`)
    }
    if (BigInt(estimate[key]) > BigInt(checked.userOperation[key])) {
      throw fail('ESTIMATION', `Signed ${key} is below the latest estimate. Prepare a new proposal and collect approvals again.`)
    }
  }
  let hash
  try {
    hash = await bundler(ctx, 'eth_sendUserOperation', args)
  } catch (error) {
    if (error.code !== 'BUNDLER' || error.cause?.code !== undefined) throw error
    throw fail('SUBMISSION_UNKNOWN', 'Alto did not confirm submission. Check the known UserOperation hash.', error)
  }
  if (hash !== checked.userOpHash) {
    throw fail('SUBMISSION_UNKNOWN', `Bundler returned hash ${hash}, expected ${checked.userOpHash}`)
  }
  return hash
}

/**
 * One bundler query. Null while pending. Otherwise verifies the mined transaction and the operation's
 * own logs: EntryPoint UserOperationEvent, the wallet's Executed and, for DemoToken, its Transfer.
 * @returns {Promise<null | {status: 'success'|'failed', hash, txHash, actualGasCost: bigint, actualGasUsed: bigint, reason: string|null}>}
 */
export async function receipt(ctx, hash, nonce) {
  if (typeof hash !== 'string' || !BYTES32.test(hash)) throw fail('INVALID_PROPOSAL', 'hash must be 32 lowercase hex bytes')
  const result = await bundler(ctx, 'eth_getUserOperationReceipt', [hash])
  if (result === null || result === undefined) return null
  const txHash = result.receipt?.transactionHash
  if (result.userOpHash !== hash || typeof txHash !== 'string') throw fail('BUNDLER', 'Bundler receipt does not match the hash')
  const mined = await read(ctx.provider.getTransactionReceipt(txHash), 'the transaction receipt')
  if (!mined || mined.to !== ENTRY_POINT) throw fail('RPC', `Transaction ${txHash} is not a mined EntryPoint transaction`)
  const parsed = mined.logs.map(log => {
    try {
      return { log, event: log.address === ENTRY_POINT ? entryPoint.parseLog(log) : null }
    } catch {
      return { log, event: null }
    }
  })
  const index = parsed.findIndex(({ event }) => event?.name === 'UserOperationEvent' && event.args.userOpHash === hash)
  if (index < 0) throw fail('BUNDLER', 'The transaction has no UserOperationEvent for this hash')
  const { args } = parsed[index].event
  if (args.sender !== ctx.wallet) throw fail('DOMAIN', `Operation belongs to ${args.sender}, not the selected wallet`)
  if (nonce !== undefined && args.nonce !== BigInt(nonce)) {
    throw fail('DOMAIN', 'Mined UserOperation nonce differs from the submitted proposal')
  }
  // This operation's logs lie after the previous operation boundary and before its own event.
  let start = index
  while (start > 0 && !['UserOperationEvent', 'BeforeExecution'].includes(parsed[start - 1].event?.name)) start--
  const scoped = parsed.slice(start, index).map(({ log }) => log)
  let reason = null
  if (!args.success) {
    const revert = scoped.filter(log => log.address === ENTRY_POINT).map(log => entryPoint.parseLog(log))
      .find(event => event?.name === 'UserOperationRevertReason' && event.args.userOpHash === hash)
    reason = revert ? decodeRevert(revert.args.revertReason) : 'Execution reverted'
  } else {
    const executed = scoped.filter(log => log.address === args.sender).map(log => account.parseLog(log))
      .find(event => event?.name === 'Executed')
    if (!executed) reason = 'Missing Executed event'
    else if (executed.args.target === ctx.deployment.demoToken) {
      const [to, amount] = token.decodeFunctionData('transfer', executed.args.data)
      const moved = scoped.filter(log => log.address === ctx.deployment.demoToken).map(log => token.parseLog(log))
        .some(e => e?.name === 'Transfer' && e.args.from === args.sender && e.args.to === to && e.args.value === amount)
      if (!moved) reason = 'Missing matching DemoToken Transfer event'
    }
  }
  return {
    status: args.success && reason === null ? 'success' : 'failed', hash, txHash,
    actualGasCost: args.actualGasCost, actualGasUsed: args.actualGasUsed, reason
  }
}

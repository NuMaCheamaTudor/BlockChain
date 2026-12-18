import {
  BrowserProvider,
  Contract,
  Interface,
  ZeroAddress,
  formatUnits,
  getAddress,
  isAddress,
  parseUnits,
} from 'ethers'

import entryPointAbi from '../contracts/abi/EntryPoint.json'
import factoryAbi from '../contracts/abi/IWalletFactory.json'
import accountAbi from '../contracts/abi/IMultiSigAccount.json'
import tokenAbi from '../contracts/abi/IDemoToken.json'

export const ANVIL_CHAIN_ID = 31337n
export const ANVIL_CHAIN_HEX = '0x7a69'
export const DEFAULT_BUNDLER_URL = '/bundler'
export const MAX_OWNERS = 10
export const MIN_THRESHOLD = 2

export const ANVIL_NETWORK_PARAMS = {
  chainId: ANVIL_CHAIN_HEX,
  chainName: 'Anvil (local 31337)',
  rpcUrls: ['http://127.0.0.1:8545'],
  nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
}

const productManifests = import.meta.glob('/src/contracts/addresses.json', {
  eager: true,
  import: 'default',
})

const accountIface = new Interface(accountAbi)
const factoryIface = new Interface(factoryAbi)
const tokenIface = new Interface(tokenAbi)
const entryPointIface = new Interface(entryPointAbi)

export function createUiError(code, message, extra = {}) {
  const err = new Error(message)
  err.code = code
  Object.assign(err, extra)
  return err
}

function normalizeEip55(addr) {
  if (typeof addr !== 'string' || !isAddress(addr)) return null
  return getAddress(addr)
}

export function shortAddr(addr) {
  if (!addr || typeof addr !== 'string' || addr.length < 12) return addr || '—'
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`
}

export function shortHash(hash) {
  if (!hash || typeof hash !== 'string' || hash.length < 16) return hash || '—'
  return `${hash.slice(0, 10)}…${hash.slice(-6)}`
}

/**
 * Pure bigint formatting using ethers.formatUnits (never Number for monetary math).
 */
export function formatTokenAmount(value, decimals = 18, maxFractionDigits = 6) {
  if (value === null || value === undefined) return '—'
  const big = typeof value === 'bigint' ? value : BigInt(value)
  const str = formatUnits(big, decimals)
  const [intPart, fracPart = ''] = str.split('.')
  if (!fracPart) return intPart
  const trimmed = fracPart.slice(0, maxFractionDigits).replace(/0+$/, '')
  return trimmed ? `${intPart}.${trimmed}` : intPart
}

/**
 * Strict bigint parser for ETH / ERC-20 human input. Rejects NaN, negatives, scientific notation.
 */
export function parseTokenAmount(input, decimals = 18) {
  if (typeof input !== 'string') throw createUiError('INVALID_INPUT', 'Amount must be text.')
  const cleaned = input.trim()
  if (!cleaned || !/^\d+(\.\d+)?$/.test(cleaned)) {
    throw createUiError('INVALID_INPUT', 'Enter a positive decimal amount (e.g. 0.01).')
  }
  const [, frac = ''] = cleaned.split('.')
  if (frac.length > decimals) {
    throw createUiError('INVALID_INPUT', `At most ${decimals} decimal places are allowed.`)
  }
  const units = parseUnits(cleaned, decimals)
  if (units <= 0n) {
    throw createUiError('INVALID_INPUT', 'Amount must be greater than zero.')
  }
  return units
}

export function parseBigIntInput(input, label = 'Value') {
  if (typeof input === 'bigint') return input
  const cleaned = String(input ?? '').trim()
  if (!/^\d+$/.test(cleaned)) {
    throw createUiError('INVALID_INPUT', `${label} must be a non-negative integer.`)
  }
  return BigInt(cleaned)
}

/**
 * Loads the git-ignored product deployment manifest if present,
 * or optionally probes M2's dev-only fixture manifest (/.work/fixture/addresses.json).
 */
export async function loadDeployment({ allowFixtureFallback = true } = {}) {
  const product = productManifests['/src/contracts/addresses.json'] ?? null
  if (product && product.entryPoint && product.factory && product.demoToken) {
    return { deployment: product, isFixture: false, source: '/src/contracts/addresses.json' }
  }
  if (allowFixtureFallback) {
    try {
      const res = await fetch('/.work/fixture/addresses.json', { cache: 'no-store' })
      if (res.ok) {
        const contentType = res.headers.get('content-type') || ''
        if (contentType.includes('json')) {
          const fixture = await res.json()
          if (fixture?.entryPoint && fixture?.factory && fixture?.demoToken) {
            return {
              deployment: fixture,
              isFixture: true,
              source: '/.work/fixture/addresses.json',
            }
          }
        }
      }
    } catch {
      // Fixture manifest unavailable — stay offline cleanly.
    }
  }
  return { deployment: null, isFixture: false, source: null }
}

/**
 * Offers switching MetaMask to Anvil 31337, adding the network on 4902 with user consent.
 */
export async function switchToAnvil(ethereum = window?.ethereum) {
  if (!ethereum) {
    throw createUiError('NO_EXTENSION', 'MetaMask is not installed in this browser.')
  }
  try {
    await ethereum.request({
      method: 'wallet_switchEthereumChain',
      params: [{ chainId: ANVIL_CHAIN_HEX }],
    })
  } catch (error) {
    const code = error?.code ?? error?.error?.code
    if (code === 4902) {
      await ethereum.request({
        method: 'wallet_addEthereumChain',
        params: [ANVIL_NETWORK_PARAMS],
      })
      return
    }
    throw error
  }
}

/**
 * v1 contract export:
 * async connect() -> { provider, signer, address }
 * Explicitly requests eth_requestAccounts, checks chain 31337 (offering switch/add),
 * wraps window.ethereum in BrowserProvider and returns signer & EIP-55 address.
 */
export async function connect({ autoSwitchChain = true } = {}) {
  const ethereum = typeof window !== 'undefined' ? window.ethereum : null
  if (!ethereum) {
    throw createUiError(
      'NO_EXTENSION',
      'MetaMask was not detected. Install MetaMask in a dedicated lab Chrome profile to connect.'
    )
  }

  const accounts = await ethereum.request({ method: 'eth_requestAccounts' })
  if (!Array.isArray(accounts) || accounts.length === 0) {
    throw createUiError('DISCONNECTED', 'No MetaMask account is connected or unlocked.')
  }

  let provider = new BrowserProvider(ethereum)
  let network = await provider.getNetwork()

  if (network.chainId !== ANVIL_CHAIN_ID && autoSwitchChain) {
    await switchToAnvil(ethereum)
    provider = new BrowserProvider(ethereum)
    network = await provider.getNetwork()
  }

  const signer = await provider.getSigner()
  const address = getAddress(await signer.getAddress())

  return {
    provider,
    signer,
    address,
    chainId: network.chainId,
    accounts: accounts.map((a) => getAddress(a)),
  }
}

/**
 * Re-reads an already-permitted MetaMask session without prompting eth_requestAccounts.
 */
export async function reconnectSilent() {
  const ethereum = typeof window !== 'undefined' ? window.ethereum : null
  if (!ethereum) return null
  const accounts = await ethereum.request({ method: 'eth_accounts' })
  if (!Array.isArray(accounts) || accounts.length === 0) return null
  const provider = new BrowserProvider(ethereum)
  const [network, signer] = await Promise.all([provider.getNetwork(), provider.getSigner()])
  const address = getAddress(await signer.getAddress())
  return {
    provider,
    signer,
    address,
    chainId: network.chainId,
    accounts: accounts.map((a) => getAddress(a)),
  }
}

/**
 * v1 contract export:
 * contracts(ctx, runner = ctx.provider) -> { entryPoint, factory, token, account }
 */
export function contracts(ctx, runner = ctx?.provider) {
  if (!ctx?.deployment) {
    throw createUiError('DOMAIN', 'Deployment manifest is missing. Run npm run deploy.')
  }
  const { entryPoint: epAddr, factory: factoryAddr, demoToken: tokenAddr } = ctx.deployment
  return {
    entryPoint: new Contract(epAddr, entryPointAbi, runner),
    factory: new Contract(factoryAddr, factoryAbi, runner),
    token: new Contract(tokenAddr, tokenAbi, runner),
    account: ctx.wallet ? new Contract(ctx.wallet, accountAbi, runner) : null,
  }
}

/**
 * v1 contract export:
 * async balances(ctx, address) -> { eth, token, deposit } (all bigint)
 */
export async function balances(ctx, address) {
  if (!ctx?.provider || !ctx?.deployment) {
    throw createUiError('DOMAIN', 'Provider and deployment are required to read balances.')
  }
  const target = normalizeEip55(address)
  if (!target) {
    throw createUiError('INVALID_INPUT', 'Valid target address is required to query balances.')
  }
  const { entryPoint, token } = contracts(ctx, ctx.provider)
  const [eth, tokenBal, deposit] = await Promise.all([
    ctx.provider.getBalance(target),
    token.balanceOf(target),
    entryPoint.balanceOf(target),
  ])
  return {
    eth: BigInt(eth),
    token: BigInt(tokenBal),
    deposit: BigInt(deposit),
  }
}

/**
 * Verifies chain ID, deployed bytecode, factory.entryPoint(), and token metadata on-chain.
 */
export async function verifyDeployment(provider, deployment) {
  if (!provider) {
    return { ok: false, code: 'RPC', message: 'No provider connected.' }
  }
  const network = await provider.getNetwork()
  if (network.chainId !== ANVIL_CHAIN_ID) {
    return {
      ok: false,
      code: 'WRONG_CHAIN',
      chainId: network.chainId,
      message: `Connected to chain ${network.chainId.toString()}, expected local Anvil 31337 (0x7a69).`,
    }
  }
  if (!deployment) {
    return {
      ok: false,
      code: 'NO_MANIFEST',
      chainId: network.chainId,
      message:
        'No deployment manifest found. Run `npm run deploy` (or `npm run deploy -- --fixture` with M2) and refresh.',
    }
  }

  try {
    const [epCode, factoryCode, tokenCode, genesisBlock, latestBlock] = await Promise.all([
      provider.getCode(deployment.entryPoint),
      provider.getCode(deployment.factory),
      provider.getCode(deployment.demoToken),
      provider.getBlock(0),
      provider.getBlockNumber(),
    ])

    if (epCode === '0x' || factoryCode === '0x' || tokenCode === '0x') {
      return {
        ok: false,
        code: 'NO_CODE',
        chainId: network.chainId,
        block0Hash: genesisBlock?.hash ?? null,
        message:
          'One or more deployed contracts have no bytecode on chain 31337 (Anvil may have been reset). Redeploy and refresh.',
      }
    }

    const factory = new Contract(deployment.factory, factoryAbi, provider)
    const token = new Contract(deployment.demoToken, tokenAbi, provider)
    const [factoryEp, tokenName, tokenSymbol, tokenDecimals] = await Promise.all([
      factory.entryPoint(),
      token.name(),
      token.symbol(),
      token.decimals(),
    ])

    if (getAddress(factoryEp) !== getAddress(deployment.entryPoint)) {
      return {
        ok: false,
        code: 'DOMAIN',
        chainId: network.chainId,
        message: 'WalletFactory EntryPoint does not match the deployment manifest.',
      }
    }

    return {
      ok: true,
      chainId: network.chainId,
      block0Hash: genesisBlock?.hash ?? '0x0',
      latestBlock,
      tokenName,
      tokenSymbol,
      tokenDecimals: Number(tokenDecimals),
    }
  } catch (cause) {
    return {
      ok: false,
      code: 'RPC',
      cause,
      message: 'Failed to verify contracts on Anvil RPC. Ensure `npm run chain` is running.',
    }
  }
}

/**
 * Validates multisig creation policy: 2 <= M <= N <= 10, unique nonzero EIP-55 owners.
 */
export function validateWalletPolicy(rawOwners, rawThreshold) {
  const cleaned = rawOwners
    .map((o) => String(o ?? '').trim())
    .filter((o) => o.length > 0)

  if (cleaned.length < MIN_THRESHOLD || cleaned.length > MAX_OWNERS) {
    throw createUiError(
      'INVALID_POLICY',
      `Provide between ${MIN_THRESHOLD} and ${MAX_OWNERS} owners.`
    )
  }

  const seen = new Set()
  const owners = []
  for (const raw of cleaned) {
    if (!isAddress(raw)) {
      throw createUiError('INVALID_OWNER', `Invalid Ethereum address: ${raw}`)
    }
    const normalized = getAddress(raw)
    if (normalized === ZeroAddress) {
      throw createUiError('INVALID_OWNER', 'Zero address cannot be an owner.')
    }
    if (seen.has(normalized)) {
      throw createUiError('INVALID_OWNER', `Duplicate owner address: ${normalized}`)
    }
    seen.add(normalized)
    owners.push(normalized)
  }

  const thresholdNum = Number(String(rawThreshold ?? '').trim())
  if (!Number.isInteger(thresholdNum) || thresholdNum < MIN_THRESHOLD || thresholdNum > owners.length) {
    throw createUiError(
      'INVALID_POLICY',
      `Threshold M must be an integer satisfying ${MIN_THRESHOLD} ≤ M ≤ ${owners.length}.`
    )
  }

  return { owners, threshold: thresholdNum }
}

/**
 * Deploys a new smart wallet via WalletFactory and extracts its address strictly
 * from the AccountCreated event emitted by deployment.factory.
 */
export async function createWallet(ctx, owners, threshold) {
  const validated = validateWalletPolicy(owners, threshold)
  const signer = await ctx.provider.getSigner()
  const { factory } = contracts(ctx, signer)
  const tx = await factory.createAccount(validated.owners, validated.threshold)
  const mined = await tx.wait()

  const factoryAddress = getAddress(ctx.deployment.factory)
  let createdEvent = null
  for (const log of mined.logs) {
    if (getAddress(log.address) !== factoryAddress) continue
    try {
      const parsed = factoryIface.parseLog(log)
      if (parsed?.name === 'AccountCreated') {
        createdEvent = parsed
        break
      }
    } catch {
      // Ignore unrelated logs.
    }
  }

  if (!createdEvent) {
    throw createUiError(
      'RPC',
      'Transaction mined, but no AccountCreated log was emitted by WalletFactory.'
    )
  }

  const walletAddress = getAddress(createdEvent.args.account)
  const creator = getAddress(createdEvent.args.creator)
  const details = await inspectWallet(ctx, walletAddress)

  return {
    address: walletAddress,
    creator,
    txHash: mined.hash,
    blockNumber: mined.blockNumber,
    ...details,
  }
}

/**
 * Independently verifies a smart wallet's bytecode, owners, threshold, entryPoint, and nonce.
 */
export async function inspectWallet(ctx, walletAddress) {
  const addr = normalizeEip55(walletAddress)
  if (!addr) {
    throw createUiError('INVALID_INPUT', 'Invalid smart wallet address.')
  }
  const code = await ctx.provider.getCode(addr)
  if (!code || code === '0x') {
    return {
      address: addr,
      verified: false,
      reason: 'No contract bytecode at this address.',
      owners: [],
      threshold: 0,
      entryPoint: null,
      nonce: 0n,
    }
  }

  try {
    const account = new Contract(addr, accountAbi, ctx.provider)
    const ep = new Contract(ctx.deployment.entryPoint, entryPointAbi, ctx.provider)
    const [rawOwners, rawThreshold, rawEntryPoint, rawNonce] = await Promise.all([
      account.getOwners(),
      account.threshold(),
      account.entryPoint(),
      ep.getNonce(addr, 0),
    ])

    const owners = rawOwners.map((o) => getAddress(o))
    const threshold = Number(rawThreshold)
    const entryPoint = getAddress(rawEntryPoint)
    const expectedEp = getAddress(ctx.deployment.entryPoint)
    const policyOk =
      owners.length >= MIN_THRESHOLD &&
      owners.length <= MAX_OWNERS &&
      threshold >= MIN_THRESHOLD &&
      threshold <= owners.length
    const epMatches = entryPoint === expectedEp

    return {
      address: addr,
      verified: epMatches && policyOk,
      reason: !epMatches
        ? `EntryPoint mismatch (${shortAddr(entryPoint)} ≠ ${shortAddr(expectedEp)})`
        : !policyOk
          ? `Unexpected policy (${threshold}-of-${owners.length})`
          : null,
      owners,
      threshold,
      entryPoint,
      nonce: BigInt(rawNonce),
    }
  } catch (cause) {
    return {
      address: addr,
      verified: false,
      reason: cause?.shortMessage || 'Contract does not match IMultiSigAccount getters.',
      owners: [],
      threshold: 0,
      entryPoint: null,
      nonce: 0n,
    }
  }
}

/**
 * Lists wallets from factory.getAccountsByOwner and verifies each one on-chain
 * (since anyone can list an address via the factory).
 */
export async function discoverWallets(ctx, ownerAddress) {
  const { factory } = contracts(ctx, ctx.provider)
  const listed = await factory.getAccountsByOwner(ownerAddress)
  const unique = [...new Set(listed.map((a) => getAddress(a)))]

  // Also fetch AccountCreated logs for creator metadata if available
  const creatorsByAccount = new Map()
  try {
    const fromBlock = Number(ctx.deployment.fromBlock || 0)
    const createdLogs = await factory.queryFilter(factory.filters.AccountCreated(), fromBlock, 'latest')
    for (const log of createdLogs) {
      if (log.args?.account && log.args?.creator) {
        creatorsByAccount.set(getAddress(log.args.account), getAddress(log.args.creator))
      }
    }
  } catch {
    // Non-fatal: creator display is supplemental
  }

  const inspected = await Promise.all(
    unique.map(async (addr) => {
      const info = await inspectWallet(ctx, addr)
      return {
        ...info,
        creator: creatorsByAccount.get(addr) ?? null,
      }
    })
  )
  return inspected
}

export async function fundWalletEth(ctx, amountWei) {
  const signer = await ctx.provider.getSigner()
  const tx = await signer.sendTransaction({ to: ctx.wallet, value: amountWei })
  return tx.wait()
}

export async function fundWalletToken(ctx, amountUnits) {
  const signer = await ctx.provider.getSigner()
  const { token } = contracts(ctx, signer)
  const tx = await token.transfer(ctx.wallet, amountUnits)
  return tx.wait()
}

export async function depositEntryPoint(ctx, amountWei) {
  const signer = await ctx.provider.getSigner()
  const { entryPoint } = contracts(ctx, signer)
  const tx = await entryPoint.depositTo(ctx.wallet, { value: amountWei })
  return tx.wait()
}

export function eventDedupKey(chainId, txHash, logIndex) {
  return `${String(chainId)}:${String(txHash).toLowerCase()}:${String(logIndex)}`
}

function decodeExecutedCall(target, value, data, tokenAddress) {
  const normTarget = getAddress(target)
  const normToken = tokenAddress ? getAddress(tokenAddress) : null
  if (data === '0x' && BigInt(value) > 0n) {
    return { asset: 'ETH', recipient: normTarget, amount: BigInt(value) }
  }
  if (normToken && normTarget === normToken && data && data.length >= 10) {
    try {
      const parsed = tokenIface.parseTransaction({ data })
      if (parsed?.name === 'transfer') {
        return {
          asset: 'TKN',
          recipient: getAddress(parsed.args[0]),
          amount: BigInt(parsed.args[1]),
        }
      }
    } catch {
      // Fallback below
    }
  }
  return { asset: 'CALL', recipient: normTarget, amount: BigInt(value) }
}

/**
 * Queries past on-chain events from deployment.fromBlock for the selected wallet,
 * deduplicated by (chainId, txHash, logIndex).
 */
export async function queryHistory(ctx) {
  if (!ctx?.provider || !ctx?.deployment || !ctx?.wallet) return []
  const chainId = ctx.deployment.chainId || String(ANVIL_CHAIN_ID)
  const fromBlock = Number(ctx.deployment.fromBlock || 0)
  const wallet = getAddress(ctx.wallet)
  const { entryPoint, factory, token, account } = contracts(ctx, ctx.provider)

  const [createdLogs, receivedLogs, executedLogs, userOpLogs, tokenInLogs, tokenOutLogs, depositLogs] =
    await Promise.all([
      factory.queryFilter(factory.filters.AccountCreated(wallet), fromBlock, 'latest').catch(() => []),
      account.queryFilter(account.filters.Received(), fromBlock, 'latest').catch(() => []),
      account.queryFilter(account.filters.Executed(), fromBlock, 'latest').catch(() => []),
      entryPoint
        .queryFilter(entryPoint.filters.UserOperationEvent(null, wallet), fromBlock, 'latest')
        .catch(() => []),
      token.queryFilter(token.filters.Transfer(null, wallet), fromBlock, 'latest').catch(() => []),
      token.queryFilter(token.filters.Transfer(wallet, null), fromBlock, 'latest').catch(() => []),
      entryPoint.queryFilter(entryPoint.filters.Deposited(wallet), fromBlock, 'latest').catch(() => []),
    ])

  const seen = new Map()
  const addEntry = (log, item) => {
    const key = eventDedupKey(chainId, log.transactionHash, log.index)
    if (seen.has(key)) return
    seen.set(key, {
      id: key,
      chainId,
      txHash: log.transactionHash,
      logIndex: log.index,
      blockNumber: log.blockNumber,
      emitter: getAddress(log.address),
      ...item,
    })
  }

  for (const log of createdLogs) {
    addEntry(log, {
      kind: 'AccountCreated',
      tone: 'purple',
      summary: `Wallet created (threshold ${Number(log.args.threshold)})`,
      detail: `Creator ${shortAddr(getAddress(log.args.creator))}`,
    })
  }

  for (const log of receivedLogs) {
    addEntry(log, {
      kind: 'Received',
      tone: 'blue',
      summary: `+${formatTokenAmount(log.args.amount, 18)} ETH received`,
      detail: `From ${shortAddr(getAddress(log.args.sender))}`,
      amount: BigInt(log.args.amount),
    })
  }

  for (const log of depositLogs) {
    addEntry(log, {
      kind: 'Deposited',
      tone: 'purple',
      summary: `EntryPoint deposit updated`,
      detail: `Total deposit ${formatTokenAmount(log.args.totalDeposit, 18)} ETH`,
      amount: BigInt(log.args.totalDeposit),
    })
  }

  for (const log of executedLogs) {
    const decoded = decodeExecutedCall(
      log.args.target,
      log.args.value,
      log.args.data,
      ctx.deployment.demoToken
    )
    addEntry(log, {
      kind: 'Executed',
      tone: 'pink',
      summary:
        decoded.asset === 'CALL'
          ? `Executed call to ${shortAddr(decoded.recipient)}`
          : `Sent ${formatTokenAmount(decoded.amount, 18)} ${decoded.asset}`,
      detail: `To ${shortAddr(decoded.recipient)}`,
      amount: decoded.amount,
    })
  }

  for (const log of userOpLogs) {
    const ok = Boolean(log.args.success)
    addEntry(log, {
      kind: 'UserOperationEvent',
      tone: ok ? 'pink' : 'error',
      summary: ok
        ? `UserOp succeeded (nonce ${BigInt(log.args.nonce).toString()})`
        : `UserOp inner execution failed (nonce ${BigInt(log.args.nonce).toString()})`,
      detail: `Gas cost ${formatTokenAmount(log.args.actualGasCost, 18)} ETH (${BigInt(log.args.actualGasUsed).toString()} gas) · ${shortHash(log.args.userOpHash)}`,
      userOpHash: log.args.userOpHash,
      success: ok,
      actualGasCost: BigInt(log.args.actualGasCost),
      actualGasUsed: BigInt(log.args.actualGasUsed),
    })
  }

  for (const log of tokenInLogs) {
    addEntry(log, {
      kind: 'Transfer',
      tone: 'blue',
      summary: `+${formatTokenAmount(log.args.value, 18)} TKN received`,
      detail: `From ${shortAddr(getAddress(log.args.from))}`,
      amount: BigInt(log.args.value),
    })
  }

  for (const log of tokenOutLogs) {
    addEntry(log, {
      kind: 'Transfer',
      tone: 'pink',
      summary: `-${formatTokenAmount(log.args.value, 18)} TKN transferred`,
      detail: `To ${shortAddr(getAddress(log.args.to))}`,
      amount: BigInt(log.args.value),
    })
  }

  return [...seen.values()].sort((a, b) => {
    if (b.blockNumber !== a.blockNumber) return b.blockNumber - a.blockNumber
    return b.logIndex - a.logIndex
  })
}

/**
 * v1 contract export:
 * subscribe(ctx, onChange) -> async cleanup
 * onChange receives { kind, blockNumber }
 * Uses event listeners on the active provider/contracts and guarantees full disposal.
 */
export function subscribe(ctx, onChange) {
  if (!ctx?.provider || !ctx?.deployment || !ctx?.wallet) {
    return async () => {}
  }

  const wallet = getAddress(ctx.wallet)
  const { entryPoint, token, account } = contracts(ctx, ctx.provider)
  const chainId = ctx.deployment.chainId || String(ANVIL_CHAIN_ID)
  const seenKeys = new Set()
  let disposed = false

  const emit = (kind, payload) => {
    if (disposed) return
    const log = payload?.log ?? payload
    const txHash = log?.transactionHash
    const logIndex = log?.index
    if (txHash !== undefined && logIndex !== undefined) {
      const key = eventDedupKey(chainId, txHash, logIndex)
      if (seenKeys.has(key)) return
      seenKeys.add(key)
    }
    const blockNumber = typeof log?.blockNumber === 'number' ? log.blockNumber : null
    onChange({ kind, blockNumber })
  }

  const receivedFilter = account.filters.Received()
  const executedFilter = account.filters.Executed()
  const userOpFilter = entryPoint.filters.UserOperationEvent(null, wallet)
  const depositedFilter = entryPoint.filters.Deposited(wallet)
  const tokenInFilter = token.filters.Transfer(null, wallet)
  const tokenOutFilter = token.filters.Transfer(wallet, null)

  const onReceived = (...args) => emit('Received', args[args.length - 1])
  const onExecuted = (...args) => emit('Executed', args[args.length - 1])
  const onUserOp = (...args) => emit('UserOperationEvent', args[args.length - 1])
  const onDeposited = (...args) => emit('Deposited', args[args.length - 1])
  const onTokenIn = (...args) => emit('Transfer', args[args.length - 1])
  const onTokenOut = (...args) => emit('Transfer', args[args.length - 1])

  account.on(receivedFilter, onReceived)
  account.on(executedFilter, onExecuted)
  entryPoint.on(userOpFilter, onUserOp)
  entryPoint.on(depositedFilter, onDeposited)
  token.on(tokenInFilter, onTokenIn)
  token.on(tokenOutFilter, onTokenOut)

  return async () => {
    if (disposed) return
    disposed = true
    try {
      await Promise.all([
        account.off(receivedFilter, onReceived),
        account.off(executedFilter, onExecuted),
        entryPoint.off(userOpFilter, onUserOp),
        entryPoint.off(depositedFilter, onDeposited),
        token.off(tokenInFilter, onTokenIn),
        token.off(tokenOutFilter, onTokenOut),
      ])
    } catch {
      // Ignore cleanup errors if provider already closed.
    }
  }
}

/**
 * Decodes callData of the Phase 0 read-only fixture purely for display (no signing/hashing).
 */
export function decodeFixtureCallData(callData) {
  const parsed = accountIface.parseTransaction({ data: callData })
  if (!parsed || parsed.name !== 'execute') return null
  return {
    fn: 'execute(address,uint256,bytes)',
    target: getAddress(parsed.args[0]),
    value: BigInt(parsed.args[1]),
    data: parsed.args[2],
  }
}

/**
 * Maps M2 module errors and EIP-1193 / MetaMask errors into clear, actionable UI messages.
 */
export function mapError(error) {
  if (!error) {
    return { code: 'UNKNOWN', title: 'Unknown error', message: 'An unexpected error occurred.', action: '' }
  }

  const rawCode = error.code ?? error?.info?.error?.code ?? error?.error?.code
  const rawMsg = error.shortMessage || error.message || String(error)

  if (rawCode === 'NO_EXTENSION') {
    return {
      code: 'NO_EXTENSION',
      title: 'MetaMask not detected',
      message: rawMsg,
      action: 'Install MetaMask in a dedicated Chrome profile and reload this page.',
    }
  }

  if (rawCode === 4001 || rawCode === 'ACTION_REJECTED') {
    return {
      code: 'ACTION_REJECTED',
      title: 'Rejected by user',
      message: 'You declined the MetaMask request. No state was changed and any active proposal remains intact.',
      action: 'Retry when ready.',
    }
  }

  if (rawCode === 4902) {
    return {
      code: 'WRONG_CHAIN',
      title: 'Local Anvil network missing',
      message: 'Chain 31337 (0x7a69) is not configured in MetaMask yet.',
      action: 'Approve adding Anvil (http://127.0.0.1:8545, chain ID 31337) in MetaMask.',
    }
  }

  if (rawCode === -32002) {
    return {
      code: 'PENDING_PROMPT',
      title: 'MetaMask prompt already open',
      message: 'A MetaMask request is already waiting for your response.',
      action: 'Open the MetaMask extension popup and approve or reject it.',
    }
  }

  const mapByCode = {
    DOMAIN: {
      title: 'Network or wallet domain mismatch',
      action:
        'Verify MetaMask is on chain 31337, the right smart wallet is selected, and contracts are deployed after any Anvil reset.',
    },
    INVALID_PROPOSAL: {
      title: 'Invalid or tampered proposal',
      action: 'Reject this file. It was modified, uses an unsupported call, or is not a valid v1 proposal.',
    },
    STALE_NONCE: {
      title: 'Stale nonce (AA25)',
      action: 'This wallet has moved past this nonce. Discard the old proposal and prepare a new one.',
    },
    INVALID_SIGNATURE: {
      title: 'Invalid signature (AA24)',
      action: 'Signature failed verification (non-owner, duplicate, wrong order, or mismatched hash). Do not count it.',
    },
    INSUFFICIENT_SIGNATURES: {
      title: 'More approvals required',
      action: 'Collect M distinct valid owner approvals before submitting.',
    },
    INSUFFICIENT_FUNDS: {
      title: 'Insufficient funds or gas deposit (AA21)',
      action:
        error.required !== undefined
          ? `Deposit at least ${formatTokenAmount(error.required, 18)} ETH to EntryPoint (or fund the wallet asset balance) and retry.`
          : 'Fund the wallet or top up its EntryPoint gas deposit before continuing.',
    },
    ESTIMATION: {
      title: 'Gas estimation failed',
      action: error.reason
        ? `Bundler simulation reverted with ${error.reason}. Check transfer inputs, fixture limits, or raise limits above recommended.`
        : 'Adjust transfer details or ensure gas limits are at least the recommended minimum.',
    },
    BUNDLER: {
      title: 'Bundler unavailable',
      action:
        'Ensure `npm run bundler` is running locally behind the Vite /bundler proxy. If you already submitted, resume via receipt polling.',
    },
    RPC: {
      title: 'RPC read/write failed',
      action: 'Check that `npm run chain` (Anvil on 127.0.0.1:8545) is running and retry.',
    },
    INVALID_POLICY: {
      title: 'Invalid wallet policy',
      action: 'Use 2 ≤ M ≤ N ≤ 10 with unique, non-zero Ethereum addresses.',
    },
    INVALID_OWNER: {
      title: 'Invalid owner address',
      action: 'Check for typos, duplicates, or the zero address.',
    },
    INVALID_INPUT: {
      title: 'Invalid input',
      action: 'Review the highlighted field values.',
    },
    DISCONNECTED: {
      title: 'Wallet disconnected',
      action: 'Unlock MetaMask and reconnect an account.',
    },
  }

  const matched = mapByCode[rawCode]
  if (matched) {
    return {
      code: rawCode,
      title: matched.title,
      message: rawMsg,
      action: matched.action,
      reason: error.reason ?? null,
      required: error.required,
      deposit: error.deposit,
      available: error.available,
    }
  }

  // Fallback inspection for AA codes in raw bundler strings
  if (/AA25/i.test(rawMsg)) {
    return {
      code: 'STALE_NONCE',
      title: 'Stale nonce (AA25)',
      message: rawMsg,
      action: 'Discard this proposal and prepare a fresh one at the current nonce.',
    }
  }
  if (/AA24/i.test(rawMsg)) {
    return {
      code: 'INVALID_SIGNATURE',
      title: 'Invalid signature (AA24)',
      message: rawMsg,
      action: 'Verify all signers are current owners and signatures are canonical.',
    }
  }
  if (/AA21/i.test(rawMsg)) {
    return {
      code: 'INSUFFICIENT_FUNDS',
      title: 'Prefund shortfall (AA21)',
      message: rawMsg,
      action: 'Top up the EntryPoint deposit via depositTo before submitting.',
    }
  }

  return {
    code: String(rawCode || 'ERROR'),
    title: 'Operation failed',
    message: rawMsg,
    action: 'Inspect the message above and verify local chain/MetaMask status.',
    reason: error.reason ?? null,
  }
}

export { accountIface, factoryIface, tokenIface, entryPointIface }

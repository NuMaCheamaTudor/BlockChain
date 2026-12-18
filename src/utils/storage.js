/**
 * Local persistence for off-chain draft proposals and pending userOpHash tracking.
 *
 * Keyed by chainId + deployment fingerprint (including genesis block0Hash), so an Anvil
 * chain reset automatically invalidates stale local approvals and pending hashes.
 * Off-chain drafts are kept strictly separate from on-chain history.
 */

const PREFIX = 'msig:v1:'
const META_KEY = `${PREFIX}session-fingerprint`

export function buildFingerprint({ chainId, deployment, block0Hash }) {
  if (!deployment) return null
  return [
    String(chainId ?? deployment.chainId ?? ''),
    deployment.entryPoint?.toLowerCase() ?? '',
    deployment.factory?.toLowerCase() ?? '',
    deployment.demoToken?.toLowerCase() ?? '',
    block0Hash ?? 'no-block0',
  ].join('|')
}

function safeStorage() {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null
  } catch {
    return null
  }
}

/**
 * If Anvil was reset or deployment changed, purge all previous local proposals & pending hashes.
 * Returns true if stale state was cleared.
 */
export function reconcileChainFingerprint(fingerprint) {
  const store = safeStorage()
  if (!store || !fingerprint) return false
  const prev = store.getItem(META_KEY)
  if (prev && prev !== fingerprint) {
    clearAllLocalState()
    store.setItem(META_KEY, fingerprint)
    return true
  }
  store.setItem(META_KEY, fingerprint)
  return false
}

export function clearAllLocalState() {
  const store = safeStorage()
  if (!store) return
  const toRemove = []
  for (let i = 0; i < store.length; i += 1) {
    const key = store.key(i)
    if (key && key.startsWith(PREFIX)) toRemove.push(key)
  }
  for (const key of toRemove) store.removeItem(key)
}

function walletKey(kind, fingerprint, wallet) {
  return `${PREFIX}${kind}:${fingerprint}:${String(wallet || '').toLowerCase()}`
}

export function savePendingOp(fingerprint, wallet, pending) {
  const store = safeStorage()
  if (!store || !fingerprint || !wallet) return
  const key = walletKey('pending', fingerprint, wallet)
  if (!pending) {
    store.removeItem(key)
    return
  }
  const serialized = JSON.stringify(pending, (_, v) => (typeof v === 'bigint' ? v.toString() : v))
  store.setItem(key, serialized)
}

export function loadPendingOp(fingerprint, wallet) {
  const store = safeStorage()
  if (!store || !fingerprint || !wallet) return null
  const raw = store.getItem(walletKey('pending', fingerprint, wallet))
  if (!raw) return null
  try {
    return JSON.parse(raw)
  } catch {
    return null
  }
}

export function saveLocalProposal(fingerprint, wallet, proposal) {
  const store = safeStorage()
  if (!store || !fingerprint || !wallet) return
  const key = walletKey('draft', fingerprint, wallet)
  if (!proposal) {
    store.removeItem(key)
    return
  }
  store.setItem(key, JSON.stringify(proposal))
}

export function loadLocalProposal(fingerprint, wallet) {
  const store = safeStorage()
  if (!store || !fingerprint || !wallet) return null
  const raw = store.getItem(walletKey('draft', fingerprint, wallet))
  if (!raw) return null
  try {
    return JSON.parse(raw)
  } catch {
    return null
  }
}

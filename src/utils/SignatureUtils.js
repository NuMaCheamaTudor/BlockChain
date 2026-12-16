// M2 · Owner approvals for the multisig account (integration contract v1). Browser-safe: ethers only.
// Owners approve the 32-byte UserOperation hash with EIP-191 personal_sign. The account recovers each
// 65-byte r || s || v from toEthSignedMessageHash(hash) and requires owners in strictly ascending order.
// No private key is ever requested, derived or stored here.
import { concat, getAddress, getBytes, hashMessage, recoverAddress } from 'ethers'

const HALF_N = 0x7fffffffffffffffffffffffffffffff5d576e7357a4501ddfe92f46681b20a0n
const BYTES32 = /^0x[0-9a-f]{64}$/
const SIGNATURE = /^0x[0-9a-f]{130}$/
const MAX_OWNERS = 10

function fail(code, message, cause) {
  return Object.assign(new Error(message, cause === undefined ? undefined : { cause }), { code })
}

const isAddress = value => {
  try {
    return typeof value === 'string' && /^0x[0-9a-fA-F]{40}$/.test(value) && getAddress(value) === value
  } catch {
    return false
  }
}

function checkHash(hash) {
  if (typeof hash !== 'string' || !BYTES32.test(hash)) throw fail('INVALID_PROPOSAL', 'userOpHash must be 32 lowercase hex bytes')
}

function checkPolicy(owners, threshold) {
  if (!Array.isArray(owners) || owners.length > MAX_OWNERS || !owners.every(isAddress) ||
    new Set(owners).size !== owners.length || !Number.isInteger(threshold) || threshold < 2 || threshold > owners.length) {
    throw fail('DOMAIN', 'Wallet policy must be 2 ≤ threshold ≤ owners ≤ 10 with unique EIP-55 owners')
  }
}

// Mirrors the account: exactly 65 bytes, v 27 or 28, nonzero r and s, s in the lower half order.
// ethers alone would also accept v 0/1 and recover a different address than the contract.
function recoverApproval(hash, approval) {
  if (approval === null || typeof approval !== 'object' || Array.isArray(approval) ||
    Object.keys(approval).length !== 2 || !Object.hasOwn(approval, 'signer') || !Object.hasOwn(approval, 'signature')) {
    throw fail('INVALID_SIGNATURE', 'An approval has exactly signer and signature')
  }
  const { signer, signature } = approval
  if (!isAddress(signer)) throw fail('INVALID_SIGNATURE', 'Approval signer must be an EIP-55 address')
  if (typeof signature !== 'string' || !SIGNATURE.test(signature)) {
    throw fail('INVALID_SIGNATURE', `Signature from ${signer} must be 65 lowercase hex bytes`)
  }
  const r = BigInt(signature.slice(0, 66))
  const s = BigInt('0x' + signature.slice(66, 130))
  const v = parseInt(signature.slice(130), 16)
  if ((v !== 27 && v !== 28) || r === 0n || s === 0n || s > HALF_N) {
    throw fail('INVALID_SIGNATURE', `Signature from ${signer} is not canonical (v 27/28, low s)`)
  }
  let recovered
  try {
    recovered = recoverAddress(hashMessage(getBytes(hash)), signature)
  } catch (cause) {
    throw fail('INVALID_SIGNATURE', `Signature from ${signer} cannot be recovered`, cause)
  }
  if (recovered !== signer) throw fail('INVALID_SIGNATURE', `Signature does not belong to ${signer}`)
  return recovered
}

const ascending = (a, b) => BigInt(a.signer) < BigInt(b.signer) ? -1 : 1

/**
 * Asks the connected signer (ethers BrowserProvider signer for MetaMask) to personal_sign the raw
 * 32 bytes of hash. User rejection (4001 / ACTION_REJECTED) propagates unchanged.
 * @returns {Promise<{signer: string, signature: string}>}
 */
export async function signApproval(signer, hash) {
  checkHash(hash)
  const address = getAddress(await signer.getAddress())
  const signature = (await signer.signMessage(getBytes(hash))).toLowerCase()
  const approval = { signer: address, signature }
  recoverApproval(hash, approval)
  return approval
}

/**
 * Validates 0…threshold approvals of hash in the supplied order: canonical encoding, recovery equal to
 * the claimed signer, current ownership, no duplicates and strictly ascending signer addresses.
 * @returns {{signer: string, signature: string}[]} copies in supplied order
 */
export function verifyApprovals(hash, approvals, owners, threshold) {
  checkHash(hash)
  checkPolicy(owners, threshold)
  if (!Array.isArray(approvals)) throw fail('INVALID_SIGNATURE', 'Approvals must be an array')
  if (approvals.length > threshold) throw fail('INVALID_SIGNATURE', `At most ${threshold} approvals are allowed`)
  let previous = 0n
  return approvals.map(approval => {
    const signer = recoverApproval(hash, approval)
    if (!owners.includes(signer)) throw fail('INVALID_SIGNATURE', `${signer} is not an owner of this wallet`)
    const value = BigInt(signer)
    if (value === previous) throw fail('INVALID_SIGNATURE', `Duplicate approval from ${signer}`)
    if (value < previous) throw fail('INVALID_SIGNATURE', 'Approvals must be sorted by ascending signer address')
    previous = value
    return { signer, signature: approval.signature }
  })
}

/**
 * Returns a new proposal with approval inserted in ascending signer order. Rejects an approval for a
 * different hash, from a non-owner or from an owner who already approved, and rejects past threshold.
 * Never mutates its input. The proposal itself must come from prepare or importProposal.
 */
export function addApproval(proposal, approval, owners, threshold) {
  const existing = verifyApprovals(proposal.userOpHash, proposal.signatures, owners, threshold)
  const [added] = verifyApprovals(proposal.userOpHash, [approval], owners, threshold)
  if (existing.some(a => a.signer === added.signer)) throw fail('INVALID_SIGNATURE', `Duplicate approval from ${added.signer}`)
  if (existing.length >= threshold) throw fail('INVALID_SIGNATURE', 'The threshold is already reached')
  return { ...proposal, userOperation: { ...proposal.userOperation }, signatures: [...existing, added].sort(ascending) }
}

/** Concatenates exactly threshold validated approvals, without offsets or separators. */
export function encodeSignatures(proposal, owners, threshold) {
  const approvals = verifyApprovals(proposal.userOpHash, proposal.signatures, owners, threshold)
  if (approvals.length !== threshold) {
    throw fail('INSUFFICIENT_SIGNATURES', `${approvals.length} of ${threshold} required approvals`)
  }
  return concat(approvals.map(a => a.signature))
}

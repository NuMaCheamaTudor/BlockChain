import { CID } from 'multiformats/cid'
import { code as rawCode } from 'multiformats/codecs/raw'
import { sha256 } from 'multiformats/hashes/sha2'

export const RECEIPT_ARCHIVE_PATH = '/api/receipt-archive'
export const MAX_RECEIPT_BYTES = 1024
export const isHash = (value) => typeof value === 'string' && /^0x[0-9a-f]{64}$/.test(value)

export function parseReceiptCid(value) {
  if (typeof value !== 'string' || !/^b[a-z2-7]{58}$/.test(value)) throw Error('Enter a receipt CID.')
  const cid = CID.parse(value)
  if (cid.toString() !== value || cid.version !== 1 || cid.code !== rawCode ||
    cid.multihash.code !== sha256.code || cid.multihash.size !== 32) throw Error('Enter a receipt CID.')
  return cid
}

export async function receiptCid(bytes) {
  return CID.createV1(rawCode, await sha256.digest(bytes)).toString()
}

const isUnsigned = (value) => typeof value === 'string' && /^(0|[1-9][0-9]{0,77})$/.test(value)
const RECEIPT_FIELDS = [
  'schemaVersion', 'chainId', 'blockHash', 'transactionHash', 'userOpHash', 'wallet',
  'nonce', 'success', 'actualGasCost', 'actualGasUsed',
]

export async function verifyArchivedReceipt(cid, bytes) {
  parseReceiptCid(cid)
  if (bytes.length > MAX_RECEIPT_BYTES || await receiptCid(bytes) !== cid) {
    throw Error('Retrieved bytes do not match the receipt CID.')
  }
  const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  if (!value || Object.keys(value).length !== RECEIPT_FIELDS.length ||
    !RECEIPT_FIELDS.every((key) => Object.hasOwn(value, key)) ||
    value.schemaVersion !== 1 || value.chainId !== '31337' || typeof value.success !== 'boolean' ||
    ![value.blockHash, value.transactionHash, value.userOpHash].every(isHash) ||
    typeof value.wallet !== 'string' || !/^0x[0-9a-fA-F]{40}$/.test(value.wallet) ||
    ![value.nonce, value.actualGasCost, value.actualGasUsed].every(isUnsigned)) {
    throw Error('The CID does not contain a wallet receipt.')
  }
  return value
}

async function request(path, options) {
  const response = await fetch(RECEIPT_ARCHIVE_PATH + path, { ...options, signal: AbortSignal.timeout(12_000) })
    .catch(() => { throw Error('Receipt storage is unavailable. Try again when local Kubo is running.') })
  if (!response.headers.get('content-type')?.includes('application/json')) {
    throw Error('Receipt storage is unavailable. Use the local Vite app.')
  }
  if (!response.ok) {
    const problem = await response.json().catch(() => null)
    throw Error(problem?.error || 'Receipt storage is unavailable.')
  }
  return response
}

export async function loadArchivedReceipt(cid) {
  parseReceiptCid(cid)
  const response = await request(`/${cid}`)
  return verifyArchivedReceipt(cid, new Uint8Array(await response.arrayBuffer()))
}

export async function archiveReceipt(transactionHash, userOpHash) {
  const response = await request('', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ transactionHash, userOpHash }),
  })
  const { cid } = await response.json()
  const receipt = await loadArchivedReceipt(cid)
  if (receipt.transactionHash !== transactionHash || receipt.userOpHash !== userOpHash) {
    throw Error('The archived receipt belongs to a different operation.')
  }
  return { cid, receipt }
}

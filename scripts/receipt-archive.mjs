import { Interface } from 'ethers'
import entryPointAbi from '../src/contracts/abi/EntryPoint.json' with { type: 'json' }
import {
  isHash, MAX_RECEIPT_BYTES, parseReceiptCid, RECEIPT_ARCHIVE_PATH, receiptCid, verifyArchivedReceipt,
} from '../src/utils/receiptArchive.js'

const ENTRY_POINT = '0x4337084d9e255ff0702461cf8895ce9e3b5ff108'
const entryPoint = new Interface(entryPointAbi)
const userOperationEvent = entryPoint.getEvent('UserOperationEvent')
const MAX_SELECTOR_BYTES = 256

class ArchiveError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

function loopbackUrl(port) {
  if (!/^\d+$/.test(String(port)) || Number(port) < 1 || Number(port) > 65535) throw Error('Invalid loopback port.')
  return `http://127.0.0.1:${Number(port)}`
}

async function readSelectors(req) {
  if (req.headers['content-type'] !== 'application/json') throw new ArchiveError(415, 'Use JSON receipt identifiers.')
  const chunks = []
  let size = 0
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length
    if (size > MAX_SELECTOR_BYTES) {
      req.resume()
      throw new ArchiveError(413, 'Receipt request is too large.')
    }
    chunks.push(chunk)
  }
  let value
  try { value = JSON.parse(Buffer.concat(chunks).toString('utf8')) } catch {
    throw new ArchiveError(400, 'Invalid receipt identifiers.')
  }
  if (!value || Object.keys(value).length !== 2 || !isHash(value.transactionHash) || !isHash(value.userOpHash)) {
    throw new ArchiveError(400, 'Provide only the bundle transaction hash and mined UserOperation hash.')
  }
  return value
}

async function readReceipt(anvil, { transactionHash, userOpHash }) {
  const call = async (method, params = []) => {
    try {
      const response = await fetch(anvil, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, redirect: 'error',
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(5_000),
      })
      const data = await response.json()
      if (!response.ok || data.error || !Object.hasOwn(data, 'result')) throw Error()
      return data.result
    } catch {
      throw new ArchiveError(503, 'Local Anvil is unavailable.')
    }
  }
  const [chainId, receipt] = await Promise.all([
    call('eth_chainId'),
    call('eth_getTransactionReceipt', [transactionHash]),
  ])
  if (chainId !== '0x7a69') throw new ArchiveError(503, 'Receipt archive requires local Anvil chain 31337.')
  const log = receipt?.to?.toLowerCase() === ENTRY_POINT && receipt.status === '0x1' &&
    receipt.transactionHash === transactionHash && receipt.logs.find((item) =>
    item.address.toLowerCase() === ENTRY_POINT && item.topics[0] === userOperationEvent.topicHash &&
    item.topics[1] === userOpHash)
  if (!log) throw new ArchiveError(404, 'No matching mined EntryPoint operation.')
  const args = entryPoint.decodeEventLog(userOperationEvent, log.data, log.topics)
  return {
    schemaVersion: 1, chainId: '31337', blockHash: receipt.blockHash, transactionHash, userOpHash,
    wallet: args.sender, nonce: args.nonce.toString(), success: args.success,
    actualGasCost: args.actualGasCost.toString(), actualGasUsed: args.actualGasUsed.toString(),
  }
}

export function receiptArchive({ anvilPort = 8545, kuboPort = 5001 } = {}) {
  const anvil = loopbackUrl(anvilPort)
  const kubo = loopbackUrl(kuboPort)
  const callKubo = async (method, query, body) => {
    try {
      return await fetch(`${kubo}/api/v0/${method}?${new URLSearchParams(query)}`, {
        method: 'POST', body, redirect: 'error', signal: AbortSignal.timeout(5_000),
      })
    } catch {
      throw new ArchiveError(503, 'Local Kubo is unavailable. Start the receipt archive daemon and retry.')
    }
  }

  const archive = async (req) => {
    const selectors = await readSelectors(req)
    const receipt = await readReceipt(anvil, selectors)
    const bytes = new TextEncoder().encode(JSON.stringify(receipt))
    const expected = await receiptCid(bytes)
    await verifyArchivedReceipt(expected, bytes)
    const payload = new FormData()
    payload.append('file', new Blob([bytes], { type: 'application/json' }), 'receipt.json')
    const response = await callKubo('add', { 'cid-version': '1', 'raw-leaves': 'true', pin: 'true' }, payload)
    if (!response.ok) throw new ArchiveError(502, 'Local Kubo could not archive the receipt.')
    const { Hash } = await response.json()
    if (Hash !== expected) throw new ArchiveError(502, 'Local Kubo returned an unexpected receipt CID.')
    return expected
  }

  const retrieve = async (cid) => {
    try { parseReceiptCid(cid) } catch {
      throw new ArchiveError(400, 'Enter a receipt CID.')
    }
    const response = await callKubo('cat', { arg: cid, length: String(MAX_RECEIPT_BYTES + 1) })
    if (!response.ok) throw new ArchiveError(404, 'This receipt CID is unavailable from local Kubo.')
    const bytes = new Uint8Array(await response.arrayBuffer())
    try { await verifyArchivedReceipt(cid, bytes) } catch {
      throw new ArchiveError(422, 'The stored content does not match a valid wallet receipt.')
    }
    return bytes
  }

  const handler = async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Content-Type', 'application/json')
    try {
      if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress) ||
        !/^(?:127\.0\.0\.1|localhost)(?::\d+)?$/.test(req.headers.host || '') ||
        ['cross-site', 'same-site'].includes(req.headers['sec-fetch-site']) ||
        (req.headers.origin && req.headers.origin !== `http://${req.headers.host}`) ||
        (req.method === 'POST' && !req.headers.origin)) {
        throw new ArchiveError(403, 'Receipt storage accepts same-origin local requests only.')
      }
      if (req.method === 'POST' && req.url === '/') {
        res.end(JSON.stringify({ cid: await archive(req) }))
        return
      }
      if (req.method === 'GET' && req.url?.startsWith('/')) {
        res.end(await retrieve(req.url.slice(1)))
        return
      }
      throw new ArchiveError(405, 'Unsupported receipt archive request.')
    } catch (error) {
      res.statusCode = error.status ?? 502
      res.end(JSON.stringify({ error: error instanceof ArchiveError ? error.message : 'Receipt storage is unavailable.' }))
    }
  }
  const mount = (server) => { server.middlewares.use(RECEIPT_ARCHIVE_PATH, handler) }
  return { name: 'local-receipt-archive', configureServer: mount, configurePreviewServer: mount }
}

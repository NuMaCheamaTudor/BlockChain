import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { createServer } from 'vite'
import { RECEIPT_ARCHIVE_PATH, verifyArchivedReceipt } from '../src/utils/receiptArchive.js'
import { port } from './local.mjs'
import { receiptArchive } from './receipt-archive.mjs'

/** Exercises the Vite boundary and a disposable Kubo daemon against a real mined operation. */
export async function checkIpfs(anvilUrl, mined) {
  const kuboPort = await port()
  const serverPort = await port()
  const repo = await mkdtemp(join(tmpdir(), 'wallet-kubo-'))
  const env = { ...process.env, IPFS_PATH: repo }
  const ipfs = (...args) => execFileSync('ipfs', args, { env })
  const kubo = `http://127.0.0.1:${kuboPort}/api/v0`
  let server, daemon
  const stopKubo = async () => {
    if (!daemon || daemon.exitCode !== null || daemon.signalCode !== null) return
    const closed = once(daemon, 'exit')
    daemon.kill()
    await closed
  }
  try {
    ipfs('init', '--profile=server')
    ipfs('config', 'Addresses.API', `/ip4/127.0.0.1/tcp/${kuboPort}`)
    ipfs('config', 'Addresses.Gateway', '')
    daemon = spawn('ipfs', ['daemon', '--offline'], { env, stdio: ['ignore', 'ignore', 'inherit'] })
    let version
    for (let i = 0; i < 80 && !version && daemon.exitCode === null; i++) {
      try {
        const response = await fetch(`${kubo}/version`, { method: 'POST', signal: AbortSignal.timeout(1_000) })
        if (response.ok) version = (await response.json()).Version
      } catch { /* Wait for the loopback API to bind. */ }
      if (!version) await sleep(250)
    }
    assert(version, 'Disposable Kubo did not start')
    server = await createServer({
      configFile: false,
      plugins: [receiptArchive({ anvilPort: new URL(anvilUrl).port, kuboPort })],
      server: { host: '127.0.0.1', port: serverPort, strictPort: true, watch: null },
    })
    await server.listen()
    const origin = `http://127.0.0.1:${serverPort}`
    const endpoint = origin + RECEIPT_ARCHIVE_PATH
    const identifiers = { transactionHash: mined.txHash, userOpHash: mined.hash }
    const post = (body, sender = origin) => fetch(endpoint, {
      method: 'POST', headers: { Origin: sender, 'Content-Type': 'application/json' },
      body: JSON.stringify(body), signal: AbortSignal.timeout(12_000),
    })

    assert.equal((await post(identifiers, 'https://other.invalid')).status, 403)
    assert.equal((await post({ ...identifiers, extra: 'unexpected' })).status, 400)
    assert.equal((await post({ ...identifiers, userOpHash: '0x' + '00'.repeat(32) })).status, 404)
    const stored = await post(identifiers)
    assert.equal(stored.status, 200, await (stored.ok ? Promise.resolve('') : stored.text()))
    const { cid } = await stored.json()
    const loaded = await fetch(`${endpoint}/${cid}`, { signal: AbortSignal.timeout(12_000) })
    assert.equal(loaded.status, 200)
    const bytes = new Uint8Array(await loaded.arrayBuffer())
    const receipt = await verifyArchivedReceipt(cid, bytes)
    assert.equal(receipt.transactionHash, mined.txHash)
    assert.equal(receipt.userOpHash, mined.hash)
    assert.equal(receipt.actualGasCost, String(mined.actualGasCost))
    assert.equal(receipt.success, true)
    const mutated = bytes.slice()
    mutated[0] ^= 1
    await assert.rejects(verifyArchivedReceipt(cid, mutated), /do not match/)

    const pin = await fetch(`${kubo}/pin/ls?arg=${cid}`, { method: 'POST' }).then((response) => response.json())
    assert(pin.Keys?.[cid], 'Kubo did not pin the archived receipt')
    await stopKubo()
    assert.equal((await fetch(`${endpoint}/${cid}`)).status, 503)
    console.log(`Kubo ${version}: archived, pinned, retrieved and verified ${cid}`)
  } finally {
    await server?.close()
    await stopKubo()
    await rm(repo, { recursive: true, force: true })
  }
}

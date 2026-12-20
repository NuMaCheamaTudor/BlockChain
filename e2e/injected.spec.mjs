// Compiled React UI on the real stack with an injected EIP-1193 TEST BRIDGE to Anvil's unlocked accounts.
// This is not MetaMask: it proves the UI, contracts, Alto and Kubo end to end on every pull request.
// The real extension is exercised separately in metamask.spec.mjs.
import { test, expect } from '@playwright/test'
import { Contract, parseEther } from 'ethers'
import {
  button, chain, connectedAs, createWallet, exportProposal, fundWallet, importProposal, importVerified, nav,
  prepareProposal, selectWallet, signButton, submitButton,
} from './app.mjs'

let c, owners, outsider, recipient
const errors = []

test.beforeAll(async () => {
  c = await chain()
  const accounts = await c.provider.listAccounts()
  owners = accounts.slice(1, 4).map(s => s.address)
  outsider = accounts[4].address
  recipient = accounts[5].address
})
test.afterAll(() => c?.provider.destroy())

async function ownerPage(browser, address, viewport = { width: 1440, height: 900 }) {
  const context = await browser.newContext({ viewport, acceptDownloads: true })
  const page = await context.newPage()
  page.on('pageerror', err => errors.push(err.message))
  await page.addInitScript(({ address, rpc }) => {
    let signer = address
    let rejectNext = false
    const listeners = new Map()
    window.ethereum = {
      isTestBridge: true,
      async request({ method, params = [] }) {
        if (['eth_requestAccounts', 'eth_accounts'].includes(method)) return signer ? [signer] : []
        if (method === 'personal_sign' && rejectNext) {
          rejectNext = false
          throw Object.assign(new Error('User rejected the request.'), { code: 4001 })
        }
        const { result, error } = await fetch(rpc, {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
        }).then(res => res.json())
        if (error) throw Object.assign(new Error(error.message), error)
        return result
      },
      on(event, fn) { if (!listeners.has(event)) listeners.set(event, new Set()); listeners.get(event).add(fn) },
      removeListener(event, fn) { listeners.get(event)?.delete(fn) },
    }
    window.__switchAccount = next => { signer = next; for (const fn of listeners.get('accountsChanged') ?? []) fn(next ? [next] : []) }
    window.__rejectNextSignature = () => { rejectNext = true }
  }, { address, rpc: 'http://127.0.0.1:8545' })
  await page.goto('/')
  await button(page, 'Connect MetaMask').click()
  await expect(connectedAs(page, address)).toBeVisible()
  return page
}

test('two owners move ETH and TKN through Alto; threshold, rejection, failure, oracle, IPFS and layout', async ({ browser }) => {
  const [A, B, C] = owners
  const pageA = await ownerPage(browser, A)
  let wallet

  await test.step('factory creates a 2-of-3 wallet discoverable by every owner', async () => {
    wallet = await createWallet(pageA, [A, B, C])
    const account = await c.account(wallet)
    expect(await account.threshold()).toBe(2n)
    expect([...(await account.getOwners())]).toEqual([A, B, C])
    expect(await c.factory.getAccountsByOwner(B)).toContain(wallet)
    test.info().annotations.push({ type: 'wallet', description: wallet })
  })

  await test.step('funding updates balances and shows the simulated ETH/USD estimate', async () => {
    await fundWallet(pageA)
    expect(await c.provider.getBalance(wallet)).toBe(parseEther('0.05'))
    expect(await c.token.balanceOf(wallet)).toBe(parseEther('10'))
    expect(await c.ep.balanceOf(wallet)).toBe(parseEther('0.02'))
    await expect(pageA.getByText('≈ $100.00 · Simulated ETH/USD', { exact: true }).first()).toBeVisible()
  })

  const pageB = await ownerPage(browser, B)
  await selectWallet(pageB, wallet)

  async function transfer(asset, amount, { rejectFirst = false, oversized = false, from = pageA, to = pageB, signer = A } = {}) {
    await prepareProposal(from, { asset, recipient, amount })
    if (asset === 'ETH') await expect(from.getByText('≈ $20.00 · Simulated ETH/USD', { exact: true }).first()).toBeVisible()
    if (rejectFirst) {
      await from.evaluate(() => window.__rejectNextSignature())
      await signButton(from).click()
      await expect(from.getByText(/Rejected by user/i).first()).toBeVisible()
      await expect(submitButton(from, 0)).toBeDisabled()
    }
    await signButton(from).click()
    await expect(submitButton(from, 1)).toBeDisabled() // below threshold
    await expect(signButton(from)).toBeDisabled() // no duplicate approval from the same owner
    const partial = await exportProposal(from)
    expect(partial.proposal.signatures.map(s => s.signer)).toEqual([signer])
    if (oversized) {
      await importProposal(to, { buffer: Buffer.alloc(65_537, 'x'), name: 'oversized.json' })
      await expect(to.getByText(/Proposal exceeds 64 KiB/).first()).toBeVisible()
    }
    await importVerified(to, partial)
    await signButton(to).click()
    await expect(submitButton(to, 2)).toBeEnabled()
    return partial.proposal
  }

  await test.step('ETH: rejection, threshold enforcement, file exchange and execution', async () => {
    const before = await c.provider.getBalance(recipient)
    const proposal = await transfer('ETH', '0.01', { rejectFirst: true, oversized: true })
    await submitButton(pageB, 2).click()
    await expect(pageB.getByText('UserOperation succeeded', { exact: true })).toBeVisible({ timeout: 35_000 })
    expect(await c.provider.getBalance(recipient) - before).toBe(parseEther('0.01'))
    const [event] = await c.ep.queryFilter(c.ep.filters.UserOperationEvent(proposal.userOpHash, wallet))
    expect(event.args.success).toBe(true)
    test.info().annotations.push({ type: 'ETH userOpHash', description: `${proposal.userOpHash} tx ${event.transactionHash}` })
  })

  await test.step('the first owner no longer sees the executed proposal as awaiting approval', async () => {
    await expect(pageA.locator('.banner-title').filter({ hasText: 'Proposal no longer current' })).toBeVisible({ timeout: 20_000 })
    await expect(signButton(pageA)).toHaveCount(0)
  })

  await test.step('TKN: ERC-20 transfer with roles reversed (B proposes, A approves and submits)', async () => {
    const before = await c.token.balanceOf(recipient)
    const proposal = await transfer('TKN', '1', { from: pageB, to: pageA, signer: B })
    await submitButton(pageA, 2).click()
    await expect(pageA.getByText('UserOperation succeeded', { exact: true })).toBeVisible({ timeout: 35_000 })
    expect(await c.token.balanceOf(recipient) - before).toBe(parseEther('1'))
    expect(await c.ep.getNonce(wallet, 0)).toBe(2n)
    test.info().annotations.push({ type: 'TKN userOpHash', description: proposal.userOpHash })
  })

  await test.step('inner execution failure is mined, charged and reported', async () => {
    await transfer('ETH', '0.01')
    const balance = await c.provider.getBalance(wallet)
    const deposit = await c.ep.balanceOf(wallet)
    const received = await c.provider.getBalance(recipient)
    await c.provider.send('evm_setAutomine', [false])
    try {
      await submitButton(pageB, 2).click()
      let bundle
      await expect.poll(async () => {
        const pool = await c.provider.send('txpool_content', [])
        bundle = Object.values(pool.pending).flatMap(n => Object.values(n))
          .find(tx => tx.to?.toLowerCase() === c.deployment.entryPoint.toLowerCase())
        return Boolean(bundle)
      }, { timeout: 20_000 }).toBe(true)
      await c.provider.send('anvil_setBalance', [wallet, '0x0']) // test-only fault after Alto queued the bundle
      await c.provider.send('evm_mine', [])
      await expect(pageB.getByRole('heading', { name: 'Execution Result — Failed During Execution' })).toBeVisible({ timeout: 35_000 })
      expect((await c.provider.getTransactionReceipt(bundle.hash)).status).toBe(1)
      expect(await c.provider.getBalance(recipient)).toBe(received)
      expect(await c.ep.getNonce(wallet, 0)).toBe(3n)
      expect(await c.ep.balanceOf(wallet)).toBeLessThan(deposit)
    } finally {
      await c.provider.send('anvil_setBalance', [wallet, '0x' + balance.toString(16)])
      await c.provider.send('evm_setAutomine', [true])
    }
  })

  await test.step('observer refreshes balances after an external deposit', async () => {
    await nav(pageA, 'Balances')
    const base = await c.provider.getBalance(wallet)
    await (await c.admin.sendTransaction({ to: wallet, value: parseEther('0.02') })).wait()
    await expect(pageA.getByText(`${base + parseEther('0.02')} wei`, { exact: true })).toBeVisible({ timeout: 20_000 })
  })

  await test.step('IPFS: archive a mined receipt, retrieve and verify it by CID in another context', async () => {
    await nav(pageA, 'Activity')
    const row = pageA.getByText('UserOp succeeded (nonce 1)', { exact: true })
      .locator('xpath=ancestor::div[contains(@class,"list-item")][1]')
    await row.getByRole('button', { name: 'Archive receipt' }).click()
    await expect(pageA.getByText('Verified CID', { exact: true })).toBeVisible()
    const cid = await pageA.getByLabel('Receipt CID', { exact: true }).inputValue()
    expect(cid).toMatch(/^b[a-z2-7]{58}$/)
    await nav(pageB, 'Activity')
    await pageB.getByLabel('Receipt CID', { exact: true }).fill(cid)
    await button(pageB, 'Retrieve receipt').click()
    await expect(pageB.getByText('Verified CID', { exact: true })).toBeVisible()
    test.info().annotations.push({ type: 'receipt CID', description: cid })
  })

  await test.step('account switching: a non-owner sees no wallet, the owner gets it back', async () => {
    await pageA.evaluate(addr => window.__switchAccount(addr), outsider)
    await expect(connectedAs(pageA, outsider)).toBeVisible()
    await expect(pageA.locator('.sidebar [title^="Active wallet:"]')).toHaveCount(0)
    await pageA.evaluate(addr => window.__switchAccount(addr), A)
    await expect(connectedAs(pageA, A)).toBeVisible()
    await selectWallet(pageA, wallet)
  })

  await test.step('390 px layout: every section without horizontal overflow', async () => {
    await pageB.setViewportSize({ width: 390, height: 844 })
    const dock = pageB.getByRole('navigation', { name: 'Mobile navigation' })
    for (const section of ['Wallets', 'Balances', 'Proposals', 'Activity']) {
      await dock.getByRole('button', { name: section, exact: true }).click()
      expect(await pageB.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    }
  })

  await test.step('stale oracle round is reported while wallet actions still work', async () => {
    const oracle = new Contract(c.deployment.ethUsdOracle, ['function feed() view returns (address)'], c.admin)
    const feed = new Contract(await oracle.feed(), ['function setRound(int256,uint256)'], c.admin)
    const now = (await c.provider.getBlock('latest')).timestamp
    await (await feed.setRound(2000n * 10n ** 8n, now - 3601)).wait()
    try {
      await nav(pageA, 'Balances')
      await expect(pageA.getByText('ETH/USD unavailable (stale)', { exact: true }).first()).toBeVisible({ timeout: 45_000 })
      const before = await c.provider.getBalance(wallet)
      await button(pageA, 'Fund ETH').click()
      await expect(pageA.getByText('Send 0.05 ETH confirmed', { exact: true })).toBeVisible({ timeout: 30_000 })
      expect(await c.provider.getBalance(wallet) - before).toBe(parseEther('0.05'))
    } finally {
      const latest = (await c.provider.getBlock('latest')).timestamp
      await (await feed.setRound(2000n * 10n ** 8n, latest)).wait()
    }
  })

  expect(errors).toEqual([])
})

// The compiled React UI driven through the REAL MetaMask extension (pinned 13.61.1) in two isolated profiles.
// Owner A: Anvil test mnemonic, MetaMask Account 1 = Anvil #0 (not an owner), Account 2 = Anvil #1 (owner).
// Owner B: BIP-39 test-vector mnemonic, Account 1 = 0x9858…Da94 (owner). Both mnemonics are public test data.
// Every connection, network addition, transaction and signature is approved or rejected in MetaMask's own UI.
import { mkdirSync, copyFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { test, expect } from '@playwright/test'
import { parseEther } from 'ethers'
import {
  button, chain, connectedAs, createWallet, exportProposal, fundWallet, importVerified, nav,
  prepareProposal, selectWallet, signButton, submitButton,
} from './app.mjs'
import { ANVIL_MNEMONIC, BIP39_TEST_MNEMONIC, preparedProfile } from './metamask.mjs'

const OWNER_A = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8'
const NON_OWNER = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266'
const OWNER_B = '0x9858EfFD232B4033E47d90003D41EC34EcaEda94'
const OWNER_C = '0x90F79bf6EB2c4f870365E785982E1f101E93b906'
const RECIPIENT = '0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc'
const cache = process.env.MM_PROFILE_CACHE // optional: reuse onboarded templates between local runs

let c, a, b, appA, appB, origin
const evidence = {}

/** Path for a MetaMask popup screenshot: the evidence folder when requested, else the test output. */
function popupShot(name) {
  if (!process.env.E2E_EVIDENCE_DIR) return test.info().outputPath(`${name}.png`)
  mkdirSync(process.env.E2E_EVIDENCE_DIR, { recursive: true })
  return join(process.env.E2E_EVIDENCE_DIR, `${name}.png`)
}

async function shot(page, name) {
  const path = test.info().outputPath(`${name}.png`)
  await page.screenshot({ path })
  await test.info().attach(name, { path, contentType: 'image/png' })
  if (process.env.E2E_EVIDENCE_DIR) {
    mkdirSync(process.env.E2E_EVIDENCE_DIR, { recursive: true })
    copyFileSync(path, join(process.env.E2E_EVIDENCE_DIR, `${name}.png`))
  }
}

test.beforeAll(async () => {
  const info = test.info()
  info.setTimeout(900_000)
  c = await chain()
  origin = new URL(info.project.use.baseURL).host
  await c.provider.send('anvil_setBalance', [OWNER_B, '0x' + parseEther('100').toString(16)])
  const root = info.outputPath('profiles')
  ;[a, b] = await Promise.all([
    preparedProfile({ dir: join(root, 'owner-a'), templateDir: cache && resolve(cache, 'owner-a'), mnemonic: ANVIL_MNEMONIC, accounts: 2 }),
    preparedProfile({ dir: join(root, 'owner-b'), templateDir: cache && resolve(cache, 'owner-b'), mnemonic: BIP39_TEST_MNEMONIC }),
  ])
})

test.afterAll(async () => {
  await Promise.all([a?.context.close(), b?.context.close()])
  c?.provider.destroy()
})

test('real MetaMask: connect, network, accounts, wallet, funding, approvals, execution, rejection, history, IPFS', async ({ baseURL }) => {
  test.setTimeout(600_000)
  let wallet

  await test.step('owner A connects two accounts and adds the Anvil network from the app', async () => {
    appA = await a.context.newPage()
    await appA.goto(baseURL)
    await button(appA, 'Connect MetaMask').click()
    // The app selects Anvil first (adding it to MetaMask), then requests accounts on that network.
    await a.approveAddNetwork()
    await a.approveConnect(['Account 1', 'Account 2'])
    await expect(appA.getByText('Anvil · 31337')).toBeVisible({ timeout: 20_000 })
    await expect(connectedAs(appA, NON_OWNER)).toBeVisible()
    await shot(appA, '01-connected-anvil-account1')
  })

  await test.step('switching to Account 2 in MetaMask updates the app (accountsChanged)', async () => {
    await a.switchAccount('Account 2')
    await expect(connectedAs(appA, OWNER_A)).toBeVisible({ timeout: 20_000 })
  })

  await test.step('a transaction rejected in MetaMask leaves no wallet and shows the rejection', async () => {
    await nav(appA, 'Wallets')
    const inputs = appA.getByPlaceholder('0x… (EIP-55 owner address)')
    for (const [i, owner] of [OWNER_A, OWNER_B, OWNER_C].entries()) await inputs.nth(i).fill(owner)
    await button(appA, 'Deploy Smart Wallet').click()
    await a.transaction({ to: c.deployment.factory, origin, reject: true })
    await expect(appA.getByText(/rejected/i).first()).toBeVisible({ timeout: 20_000 })
    expect(await c.factory.getAccountsByOwner(OWNER_A)).toEqual([])
    await shot(appA, '02-transaction-rejected')
  })

  await test.step('factory deployment confirmed in MetaMask creates the 2-of-3 wallet', async () => {
    wallet = await createWallet(appA, [OWNER_A, OWNER_B, OWNER_C], {
      approve: () => a.transaction({ to: c.deployment.factory, origin, screenshot: popupShot('03-metamask-create-tx') }),
    })
    const account = await c.account(wallet)
    expect(await account.threshold()).toBe(2n)
    expect([...(await account.getOwners())]).toEqual([OWNER_A, OWNER_B, OWNER_C])
    const [created] = await c.factory.queryFilter(c.factory.filters.AccountCreated(wallet))
    evidence.wallet = wallet
    evidence.creationTx = created.transactionHash
  })

  await test.step('ETH, TKN and gas deposit funding confirmed in MetaMask; balances and USD update', async () => {
    const targets = { 'Fund ETH': wallet, 'Fund TKN': c.deployment.demoToken, 'Deposit Gas': c.deployment.entryPoint }
    await fundWallet(appA, { approve: label => a.transaction({ to: targets[label], origin }) })
    expect(await c.provider.getBalance(wallet)).toBe(parseEther('0.05'))
    expect(await c.token.balanceOf(wallet)).toBe(parseEther('10'))
    expect(await c.ep.balanceOf(wallet)).toBe(parseEther('0.02'))
    await expect(appA.getByText('≈ $100.00 · Simulated ETH/USD', { exact: true }).first()).toBeVisible()
    await shot(appA, '04-funded-balances-oracle')
  })

  await test.step('owner B declines the network, connects on the wrong chain, then recovers with Switch to 31337', async () => {
    appB = await b.context.newPage()
    await appB.goto(baseURL)
    await button(appB, 'Connect MetaMask').click()
    await b.approveAddNetwork({ reject: true })
    await b.approveConnect(['Account 1'])
    await expect(appB.getByText('Deployment Verification Required')).toBeVisible({ timeout: 20_000 })
    await shot(appB, '05a-wrong-network-banner')
    await button(appB, 'Switch to 31337').click()
    await b.approveAddNetwork()
    await b.approveConnect(['Account 1']) // MetaMask re-grants the site on the newly added network
    await expect(appB.getByText('Anvil · 31337')).toBeVisible({ timeout: 20_000 })
    await expect(connectedAs(appB, OWNER_B)).toBeVisible()
    await selectWallet(appB, wallet)
  })

  async function collect(asset, amount, first, firstApp, second, secondApp, { rejectFirst = false } = {}) {
    const { estimate, callGasLimit } = await prepareProposal(firstApp, { asset, recipient: RECIPIENT, amount })
    await expect(firstApp.getByText(/Max Cost vs EntryPoint Deposit/i)).toBeVisible()
    const unsigned = (await exportProposal(firstApp)).proposal
    expect(BigInt(unsigned.userOperation.callGasLimit)).toBe(callGasLimit)
    if (rejectFirst) {
      await signButton(firstApp).click()
      await first.signature({ message: unsigned.userOpHash, origin, reject: true })
      await expect(firstApp.getByText(/Rejected by user/i).first()).toBeVisible()
      await expect(submitButton(firstApp, 0)).toBeDisabled()
      await shot(firstApp, '05-signature-rejected')
    }
    await signButton(firstApp).click()
    await first.signature({ message: unsigned.userOpHash, origin, screenshot: rejectFirst ? popupShot('06-metamask-signature') : undefined })
    await expect(firstApp.getByText('Approval verified & added', { exact: true })).toBeVisible()
    await expect(submitButton(firstApp, 1)).toBeDisabled() // threshold 2 not met
    await expect(signButton(firstApp)).toBeDisabled() // same owner cannot approve twice
    const partial = await exportProposal(firstApp)
    await importVerified(secondApp, partial)
    await signButton(secondApp).click()
    await second.signature({ message: unsigned.userOpHash, origin })
    await expect(submitButton(secondApp, 2)).toBeEnabled()

    const balanceOf = addr => asset === 'ETH' ? c.provider.getBalance(addr) : c.token.balanceOf(addr)
    const [before, recipientBefore, depositBefore] = await Promise.all([balanceOf(wallet), balanceOf(RECIPIENT), c.ep.balanceOf(wallet)])
    await submitButton(secondApp, 2).click()
    await expect(secondApp.getByText('UserOperation succeeded', { exact: true })).toBeVisible({ timeout: 45_000 })
    const delta = parseEther(amount)
    expect(await balanceOf(RECIPIENT) - recipientBefore).toBe(delta)
    expect(before - await balanceOf(wallet)).toBe(delta)
    const [event] = await c.ep.queryFilter(c.ep.filters.UserOperationEvent(unsigned.userOpHash, wallet))
    expect(event.args.success).toBe(true)
    expect(depositBefore - await c.ep.balanceOf(wallet)).toBe(event.args.actualGasCost)
    await expect(secondApp.getByText(event.transactionHash).first()).toBeVisible()
    await shot(secondApp, asset === 'ETH' ? '07-eth-receipt' : '08-tkn-receipt')
    evidence[asset] = {
      userOpHash: unsigned.userOpHash, bundleTx: event.transactionHash, nonce: String(event.args.nonce),
      gasUsed: String(event.args.actualGasUsed), gasCostWei: String(event.args.actualGasCost), quote: estimate,
    }
  }

  await test.step('ETH: A rejects then signs, threshold blocks 1/2, B signs and submits through Alto', async () => {
    await collect('ETH', '0.01', a, appA, b, appB, { rejectFirst: true })
  })

  await test.step('owner A sees that the proposal it signed was executed by owner B', async () => {
    await expect(appA.locator('.banner-title').filter({ hasText: 'Proposal no longer current' })).toBeVisible({ timeout: 60_000 })
  })

  await test.step('TKN: B proposes and signs, A signs and submits (roles reversed)', async () => {
    await collect('TKN', '1', b, appB, a, appA)
  })

  await test.step('history lists the operations; IPFS archive and CID retrieval in the other profile', async () => {
    await nav(appA, 'Activity')
    await expect(appA.getByText('UserOp succeeded (nonce 0)', { exact: true })).toBeVisible()
    const row = appA.getByText('UserOp succeeded (nonce 1)', { exact: true })
      .locator('xpath=ancestor::div[contains(@class,"list-item")][1]')
    await row.getByRole('button', { name: 'Archive receipt' }).click()
    await expect(appA.getByText('Verified CID', { exact: true })).toBeVisible()
    const cid = await appA.getByLabel('Receipt CID', { exact: true }).inputValue()
    expect(cid).toMatch(/^b[a-z2-7]{58}$/)
    await nav(appB, 'Activity')
    await appB.getByLabel('Receipt CID', { exact: true }).fill(cid)
    await button(appB, 'Retrieve receipt').click()
    await expect(appB.getByText('Verified CID', { exact: true })).toBeVisible()
    await expect(appB.getByText(evidence.TKN.userOpHash, { exact: true })).toBeVisible()
    await shot(appB, '09-ipfs-verified-receipt')
    evidence.cid = cid
  })

  await test.step('switching back to the non-owner account hides the wallet', async () => {
    await a.switchAccount('Account 1')
    await expect(connectedAs(appA, NON_OWNER)).toBeVisible({ timeout: 20_000 })
    await expect(appA.locator('.sidebar [title^="Active wallet:"]')).toHaveCount(0)
  })

  await test.info().attach('evidence.json', { body: JSON.stringify(evidence, null, 2), contentType: 'application/json' })
  console.log('MetaMask evidence', JSON.stringify(evidence))
})

// Page helpers for the compiled React wallet, shared by the injected-provider and MetaMask suites.
// They drive only visible controls. Signing and transaction approval are delegated to the caller,
// which is either the real MetaMask extension or an explicitly labelled test bridge.
import { readFile } from 'node:fs/promises'
import { Contract, JsonRpcProvider, parseEther } from 'ethers'
import { expect } from '@playwright/test'

export const RPC = 'http://127.0.0.1:8545'
const json = async path => JSON.parse(await readFile(new URL('../' + path, import.meta.url)))

/** Live chain handles from the manifest the stack wrote. */
export async function chain() {
  const deployment = await json('src/contracts/addresses.json')
  const provider = new JsonRpcProvider(RPC, 31337, { staticNetwork: true, cacheTimeout: -1, pollingInterval: 200 })
  const [admin] = await provider.listAccounts()
  const abi = name => json(`src/contracts/abi/${name}.json`)
  return {
    deployment, provider, admin,
    factory: new Contract(deployment.factory, await abi('IWalletFactory'), provider),
    token: new Contract(deployment.demoToken, await abi('IDemoToken'), admin),
    ep: new Contract(deployment.entryPoint, await abi('EntryPoint'), provider),
    account: async address => new Contract(address, await abi('IMultiSigAccount'), provider),
  }
}

export const nav = (page, name) => page.getByRole('navigation', { name: 'Main sections' })
  .getByRole('button', { name: new RegExp('^' + name) }).click()
export const button = (page, name) => page.getByRole('button', { name, exact: true })
export const signButton = page => button(page, 'Sign Approval (personal_sign)')
export const submitButton = (page, count, threshold = 2) => button(page, `Submit UserOperation (${count}/${threshold})`)
export const connectedAs = (page, address) => page.locator(`[title="Connected EOA: ${address}"]`)

export async function selectWallet(page, wallet) {
  await page.locator('.sidebar .switcher-pill').click()
  await page.locator('.sidebar .switcher-menu button').filter({ hasText: wallet.slice(0, 6) }).click({ timeout: 5_000 })
  await expect(page.locator(`.sidebar [title="Active wallet: ${wallet}"]`)).toBeVisible()
}

/** Fills the factory form and clicks Deploy. approve() handles the wallet's confirmation step. */
export async function createWallet(page, owners, { threshold = 2, approve = async () => {} } = {}) {
  await nav(page, 'Wallets')
  const inputs = page.getByPlaceholder('0x… (EIP-55 owner address)')
  while ((await inputs.count()) < owners.length) await page.getByRole('button', { name: /Add Owner/ }).click()
  for (const [i, owner] of owners.entries()) await inputs.nth(i).fill(owner)
  await page.getByLabel('Threshold M:').fill(String(threshold))
  await button(page, 'Deploy Smart Wallet').click()
  await approve()
  await expect(page.locator('.sidebar [title^="Active wallet:"]')).toBeVisible({ timeout: 30_000 })
  const title = await page.locator('.sidebar [title^="Active wallet:"]').getAttribute('title')
  return title.replace('Active wallet: ', '')
}

/** Funds ETH, TKN and the EntryPoint deposit from the connected EOA with the panel's default amounts. */
export async function fundWallet(page, { approve = async () => {} } = {}) {
  await nav(page, 'Balances')
  for (const [label, notice] of [['Fund ETH', 'Send 0.05 ETH'], ['Fund TKN', 'Transfer 10 TKN'], ['Deposit Gas', 'Deposit 0.02 ETH gas']]) {
    await button(page, label).click()
    await approve(label)
    await expect(page.locator('.banner-title').filter({ hasText: `${notice} confirmed` })).toBeVisible({ timeout: 30_000 })
    await expect(button(page, label)).toBeEnabled()
  }
}

/** Quotes gas, raises the call limit by 10,000 to exercise the edit path, and freezes the proposal. */
export async function prepareProposal(page, { asset, recipient, amount }) {
  await nav(page, 'Proposals')
  await button(page, asset).click()
  await page.locator('#prop-recipient').fill(recipient)
  await page.locator('#prop-amount').fill(amount)
  await button(page, 'Quote Gas & Fees').click()
  const call = page.locator('#lim-call')
  await expect(call).toBeVisible({ timeout: 30_000 })
  const estimate = await page.getByText(/Raw estimate:/).innerText()
  const callGasLimit = BigInt(await call.inputValue()) + 10_000n
  await call.fill(String(callGasLimit))
  await button(page, 'Preview Edited Limits').click()
  await button(page, 'Prepare & Freeze Proposal').click()
  await expect(signButton(page)).toBeVisible()
  return { estimate, callGasLimit }
}

export async function exportProposal(page) {
  const download = page.waitForEvent('download', { timeout: 15_000 })
  await button(page, 'Export .json').click()
  const file = await download
  const buffer = await readFile(await file.path())
  return { buffer, proposal: JSON.parse(buffer), name: file.suggestedFilename() }
}

export async function importProposal(page, { buffer, name = 'proposal.json' }) {
  await nav(page, 'Proposals')
  await page.locator('input[type=file]').first().setInputFiles({ name, mimeType: 'application/json', buffer })
}

/**
 * Imports a valid proposal the way an owner would: if the provider has not synced the previous operation
 * yet (MetaMask polls for new blocks), the app says so and the owner imports again a few seconds later.
 */
export async function importVerified(page, file) {
  const done = page.locator('.banner-title').filter({ hasText: 'Proposal imported & verified (not signed)' })
  await expect(async () => {
    await importProposal(page, file)
    await expect(done).toBeVisible({ timeout: 3_000 })
  }).toPass({ timeout: 60_000, intervals: [2_000] })
}

export const ether = value => parseEther(value)

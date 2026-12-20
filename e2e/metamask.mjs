// Drives the real MetaMask extension (pinned release, verified by SHA-256) in a Chromium persistent profile.
// Used by e2e/metamask.spec.mjs and by scripts/demo.mjs to prepare the hands-on demo profiles.
// Only public test mnemonics and Anvil chain 31337 are used. Never point this at a real wallet.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { chromium, expect } from '@playwright/test'

export const METAMASK_VERSION = '13.61.1'
// SHA-256 of metamask-chrome-13.61.1.zip as published in the GitHub release asset digest.
export const METAMASK_SHA256 = '8ca334c5d086f2b269c7f7f820b90ce631282d1074780127b0a06c673f3b3d1c'
const RELEASE = `https://github.com/MetaMask/metamask-extension/releases/download/v${METAMASK_VERSION}/metamask-chrome-${METAMASK_VERSION}.zip`

// Public, well-known test mnemonics. Their keys are published, so they only ever hold Anvil test ETH.
export const ANVIL_MNEMONIC = 'test test test test test test test test test test test junk'
export const BIP39_TEST_MNEMONIC = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about'
export const TEST_PASSWORD = 'Anvil-test-profile-only'

/** Downloads, verifies and unpacks the pinned MetaMask build once. Returns the unpacked extension directory. */
export async function ensureExtension(root = resolve('.work/metamask')) {
  const dir = join(root, METAMASK_VERSION)
  if (existsSync(join(dir, 'manifest.json'))) return dir
  mkdirSync(root, { recursive: true })
  const zip = join(root, `metamask-chrome-${METAMASK_VERSION}.zip`)
  if (!existsSync(zip)) {
    const res = await fetch(RELEASE, { redirect: 'follow' })
    assert(res.ok, `MetaMask download failed: HTTP ${res.status}`)
    writeFileSync(zip, Buffer.from(await res.arrayBuffer()))
  }
  const digest = createHash('sha256').update(readFileSync(zip)).digest('hex')
  if (digest !== METAMASK_SHA256) {
    rmSync(zip)
    throw Error(`MetaMask archive digest ${digest} does not match the pinned release`)
  }
  mkdirSync(dir, { recursive: true })
  execFileSync('unzip', ['-q', '-o', zip, '-d', dir])
  assert.equal(JSON.parse(readFileSync(join(dir, 'manifest.json'))).version, `${METAMASK_VERSION}.0`)
  return dir
}

/** The ID Chromium assigns to an unpacked extension: SHA-256 of its absolute path, hex digits mapped to a–p. */
export function extensionId(path) {
  return [...createHash('sha256').update(resolve(path)).digest('hex').slice(0, 32)]
    .map(c => String.fromCharCode(97 + parseInt(c, 16))).join('')
}

/**
 * Chromium flags for a wallet profile. offline (default) blocks every host except loopback, so MetaMask only
 * reaches Anvil and the local app and never contacts remote services.
 */
export function browserArgs(extension, { offline = true } = {}) {
  const args = [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`, '--disable-background-networking']
  if (offline) {
    args.push('--proxy-server=http://127.0.0.1:9',
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1')
  }
  return args
}

export class MetaMask {
  constructor(context, extensionId) {
    this.context = context
    this.id = extensionId
    this.home = null
    this.notification = null

  }

  static async launch(userDataDir, { headless = true, offline = true, viewport = { width: 1440, height: 900 } } = {}) {
    const extension = await ensureExtension()
    const context = await chromium.launchPersistentContext(userDataDir, {
      channel: 'chromium', headless, viewport, acceptDownloads: true, reducedMotion: 'reduce',
      args: browserArgs(extension, { offline }),
    })
    return MetaMask.attach(context)
  }

  static async attach(context) {
    // Chromium derives an unpacked extension's ID from its path, so other built-in workers are ignored.
    const id = extensionId(await ensureExtension())
    const ours = w => new URL(w.url()).host === id
    if (!context.serviceWorkers().some(ours)) await context.waitForEvent('serviceworker', { predicate: ours, timeout: 30_000 })
    const mm = new MetaMask(context, id)
    mm.home = context.pages().find(p => p.url().startsWith(mm.url(''))) ?? await context.newPage()
    if (!mm.home.url().startsWith(mm.url(''))) await mm.home.goto(mm.url('home.html'))
    return mm
  }

  url(path) { return `chrome-extension://${this.id}/${path}` }

  /** Brings an extension page to the front: a headed window stops rendering background tabs. */
  async front(page) {
    await page.bringToFront()
    return page
  }

  /** Imports a mnemonic, sets the password and finishes onboarding with usage data off. */
  async onboard({ mnemonic, password = TEST_PASSWORD }) {
    const p = await this.front(this.home)
    await p.getByRole('button', { name: 'I have an existing wallet' }).click()
    await p.getByRole('button', { name: 'Import using Secret Recovery Phrase' }).click()
    await p.getByRole('textbox').first().pressSequentially(mnemonic, { delay: 5 })
    await p.getByRole('button', { name: 'Continue', exact: true }).click()
    await p.getByRole('textbox', { name: 'Create new password' }).fill(password)
    await p.getByRole('textbox', { name: 'Confirm password' }).fill(password)
    await p.getByRole('checkbox').check()
    await p.getByRole('button', { name: 'Create password' }).click()
    // Biometrics is offered only where the platform supports passkeys.
    const later = p.getByRole('button', { name: 'Maybe later' })
    const metrics = p.getByRole('checkbox', { name: 'Basic usage data' })
    await expect(later.or(metrics)).toBeVisible({ timeout: 30_000 })
    if (await later.isVisible()) await later.click()
    await metrics.uncheck()
    await p.getByRole('button', { name: 'Continue', exact: true }).click()
    await p.getByRole('button', { name: 'Open wallet' }).click()
    // Onboarding is recorded at this click. Offline, the completion page keeps waiting on remote services,
    // so reopen the wallet instead of waiting for its own navigation.
    await expect(p.getByRole('button', { name: 'Open wallet' })).toBeDisabled()
    await expect(async () => {
      await p.goto(this.url('home.html'))
      await p.waitForTimeout(1_000)
      expect(p.url()).not.toContain('onboarding')
    }).toPass({ timeout: 60_000 })
    await this.unlock()
  }

  async unlock(password = TEST_PASSWORD) {
    const p = await this.front(this.home)
    await p.goto(this.url('home.html'))
    const field = p.getByRole('textbox', { name: 'Password' })
    const account = p.getByRole('button', { name: /^Account \d+$/ })
    await expect(field.or(account)).toBeVisible({ timeout: 30_000 })
    if (await field.isVisible()) {
      await field.fill(password)
      await p.getByRole('button', { name: 'Unlock' }).click()
    }
    await expect(account).toBeVisible({ timeout: 30_000 })
    await this.dismissHomeModals()
  }

  async dismissHomeModals() {
    for (const name of ['Got it', 'Not now', 'No thanks', 'Close']) {
      const b = this.home.getByRole('dialog').getByRole('button', { name, exact: true })
      if (await b.isVisible().catch(() => false)) await b.click()
    }
  }

  /** Creates the next HD account (Account N) from the home account menu. */
  async addAccount() {
    const p = await this.front(this.home)
    await p.goto(this.url('home.html#/account-list'))
    const before = await p.getByText(/^Account \d+$/).count()
    await p.getByText('Add account', { exact: true }).click()
    await expect(p.getByText(/^Account \d+$/)).toHaveCount(before + 1)
    await p.goto(this.url('home.html'))
  }

  /** Selects an account in MetaMask. Connected sites receive accountsChanged. */
  async switchAccount(name) {
    const p = await this.front(this.home)
    await p.goto(this.url('home.html#/account-list'))
    await p.getByText(name, { exact: true }).click()
    await expect(p.getByRole('button', { name, exact: true })).toBeVisible()
  }

  /** The approval page for the oldest pending request. Opening notification.html is how headless runs see popups. */
  async pending(timeout = 20_000) {
    if (!this.notification || this.notification.isClosed()) this.notification = await this.context.newPage()
    const p = await this.front(this.notification)
    await p.setViewportSize({ width: 440, height: 760 })
    const deadline = Date.now() + timeout
    for (;;) {
      await p.goto(this.url('notification.html'))
      try {
        await expect(p.getByRole('button', { name: /^(Confirm|Connect|Approve|Switch network)$/ }).first())
          .toBeVisible({ timeout: 3_000 })
        return p
      } catch (error) {
        if (Date.now() > deadline) throw error
      }
    }
  }

  /** Approves eth_requestAccounts for exactly the listed accounts. */
  async approveConnect(accounts) {
    const p = await this.pending()
    await expect(p.getByText('Connect this website with MetaMask')).toBeVisible()
    await p.getByRole('button', { name: 'maskicon' }).first().click()
    const boxes = p.getByRole('checkbox')
    const names = p.getByText(/^Account \d+$/)
    await expect(names.first()).toBeVisible()
    const count = await names.count()
    for (let i = 0; i < count; i++) {
      const want = accounts.includes(await names.nth(i).innerText())
      // The first checkbox belongs to the wallet group; account boxes follow in order.
      const box = boxes.nth(count === (await boxes.count()) ? i : i + 1)
      if (want !== await box.isChecked()) await box.click()
    }
    await p.getByRole('button', { name: 'Save' }).click()
    await p.getByRole('button', { name: 'Connect', exact: true }).click()
  }

  /** Approves (or declines) wallet_addEthereumChain for Anvil after checking the RPC URL. */
  async approveAddNetwork({ reject = false } = {}) {
    const p = await this.pending()
    await expect(p.getByRole('heading', { name: 'Add Anvil (local 31337)' })).toBeVisible()
    await expect(p.getByText('127.0.0.1:8545', { exact: true })).toBeVisible()
    await p.getByRole('button', { name: reject ? 'Cancel' : 'Confirm', exact: true }).click()
    return p
  }

  /** Checks network, origin and destination on a transaction request, then confirms or cancels it. */
  async transaction({ to, origin, reject = false, screenshot }) {
    const p = await this.pending()
    // Contract calls show "Transaction request"; ERC-20 transfers show a decoded "Sending" summary.
    await expect(p.getByRole('heading', { name: 'Transaction request' }).or(p.getByText('Sending', { exact: true }))).toBeVisible()
    await expect(p.getByText('Anvil (local 31337)', { exact: true })).toBeVisible()
    if (origin) await expect(p.getByText(origin, { exact: true })).toBeVisible()
    const text = (await p.locator('body').innerText()).toLowerCase()
    assert(text.includes(to.slice(0, 8).toLowerCase()) && text.includes(to.slice(-8).toLowerCase()),
      `MetaMask shows a different destination than ${to}`)
    if (screenshot) await p.screenshot({ path: screenshot })
    await p.getByRole('button', { name: reject ? 'Cancel' : 'Confirm', exact: true }).click()
  }

  /** Checks a personal_sign request shows the expected hash, then confirms or cancels it. */
  async signature({ message, origin, reject = false, screenshot }) {
    const p = await this.pending()
    await expect(p.getByRole('heading', { name: 'Signature request' })).toBeVisible()
    await expect(p.getByText('Anvil (local 31337)', { exact: true })).toBeVisible()
    if (origin) await expect(p.getByText(origin, { exact: true })).toBeVisible()
    if (message) await expect(p.getByText(message, { exact: true })).toBeVisible()
    if (screenshot) await p.screenshot({ path: screenshot })
    await p.getByRole('button', { name: reject ? 'Cancel' : 'Confirm', exact: true }).click()
  }
}

/**
 * Returns a ready, unlocked MetaMask on a fresh copy of an onboarded profile. The onboarded template is
 * cached in templateDir (offline onboarding takes minutes), keyed by mnemonic and extension version.
 */
export async function preparedProfile({ dir, templateDir, mnemonic, accounts = 1, launch = {} }) {
  if (templateDir && existsSync(join(templateDir, '.ready'))) {
    rmSync(dir, { recursive: true, force: true })
    cpSync(templateDir, dir, { recursive: true })
    const mm = await MetaMask.launch(dir, launch)
    await mm.unlock()
    return mm
  }
  rmSync(dir, { recursive: true, force: true })
  const mm = await MetaMask.launch(dir, launch)
  await mm.onboard({ mnemonic })
  for (let i = 1; i < accounts; i++) await mm.addAccount()
  if (templateDir) {
    await mm.context.close()
    rmSync(templateDir, { recursive: true, force: true })
    cpSync(dir, templateDir, { recursive: true })
    writeFileSync(join(templateDir, '.ready'), `${METAMASK_VERSION}\n`)
    return preparedProfile({ dir, templateDir, mnemonic, accounts, launch })
  }
  return mm
}

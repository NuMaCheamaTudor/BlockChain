// Long-running hands-on demo with persistent state under .work/demo (git-ignored).
//   node scripts/demo.mjs start      start the stack in the background (Anvil state, Kubo repo and logs kept)
//   node scripts/demo.mjs prepare    connect both owners, create and fund a 2-of-3 wallet, leave a pending proposal
//                                    (scripted headless on the persistent profiles), then open the windows
//   node scripts/demo.mjs browsers   open the two MetaMask owner profiles as visible Chromium windows
//   node scripts/demo.mjs unlock     unlock MetaMask in both windows with the test password
//   node scripts/demo.mjs status     health of every service and browser
//   node scripts/demo.mjs stop       stop the stack (state is written first); browsers stay open
// APP_PORT (default 5173) is remembered in .work/demo/demo.json. Only public test keys and chain 31337 are used.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

const root = resolve('.work/demo')
const configPath = join(root, 'demo.json')
mkdirSync(root, { recursive: true })
const config = existsSync(configPath) ? JSON.parse(readFileSync(configPath)) : {}
config.appPort = Number(process.env.APP_PORT ?? config.appPort ?? 5173)
const save = () => writeFileSync(configPath, JSON.stringify(config, null, 2) + '\n')
const appUrl = `http://127.0.0.1:${config.appPort}/`
const PROFILES = {
  'owner-a': { port: 9301, title: 'Owner A', mnemonic: 'ANVIL_MNEMONIC', accounts: 2, connect: ['Account 1', 'Account 2'] },
  'owner-b': { port: 9302, title: 'Owner B', mnemonic: 'BIP39_TEST_MNEMONIC', accounts: 1, connect: ['Account 1'] },
}
export const DEMO = {
  ownerA: '0x70997970C51812dc3A010C7d01b50e0d17dc79C8',
  ownerB: '0x9858EfFD232B4033E47d90003D41EC34EcaEda94',
  ownerC: '0x90F79bf6EB2c4f870365E785982E1f101E93b906',
  nonOwner: '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266',
  recipient: '0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc',
}

const alive = pid => { try { process.kill(pid, 0); return true } catch { return false } }
async function probe(url, init = {}) {
  try { return await fetch(url, { ...init, signal: AbortSignal.timeout(3000) }) } catch { return null }
}
async function rpc(url, method) {
  const res = await probe(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: [] }) })
  return res?.ok ? (await res.json()).result : null
}

async function start() {
  if (config.stackPid && alive(config.stackPid)) {
    console.log(`Stack already running (pid ${config.stackPid}).`)
    return status()
  }
  const log = join(root, 'stack.log')
  // The log is appended across runs, so only output from this start counts.
  const offset = existsSync(log) ? readFileSync(log).length : 0
  const out = openSync(log, 'a')
  const child = spawn(process.execPath, ['scripts/stack.mjs', '--state', root, '--app-port', String(config.appPort), '--keep-oracle-fresh'], {
    detached: true, stdio: ['ignore', out, out], env: process.env,
  })
  child.unref()
  config.stackPid = child.pid
  save()
  console.log(`Starting stack (pid ${child.pid}); log ${log}`)
  for (let i = 0; i < 180; i++) {
    if (readFileSync(log).subarray(offset).toString().includes(`Stack ready: ${appUrl}`)) return status()
    assert(alive(child.pid), `Stack exited during startup. See ${log}`)
    await sleep(1000)
  }
  throw Error(`Stack did not become ready in 3 minutes. See ${log}`)
}

async function stop() {
  if (!config.stackPid || !alive(config.stackPid)) return console.log('Stack is not running.')
  process.kill(config.stackPid, 'SIGTERM')
  for (let i = 0; i < 30 && alive(config.stackPid); i++) await sleep(500)
  console.log(alive(config.stackPid) ? 'Stack still stopping.' : 'Stack stopped; chain state saved in .work/demo.')
}

async function chromiumPath() {
  const { chromium } = await import('@playwright/test')
  return chromium.executablePath()
}

const profileDir = name => join(root, 'profiles', name)

/** Opens a profile headless for scripted setup, onboarding it the first time. Its visible window must be closed. */
async function headless(name) {
  const { MetaMask, ANVIL_MNEMONIC, BIP39_TEST_MNEMONIC } = await import('../e2e/metamask.mjs')
  const p = PROFILES[name], dir = profileDir(name)
  mkdirSync(dir, { recursive: true })
  const mm = await MetaMask.launch(dir, { headless: true })
  if (!existsSync(join(dir, '.onboarded'))) {
    await mm.onboard({ mnemonic: { ANVIL_MNEMONIC, BIP39_TEST_MNEMONIC }[p.mnemonic] })
    for (let i = 1; i < p.accounts; i++) await mm.addAccount()
    writeFileSync(join(dir, '.onboarded'), new Date().toISOString() + '\n')
    console.log(`${p.title} MetaMask onboarded.`)
  } else {
    await mm.unlock()
  }
  return mm
}

/** Closes the visible windows this script opened, so a profile can be used headless. */
async function closeBrowsers() {
  for (const [name, b] of Object.entries(config.browsers ?? {})) {
    if (!alive(b.pid)) continue
    process.kill(b.pid, 'SIGTERM')
    for (let i = 0; i < 40 && alive(b.pid); i++) await sleep(250)
    console.log(`${PROFILES[name].title} window closed.`)
  }
  config.browsers = {}
  save()
}

/** Opens each owner profile as a visible window on the app and unlocks MetaMask in it. */
async function browsers() {
  const { ensureExtension, browserArgs, TEST_PASSWORD } = await import('../e2e/metamask.mjs')
  const extension = await ensureExtension()
  const executable = await chromiumPath()
  config.browsers ??= {}
  for (const [name, p] of Object.entries(PROFILES)) {
    const running = config.browsers[name]
    if (running && alive(running.pid) && await probe(`http://127.0.0.1:${p.port}/json/version`)) {
      console.log(`${p.title} window already open (pid ${running.pid}).`)
      continue
    }
    if (!existsSync(join(profileDir(name), '.onboarded'))) await (await headless(name)).context.close()
    const child = spawn(executable, [
      ...browserArgs(extension), `--user-data-dir=${profileDir(name)}`, `--remote-debugging-port=${p.port}`,
      // The same keychain settings as the scripted runs, so the MetaMask vault opens in both.
      '--use-mock-keychain', '--password-store=basic', '--no-first-run', '--no-default-browser-check',
      '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding',
      `--window-name=${p.title}`, '--window-size=1440,960', appUrl,
    ], { detached: true, stdio: 'ignore' })
    child.unref()
    config.browsers[name] = { pid: child.pid, port: p.port }
    save()
    for (let i = 0; i < 40 && !(await probe(`http://127.0.0.1:${p.port}/json/version`)); i++) await sleep(500)
    console.log(`${p.title} window opened (pid ${child.pid}).`)
    console.log(`  ${await unlockWindow(name) ? 'MetaMask unlocked' : `MetaMask is locked: unlock it with the test password "${TEST_PASSWORD}"`}.`)
  }
}

/** Unlocks MetaMask in a visible window by typing the test password. Needs no rendering, so it works on a locked screen. */
async function unlockWindow(name) {
  const { chromium } = await import('@playwright/test')
  const { extensionId, ensureExtension, TEST_PASSWORD } = await import('../e2e/metamask.mjs')
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${PROFILES[name].port}`)
  try {
    const context = browser.contexts()[0]
    const origin = `chrome-extension://${extensionId(await ensureExtension())}/`
    // MetaMask opens its own unlock tab when the browser starts; use it rather than a second one.
    const wallet = () => context.pages().find(p => p.url().startsWith(origin))
    for (let i = 0; i < 20 && !wallet(); i++) await sleep(500)
    const page = wallet() ?? await context.newPage()
    if (!page.url().startsWith(origin)) await page.goto(`${origin}home.html`)
    const field = page.getByRole('textbox', { name: 'Password' })
    const account = page.getByRole('button', { name: /^Account \d+$/ })
    await field.or(account).first().waitFor({ timeout: 30_000 })
    if (await field.isVisible()) {
      await field.fill(TEST_PASSWORD)
      await field.press('Enter')
    }
    await account.waitFor({ timeout: 30_000 })
    const app = context.pages().find(p => p.url().startsWith(appUrl))
    if (app) await openWallet(app)
    return true
  } catch {
    return false
  } finally {
    await browser.close().catch(() => {}) // disconnects only; the window stays open
  }
}

/**
 * Connects the app (already authorized, so MetaMask shows no prompt), selects the demo wallet and opens Proposals.
 * DOM click events need no rendering, so this also works while the screen is locked.
 */
async function openWallet(app) {
  await app.reload()
  const click = async locator => { await locator.waitFor({ timeout: 30_000 }); await locator.dispatchEvent('click') }
  await click(app.getByRole('button', { name: 'Connect MetaMask', exact: true }))
  await app.locator('[title^="Connected EOA:"]').waitFor({ timeout: 30_000 })
  if (!config.wallet) return
  await click(app.locator('.sidebar .switcher-pill'))
  await click(app.locator('.sidebar .switcher-menu button').filter({ hasText: config.wallet.slice(0, 6) }))
  await click(app.getByRole('navigation', { name: 'Main sections' }).getByRole('button', { name: /^Proposals/ }))
  await app.bringToFront()
}

/** Unlocks both open windows (MetaMask locks again when its browser restarts). */
async function unlock() {
  for (const [name, p] of Object.entries(PROFILES)) {
    console.log(`${p.title}: ${await unlockWindow(name) ? 'MetaMask unlocked' : 'unlock failed (is the window open?)'}.`)
  }
}

async function appPage(mm) {
  const page = mm.context.pages().find(p => p.url().startsWith(appUrl)) ?? await mm.context.newPage()
  if (!page.url().startsWith(appUrl)) await page.goto(appUrl)
  return page
}

/** Connects both owners, creates and funds a wallet, and leaves an unsigned 0.1 ETH proposal for the user. */
async function prepare() {
  const { expect } = await import('@playwright/test')
  const app = await import('../e2e/app.mjs')
  const c = await app.chain()
  await c.provider.send('anvil_setBalance', [DEMO.ownerB, '0x' + (100n * 10n ** 18n).toString(16)])
  await closeBrowsers()
  const owners = {}
  for (const [name, p] of Object.entries(PROFILES)) {
    const mm = await headless(name)
    const page = await appPage(mm)
    const connect = app.button(page, 'Connect MetaMask')
    if (await connect.isVisible()) {
      await connect.click()
      // The app selects Anvil first. MetaMask asks to add it and to connect only when this profile needs that.
      const connected = page.locator('[title^="Connected EOA:"]')
      const deadline = Date.now() + 60_000
      while (!(await connected.isVisible())) {
        assert(Date.now() < deadline, `${p.title} did not connect`)
        const pop = await mm.pending(4000).catch(() => null)
        if (pop && await pop.getByRole('heading', { name: 'Add Anvil (local 31337)' }).isVisible()) await mm.approveAddNetwork()
        else if (pop && await pop.getByText('Connect this website with MetaMask').isVisible()) await mm.approveConnect(p.connect)
      }
    }
    if (name === 'owner-a') await mm.switchAccount('Account 2')
    owners[name] = { mm, page }
  }
  const A = owners['owner-a'], B = owners['owner-b']
  await expect(app.connectedAs(A.page, DEMO.ownerA)).toBeVisible({ timeout: 30_000 })
  await expect(app.connectedAs(B.page, DEMO.ownerB)).toBeVisible({ timeout: 30_000 })

  let wallet = config.wallet
  if (!wallet || !(await c.factory.getAccountsByOwner(DEMO.ownerA)).includes(wallet)) {
    wallet = await app.createWallet(A.page, [DEMO.ownerA, DEMO.ownerB, DEMO.ownerC], {
      approve: () => A.mm.transaction({ to: c.deployment.factory }),
    })
    config.wallet = wallet
    save()
    await app.nav(A.page, 'Balances')
    for (const [label, input, amount, to] of [
      ['Fund ETH', 'Send ETH to Wallet', '1', wallet],
      ['Fund TKN', 'Transfer TKN to Wallet', '100', c.deployment.demoToken],
      ['Deposit Gas', 'EntryPoint depositTo', '0.1', c.deployment.entryPoint],
    ]) {
      await A.page.getByLabel(input, { exact: true }).fill(amount)
      await app.button(A.page, label).click()
      await A.mm.transaction({ to })
      await expect(A.page.locator('.banner-title').filter({ hasText: 'confirmed' })).toBeVisible({ timeout: 30_000 })
      await expect(app.button(A.page, label)).toBeEnabled()
    }
  } else {
    await app.selectWallet(A.page, wallet)
  }
  // MetaMask serves cached block data for a few seconds, so owner B may need a second discovery.
  await expect(async () => {
    await app.nav(B.page, 'Wallets')
    await app.button(B.page, 'Refresh').first().click()
    await app.selectWallet(B.page, wallet)
  }).toPass({ timeout: 90_000, intervals: [3_000] })

  // Pending proposal: frozen and exported, no approvals yet. The user signs as A, imports in B, signs and submits.
  const draft = await app.prepareProposal(A.page, { asset: 'ETH', recipient: DEMO.recipient, amount: '0.1' })
  const { buffer, proposal } = await app.exportProposal(A.page)
  writeFileSync(join(root, 'pending-proposal.json'), buffer)
  config.pending = { userOpHash: proposal.userOpHash, nonce: BigInt(proposal.userOperation.nonce).toString(), asset: 'ETH',
    amount: '0.1', recipient: DEMO.recipient, quote: draft.estimate, file: '.work/demo/pending-proposal.json' }
  save()
  c.provider.destroy()
  for (const { mm } of Object.values(owners)) await mm.context.close()
  console.log('Prepared wallet', wallet, 'and pending proposal', config.pending)
  await browsers()
}

async function status() {
  const checks = []
  const add = (name, ok, detail) => checks.push({ name, ok: Boolean(ok), detail })
  add('stack process', config.stackPid && alive(config.stackPid), `pid ${config.stackPid ?? '—'}`)
  const block = await rpc('http://127.0.0.1:8545', 'eth_blockNumber')
  add('anvil :8545', block, block ? `chain 31337, block ${BigInt(block)}` : 'not responding')
  const health = await probe('http://127.0.0.1:4337/health')
  add('alto :4337', health?.ok, health ? `HTTP ${health.status}` : 'not responding')
  const kubo = await probe('http://127.0.0.1:5001/api/v0/version', { method: 'POST' })
  add('kubo :5001', kubo?.ok, kubo?.ok ? `Kubo ${(await kubo.json()).Version}` : 'not responding')
  const page = await probe(appUrl)
  add(`app :${config.appPort}`, page?.ok, appUrl)
  const viaProxy = await rpc(`${appUrl}bundler`, 'eth_chainId')
  add('bundler proxy', viaProxy === '0x7a69', `${appUrl}bundler`)
  for (const [name, p] of Object.entries(PROFILES)) {
    const b = config.browsers?.[name]
    add(`${p.title} browser`, b && alive(b.pid) && await probe(`http://127.0.0.1:${p.port}/json/version`), b ? `pid ${b.pid}` : 'not opened')
  }
  for (const c of checks) console.log(`${c.ok ? ' ok ' : 'FAIL'}  ${c.name.padEnd(16)} ${c.detail}`)
  if (config.wallet) console.log(`wallet ${config.wallet}`)
  if (config.pending) console.log(`pending ${config.pending.amount} ${config.pending.asset} → ${config.pending.recipient} nonce ${config.pending.nonce} (${config.pending.file})`)
  if (checks.some(c => !c.ok)) process.exitCode = 1
}

const commands = { start, stop, status, browsers, prepare, unlock }
const command = process.argv[2]
assert(commands[command], `Usage: node scripts/demo.mjs ${Object.keys(commands).join('|')}`)
await commands[command]()
process.exit(process.exitCode ?? 0)

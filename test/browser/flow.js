// Dev-only browser check of the M2 modules, not application UI. Served by `npm run dev`, it runs the module
// flow from a page on http://127.0.0.1:5173 through the /bundler proxy, with any EIP-1193 provider:
//   const flow = await import('/test/browser/flow.js')
//   const deployment = await (await fetch('/.work/fixture/addresses.json')).json()  // or /src/contracts/addresses.json
//   await flow.run(window.ethereum, { deployment })   // MetaMask with lab accounts 1 and 2 connected (manual)
//   await flow.run(flow.anvil(), { deployment })      // Anvil's unlocked test accounts (automated, not MetaMask)
// The first two connected accounts become owners A and B of a new 2-of-3 wallet with lab account 3. A pays for
// creation, funding and deposits. Each step is logged; the result object is returned.
import { BrowserProvider, Contract, parseEther } from 'ethers'
import factoryAbi from '../../src/contracts/abi/IWalletFactory.json' with { type: 'json' }
import entryPointAbi from '../../src/contracts/abi/EntryPoint.json' with { type: 'json' }
import { addApproval, signApproval } from '../../src/utils/SignatureUtils.js'
import { exportProposal, importProposal, inspect, prepare, quote, receipt, submit } from '../../src/utils/UserOperation.js'

const THIRD_OWNER = '0x90F79bf6EB2c4f870365E785982E1f101E93b906'   // lab account 3
const RECIPIENT = '0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc'     // lab account 5

/** EIP-1193 bridge from the page to Anvil's unlocked accounts. Stands in for a wallet; it is not MetaMask. */
export const anvil = (url = 'http://127.0.0.1:8545') => ({
  async request({ method, params = [] }) {
    const response = await fetch(url, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: method === 'eth_requestAccounts' ? 'eth_accounts' : method, params })
    })
    const { result, error } = await response.json()
    if (error) throw Object.assign(new Error(error.message), { code: error.code, data: error.data })
    return result
  }
})

export async function run(ethereum, { deployment, bundlerUrl = '/bundler', log = console.log } = {}) {
  if (!deployment) throw Error('Pass the deployment manifest')
  const step = (label, value) => { log(`${label}:`, value); return value }
  const provider = new BrowserProvider(ethereum)
  const [a, b] = await provider.send('eth_requestAccounts', [])
  const { chainId } = await provider.getNetwork()
  if (chainId !== 31337n || !b) throw Error(`Need chain 31337 and two connected accounts, got ${chainId} and ${a}, ${b}`)
  const ownerA = await provider.getSigner(a)
  const ownerB = await provider.getSigner(b)
  const owners = [ownerA.address, ownerB.address, THIRD_OWNER]
  step('owners', owners)

  const factory = new Contract(deployment.factory, factoryAbi, ownerA)
  const ep = new Contract(deployment.entryPoint, entryPointAbi, ownerA)
  const mined = await (await factory.createAccount(owners, 2)).wait()
  const wallet = mined.logs.filter(l => l.address === deployment.factory).map(l => factory.interface.parseLog(l))
    .find(e => e?.name === 'AccountCreated').args.account
  if (!(await factory.getAccountsByOwner(ownerB.address)).includes(wallet)) throw Error('Wallet not discoverable')
  await (await ownerA.sendTransaction({ to: wallet, value: parseEther('0.02') })).wait()
  step('wallet', wallet)

  // Separate provider instances per owner, as two browsers would have.
  const ctxA = { provider, bundlerUrl, deployment, wallet }
  const ctxB = { provider: new BrowserProvider(ethereum), bundlerUrl, deployment, wallet }
  const transfer = { asset: 'ETH', recipient: RECIPIENT, amount: parseEther('0.01') }
  const required = await quote(ctxA, transfer).then(() => 0n, error => {
    if (error.code !== 'INSUFFICIENT_FUNDS' || error.required === undefined) throw error
    return error.required
  })
  if (required) await (await ep.depositTo(wallet, { value: required })).wait()
  const offer = step('quote', await quote(ctxA, transfer))
  const proposal = await prepare(ctxA, transfer, { callGasLimit: offer.recommended.callGasLimit + 10000n })
  const view = step('inspect', await inspect(ctxA, proposal))

  const first = addApproval(proposal, await signApproval(ownerA, proposal.userOpHash), view.owners, view.threshold)
  const text = exportProposal(first)
  const file = step('exported bytes', text.length)
  const imported = await importProposal(ctxB, text)
  const complete = addApproval(imported, await signApproval(ownerB, imported.userOpHash), view.owners, view.threshold)
  step('approvals', complete.signatures.map(s => s.signer))

  const shortfall = view.maxCost - await ep.balanceOf(wallet)
  if (shortfall > 0n) await (await ep.depositTo(wallet, { value: shortfall })).wait()
  const before = await provider.getBalance(RECIPIENT)
  const hash = step('submitted', await submit(ctxB, complete))
  let result = null
  for (let i = 0; i < 60 && result === null; ++i) {
    await new Promise(resolve => setTimeout(resolve, 500))
    result = await receipt(ctxB, hash)
  }
  step('receipt', result)
  const received = await provider.getBalance(RECIPIENT) - before
  const nonce = await ep.getNonce(wallet, 0)
  if (result?.status !== 'success' || received !== transfer.amount || nonce !== 1n) throw Error('Unexpected outcome')
  return { wallet, hash, txHash: result.txHash, file, estimatedCost: offer.estimatedCost, maxCost: view.maxCost,
    actualGasCost: result.actualGasCost, actualGasUsed: result.actualGasUsed, received, nonce }
}

# M3 · Using the M2 client modules

How the React app drives wallets, proposals and the bundler with M2's [UserOperation.js](../../src/utils/UserOperation.js) and [SignatureUtils.js](../../src/utils/SignatureUtils.js). The signatures and rules are those of [v1](../INTERFACES.md), unchanged. The modules use only ethers v6, `fetch` and `TextEncoder`. They have no React state, Node imports or storage, and they never request a key. M3 keeps owning UI state, `EthersUtils.js`, creation and funding transactions, event history and subscriptions. Snippets for those parts are suggestions for M3's own code.

> **Verification status.** Everything below was exercised in Node with ethers `BrowserProvider` instances over an EIP-1193 bridge to Anvil's unlocked test accounts. Each owner had a separate provider, and the bundler was reached through the Vite proxy. The modules also bundle cleanly with Vite. **No real MetaMask session or browser tab has run this code yet.** Treat the first MetaMask run as part of integration.

## 1. Local stack and connection

```sh
npm run chain                  # terminal 1 · Anvil 127.0.0.1:8545, chain 31337
npm run deploy                 # product manifest src/contracts/addresses.json (after M1 merges)
npm run deploy -- --fixture    # until then: Phase 0 probe factory, .work/fixture/addresses.json, ETH only
npm run bundler                # terminal 2 · Alto 127.0.0.1:4337
npm run dev                    # terminal 3 · Vite 127.0.0.1:5173, proxies /bundler to Alto
```

The browser must reach Alto **only** through the same-origin proxy in [vite.config.js](../../vite.config.js): `ctx.bundlerUrl = '/bundler'`. Alto keeps CORS disabled, because its own `--enable-cors` would accept any website. Never point the app at `http://127.0.0.1:4337` directly, and never expose ports 8545, 4337 or 5173 beyond loopback. MetaMask itself talks to Anvil. Add a network with RPC `http://127.0.0.1:8545` and chain ID 31337, and import only the lab accounts listed in [DEPLOYMENT.md](../DEPLOYMENT.md).

The product manifest is git-ignored and may be missing. This pattern builds either way; Vite gives an empty match when the file is absent:

```js
import { BrowserProvider } from 'ethers'
const found = import.meta.glob('/src/contracts/addresses.json', { eager: true, import: 'default' })
export const deployment = found['/src/contracts/addresses.json'] ?? null   // null → "run npm run deploy"

const provider = new BrowserProvider(window.ethereum)           // after eth_requestAccounts, chain 0x7a69
const ctx = { provider, bundlerUrl: '/bundler', deployment, wallet: selectedWalletAddress }  // EIP-55 wallet
```

Restart `npm run dev` if a manifest written after startup is not picked up. Build a new `ctx` whenever the account, chain, wallet or manifest changes, and discard proposals that belong to the old context.

## 2. Wallets, policy and balances (M3 code)

```js
import { Contract, Interface } from 'ethers'
import factoryAbi from './contracts/abi/IWalletFactory.json'
import accountAbi from './contracts/abi/IMultiSigAccount.json'
import tokenAbi from './contracts/abi/IDemoToken.json'
import entryPointAbi from './contracts/abi/EntryPoint.json'

const signer = await provider.getSigner()
const factory = new Contract(deployment.factory, factoryAbi, signer)
const mined = await (await factory.createAccount(owners, threshold)).wait()   // owners: EIP-55, 2 ≤ M ≤ N ≤ 10
const wallet = mined.logs.filter(l => l.address === deployment.factory)
  .map(l => factory.interface.parseLog(l)).find(e => e?.name === 'AccountCreated').args.account

const listed = await factory.getAccountsByOwner(await signer.getAddress())   // anyone can list you: verify each
const account = new Contract(wallet, accountAbi, provider)
const [owners, threshold, entryPoint] = await Promise.all([account.getOwners(), account.threshold(), account.entryPoint()])

const ep = new Contract(deployment.entryPoint, entryPointAbi, provider)
const balances = {
  eth: await provider.getBalance(wallet),                                              // bigint wei
  token: await new Contract(deployment.demoToken, tokenAbi, provider).balanceOf(wallet), // bigint, 18 decimals
  deposit: await ep.balanceOf(wallet)                                                  // gas reserve at EntryPoint
}
await (await new Contract(deployment.entryPoint, entryPointAbi, signer).depositTo(wallet, { value })).wait()
```

Fund assets with ordinary transfers to `wallet`, such as `signer.sendTransaction` or `token.transfer`. The gas deposit is separate from the wallet's ETH. Use `parseEther` and `parseUnits(x, 18)`, keep amounts as bigint and never as Number.

## 3. Create a proposal

```js
import { prepare, inspect, exportProposal, importProposal, submit, receipt } from './utils/UserOperation.js'
import { signApproval, addApproval } from './utils/SignatureUtils.js'

const transfer = { asset: 'ETH', recipient, amount: parseEther('0.01') }  // or { asset: 'TKN', ..., amount: parseUnits('1', 18) }
let proposal
try {
  proposal = await prepare(ctx, transfer)               // optional 3rd arg: reviewed bigint increases, e.g. { callGasLimit: 150000n }
} catch (error) {
  if (error.code === 'INSUFFICIENT_FUNDS' && error.deposit !== undefined) {
    // error.required (bigint wei) must be deposited before the bundler can estimate
  }
  throw error
}
const view = await inspect(ctx, proposal)
// view = { transfer: { asset, recipient, amount }, owners: [...], threshold: 2, maxCost: 527904052000000n, deposit: 546144755200000n }
```

`prepare` performs these steps:

1. Checks the provider and bundler chain and the EntryPoint.
2. Reads the wallet's owners, threshold and key-0 nonce.
3. Checks the asset balance.
4. Quotes fees from the bundler.
5. Estimates with M dummy approvals.
6. Freezes every signed field. Each gas limit is max(⌈125 % of the estimate⌉, floor). The floors are call 100,000, verification 100,000 + 50,000 × M, and pre-verification 100,000.
7. Takes the hash from `EntryPoint.getUserOpHash`, which must equal the local ERC-4337 derivation.

The result is an unsigned proposal: `{ schemaVersion: 1, chainId: '31337', entryPoint, userOperation, userOpHash, signatures: [] }`.

Before asking for a signature, show these from `view` and `proposal.userOperation`:

- network
- wallet
- asset and token address
- recipient
- integer units and human amount
- nonce
- gas limits and fee caps
- `maxCost`
- `deposit`

If `deposit < maxCost`, ask for a `depositTo` top-up; `submit` refuses until it is covered. To change anything, including the amount, recipient, fees or limits, call `prepare` again. That produces a new hash, and every earlier approval becomes worthless. Never edit `proposal.userOperation` yourself.

## 4. Collect approvals and exchange files

```js
const signer = await provider.getSigner()                       // the connected owner
const approval = await signApproval(signer, proposal.userOpHash)  // MetaMask personal_sign over the 32 raw bytes
proposal = addApproval(proposal, approval, view.owners, view.threshold)  // new object, ascending by signer

const text = exportProposal(proposal)   // canonical JSON, ≤ 64 KiB; offer it as a .json download
const received = await importProposal(ctx, await file.text())  // untrusted: strict schema, live re-inspection
```

A partially signed export looks like the [fixture](../proposal.example.json) with fewer entries in `signatures`. Approvals are `{ signer, signature }`, where `signature` is 65 lowercase-hex bytes.

`personal_sign` shows MetaMask users only an opaque hex hash. Tell them so, and never request a signature before the decoded preview. A user rejection (4001 / `ACTION_REJECTED`) propagates unchanged and leaves the proposal intact.

`importProposal` re-derives everything, as does `inspect`:

- chain, EntryPoint and the selected wallet
- canonical calldata: only an ETH transfer or a DemoToken `transfer`, re-encoded byte for byte
- the hash, both locally and from the EntryPoint
- the current nonce
- every approval: recovery equal to the claimed owner, current ownership, no duplicates, strictly ascending order, at most M

How to treat approvals in the UI:
- Count `proposal.signatures.length` only after `importProposal` or `inspect` has succeeded.
- Disable signing for non-owners and for owners already listed.
- To merge another owner's file, import it, then `addApproval` each signature from it that you don't have yet.

## 5. Submit and track

```js
const hash = await submit(ctx, proposal)       // needs exactly M approvals and deposit ≥ maxCost; sends once
let result = null
while (result === null) { await sleep(1000); result = await receipt(ctx, hash) }   // one query per call; null = pending
// { status: 'success', hash, txHash: '0x…', actualGasCost: 210918258321150n, actualGasUsed: 171025n, reason: null }
```

Any holder of M valid approvals may submit. Persist `hash` so a timeout or page reload can resume polling, since a timeout means the outcome is unknown, not that it failed. `receipt` checks the mined EntryPoint transaction and that operation's own logs: the `UserOperationEvent`, the wallet's `Executed` event and, for TKN, the matching `Transfer`. An outer transaction can succeed while the operation fails. In that case `status` is `'failed'` and `reason` holds the decoded account error, such as `TransferFailed()`. Either outcome consumes the nonce, so start a new proposal afterwards. Refresh balances after a result.

## 6. Errors

Every module error is an `Error` with `code`, a readable `message` and the original `cause`. Where useful it also carries `reason` (the decoded revert), or `required` together with `deposit` or `available` (bigint).

|code|Typical cause|Suggested UI action|
|---|---|---|
|DOMAIN|Wrong chain, bundler on another chain, no EntryPoint or wallet code after a reset, proposal for another wallet|Switch network or wallet, redeploy, or discard the proposal|
|INVALID_PROPOSAL|Malformed, oversized or altered file; unsupported call; bad transfer input|Reject the file and say it was modified or is not a v1 proposal|
|STALE_NONCE|The wallet moved past this nonce (executed, replaced or old file)|Discard and prepare a new proposal|
|INVALID_SIGNATURE|Non-owner, duplicate, wrong order, non-canonical or foreign-hash approval|Do not count it; show which signer failed|
|INSUFFICIENT_SIGNATURES|Fewer than M approvals at submission|Keep collecting|
|INSUFFICIENT_FUNDS|Asset balance below the amount, or deposit below estimation or max cost (`error.required`)|Offer funding or `depositTo` for the shortfall|
|ESTIMATION|Bundler simulation failed, e.g. `InvalidCall()`, or a limit below the recommendation|Show `error.reason`; adjust the transfer or limits|
|BUNDLER|Bundler unreachable, unexpected answer or hash mismatch|Ask to start `npm run bundler`; when submitting, resume via `receipt`|
|RPC|Chain read failed|Retry the read; check the MetaMask network|

Bundler rejections map AA codes: AA21 → INSUFFICIENT_FUNDS, AA24 → INVALID_SIGNATURE, AA25 → STALE_NONCE. The bundler's message stays in `message`. The modules never retry writes.

## 7. Known limits for M3

- **Fixture only.** Until M1 merges, wallets are created by the test-only factory over the Phase 0 probe. That probe only works as 2-of-3 with ETH. TKN proposals are encoded correctly, but the probe rejects them with `ESTIMATION … InvalidCall()`. Label any fixture screen as such, and never show fixture results as the demo.
- **Real MetaMask still unverified.** Prompts, account switching and EIP-1193 errors from a real extension have not been verified. Report the first results to M2.
- **Owner lists.** `getAccountsByOwner` can be spammed. Always confirm owners, threshold and EntryPoint before you offer a wallet.

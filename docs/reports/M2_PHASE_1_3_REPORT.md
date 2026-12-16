# M2 · Phase 1.3 report: UserOperations and signature management

**16 December 2026 · branch feature/blockchain-integration · verdict: CONDITIONAL PASS**

The reusable v1 client modules are implemented, tested offline and exercised end to end through the real Alto bundler. Two independent owner contexts exchange a proposal file. The run also went through the Vite proxy that the browser app will use.

Three limits remain:
- **The wallet is still the Phase 0 fixture.** M1 has no branch, so there is no production account, no ERC-20 execution and no production manifest.
- **Signing was done by ethers `BrowserProvider` over an EIP-1193 bridge to Anvil's test accounts.** No real MetaMask session or browser tab has run the modules.
- **No production or browser verification is claimed.**

## Preparation

- **Remote.** On 16 December 2026 the remote held only `main`, `phase-0/bootstrap` and this branch. M1 and M3 have pushed nothing, so `WalletFactory.sol` is still deferred, as the brief requires.
- **Earlier work.** Every Phase 1.1 and 1.2 check still passes. No dependency changed. The Phase 1.2 e2e script was converted to use the modules rather than duplicated.
- **University sources.** They are still unavailable, so this report follows [REQUIREMENTS.md](../REQUIREMENTS.md) and the frozen [interfaces](../INTERFACES.md).

## Implemented

|Item|What it does|
|---|---|
|[UserOperation.js](../../src/utils/UserOperation.js)|The v1 exports `pack`, `prepare`, `inspect`, `importProposal`, `exportProposal`, `submit` and `receipt`. Details are in the next section.|
|[SignatureUtils.js](../../src/utils/SignatureUtils.js)|The v1 exports `signApproval`, `verifyApprovals`, `addApproval` and `encodeSignatures`. `signApproval` uses `personal_sign` over the raw 32 bytes (EIP-191). Validation mirrors the account, and adding an approval never mutates or double-counts.|
|[vite.config.js](../../vite.config.js)|The dev server binds 127.0.0.1:5173 with a fixed port. The same-origin `/bundler` proxy forwards to Alto at 127.0.0.1:4337.|
|[test/proposal.test.mjs](../../test/proposal.test.mjs) · `npm run test:js`|Six offline `node:test` checks, now part of `npm run check`.|
|[e2e.mjs](../../scripts/e2e.mjs)|Runs the brief's 10-step flow and its rejection cases using only the modules. The gate runs it on a disposable chain and bundler.|
|[M3_WEB3_INTEGRATION.md](../handoffs/M3_WEB3_INTEGRATION.md)|Imports, `ctx` construction, wallet, balance and deposit snippets for M3's own code, the proposal lifecycle, file exchange, submission and polling, sample outputs, the error-code table, and known limits.|

**What `UserOperation.js` does.**
- **Context.** It reads the provider chain, bundler chain, supported EntryPoint, EntryPoint and wallet code, the wallet's `entryPoint()`, owners, threshold and key-0 nonce afresh on every call. Nothing is cached.
- **Encoding.** It encodes only an ETH `execute(recipient, wei, 0x)` or a DemoToken `execute(token, 0, transfer(to, units))`. It decodes those two shapes strictly and requires a byte-equal canonical re-encoding.
- **Estimation and prefund.**
  - Fees come from the bundler quote.
  - The estimate uses M dummy approvals.
  - Each gas limit becomes max(⌈125 % of the estimate⌉, floor). The floors are call 100,000, verification 100,000 + 50,000 × M, and pre-verification 100,000.
  - Reviewed increases are allowed; values below the recommendation are rejected.
  - Maximum cost is (call + verification + pre-verification) × maxFeePerGas. Prefund shortfalls report `required` as a bigint.
- **Hash.** It derives the hash locally with `TypedDataEncoder` (ERC-4337 v0.8 domain) and requires it to equal `EntryPoint.getUserOpHash`.
- **Untrusted files.**
  - Input is limited to 64 KiB.
  - Duplicate keys are detected; plain `JSON.parse` would silently keep only the last value.
  - Keys must be exactly those of v1, with correct types.
  - Addresses must be EIP-55; quantities minimal lowercase; byte fields lowercase.
  - Nonces must use key 0. Gas values must lie in 1 to 2^120 − 1. The priority fee must not exceed the fee cap.
  - Chain, EntryPoint and wallet must match.
  - All of this is checked **before any network access**. The live nonce, the EntryPoint hash and the approvals are checked afterwards.
- **Submission.** `submit` re-inspects, requires exactly M approvals and a deposit covering the maximum cost, and sends once without retrying. A returned hash that differs is rejected.
- **Receipts.** `receipt` makes one query and returns `null` while pending. Otherwise it verifies the mined EntryPoint transaction and scopes logs to the operation, between the previous operation boundary and its `UserOperationEvent`. It requires the wallet's `Executed` event and, for TKN, the matching `Transfer`. On failure it decodes `UserOperationRevertReason` into account errors, `Error(string)` or `Panic`.
- **Errors.** All errors carry the v1 codes with `cause`. AA21, AA24 and AA25 map to INSUFFICIENT_FUNDS, INVALID_SIGNATURE and STALE_NONCE. A user rejection (4001 / `ACTION_REJECTED`) passes through unchanged.

**What `SignatureUtils.js` checks.** Each approval must be exactly 65 lowercase-hex bytes with v 27 or 28, nonzero r and s, and low s. Recovery from `toEthSignedMessageHash(hash)` must equal the claimed EIP-55 signer, and that signer must be a current owner. Approvals must be unique and strictly ascending. A file may hold at most M approvals; `encodeSignatures` requires exactly M.

**Finding: ethers alone is not enough.** ethers v6 treats v = 0/1 as 27/28 and recovers the *same* signer, while the contract's OpenZeppelin `tryRecover` rejects those values. The module checks the raw v byte explicitly. A test covers it, and removing the check makes that test fail.

## Public JavaScript interface (frozen v1, unchanged)

```text
SignatureUtils.js  signApproval(signer, hash) → Promise<Approval>
                   verifyApprovals(hash, approvals, owners, threshold) → Approval[]
                   addApproval(proposal, approval, owners, threshold) → Proposal
                   encodeSignatures(proposal, owners, threshold) → hex
UserOperation.js   pack(op, signature='0x') → tuple
                   prepare(ctx, transfer, limits={}) → Promise<Proposal>
                   inspect(ctx, proposal) → Promise<{transfer, owners, threshold, maxCost, deposit}>
                   importProposal(ctx, text) → Promise<Proposal>
                   exportProposal(proposal) → string
                   submit(ctx, proposal) → Promise<hash>
                   receipt(ctx, hash) → Promise<null | {status, hash, txHash, actualGasCost, actualGasUsed, reason}>
ctx = { provider, bundlerUrl, deployment, wallet }   transfer = { asset: 'ETH'|'TKN', recipient, amount: bigint }
```

There are no extra exports. Wallet creation, discovery, balances and deposits stay with M3's `EthersUtils.js`, per v1 ownership. The handoff gives tested-shape ethers snippets for them; those snippets mirror what e2e runs.

## Verification results

**Offline tests** (`npm run test:js`, 6 of 6):

1. The frozen vector: `pack` reproduces its hash, and both owners encode to 130 ascending bytes.
2. Approvals are rejected for each of these cases: duplicate, descending order, outsider, claimed signer ≠ recovered signer, v = 0 or 1 (which ethers accepts), high s, truncated, uppercase hex, extra key, and more than M.
3. `addApproval` sorts, rejects duplicates, outsiders and foreign hashes, does not mutate its input, and `encodeSignatures` with 1 of 2 returns INSUFFICIENT_SIGNATURES.
4. `exportProposal` round-trips the frozen file byte for byte, including from reordered keys.
5. Sixteen malformed, altered or foreign files are rejected **with `provider: null`**, which proves no RPC happens first. They include oversized input, duplicate key, unknown or missing key, wrong types, lowercase address, `0x00` nonce, gas above 2^120 − 1, tip above cap, nonzero nonce key, fee or recipient changed after signing, an arbitrary call, another chain and another wallet.
6. Vite bundles both modules for the browser; they import only `ethers`, the ABIs and each other.

I also mutation-checked the tests. Removing the v check, the duplicate-key scan or the local-hash comparison each made the intended test fail. All three were restored.

**End to end on the long-running stack through the Vite proxy.** The setup was:
- `npm run chain`
- `npm run deploy -- --fixture` (factory `0xe7f1725E…0512`)
- `npm run bundler` (executor `0x6c992262765afb647Fbfc7B66724E7f7EB2769b8`)
- `npm run dev`
- `BUNDLER_URL=http://127.0.0.1:5173/bundler npm run e2e -- --fixture`, which exited 0

|Step|Observed|
|---|---|
|1 Create a 2-of-3 wallet|`0xCafac3dD18aC6c6e92c921884f9E4176737C052c`, created by account 4 in `0x48a19cf980d50cdb0eb337b1bd28656f215555e969c390aa682efb2190e0b9b2`. Found through the log and `getAccountsByOwner`; funded with 0.03 ETH.|
|2–3 Build, estimate, finalize|The first `prepare` returned INSUFFICIENT_FUNDS with `required` 546,144,755,200,000 wei. After `depositTo`, the proposal was `0xde7646670dabfcc0386c836c4cf62891b74c6888a005ba9d84a84218990a1896` with limits 100,000 / 200,000 / 100,000 and maxFee 1,319,760,130 wei. Maximum cost 527,904,052,000,000 wei, covered by the deposit.|
|4–5 Owner 1 signs and exports|`0x7099…79C8` signed via BrowserProvider `personal_sign`; the export was 1,020 bytes with 1 of 2 approvals.|
|6–7 Independent import and second signature|In a separate BrowserProvider context, `importProposal` re-inspected the file and decoded 0.01 ETH to account 5. Owner `0x3C44…93BC` signed: 2 of 2.|
|8 Submit through Alto|`submit` sent `eth_sendUserOperation` via `/bundler`; the hash was confirmed.|
|9 Receipt|`receipt` → `success`. Bundle transaction `0xd5540d3a38e395df4eb5e4f0e98149afce0963dc2d7ec905d39d5709833a1786`; actualGasUsed 171,025; actualGasCost 210,918,258,321,150 wei. The deposit fell by exactly that amount.|
|10 Balances and nonce|Recipient +0.01 ETH, wallet −0.01 ETH, nonce 0 → 1.|

**Cast check of the bundle transaction.** Status 1, block 13. Sent from that run's Alto executor to the EntryPoint. Logs: BeforeExecution, the wallet's `Executed`, then `UserOperationEvent`. Afterwards `getNonce` returned 1 and the wallet held 0.02 ETH and the 5 TKN used for the fixture check.

**Rejections in the same run:**

|Case|Result|
|---|---|
|Duplicate approval from owner 1|INVALID_SIGNATURE; count stays 1|
|Valid `personal_sign` from non-owner account 6|INVALID_SIGNATURE|
|Submission with 1 of 2|INSUFFICIENT_SIGNATURES; never sent|
|Fee +1 wei with the hash recomputed from the EntryPoint|INVALID_SIGNATURE on import (the approvals no longer recover to owners)|
|Fee or recipient changed without recomputing the hash|INVALID_PROPOSAL (offline test 5)|
|Import of the executed file|STALE_NONCE|
|Resubmission of the executed file|STALE_NONCE; never sent|
|Unknown hash|`receipt` → `null`|
|TKN proposal on the ETH-only probe|ESTIMATION, message "UserOperation reverted during simulation with reason: 0xae962d4e (InvalidCall())", `reason` `InvalidCall()`|

**Vite proxy and CORS.**
- `GET /bundler/health` returned 200, and `eth_supportedEntryPoints` through `/bundler` returned v0.8.0.
- A cross-origin preflight to Alto from `https://evil.example` got 404 with no CORS headers.
- The same preflight to the proxy got 204 **without** `Access-Control-Allow-Origin`, so a browser blocks it.
- A `text/plain` simple request through the proxy was refused by Alto ("content-type must be application/json").

All processes were stopped afterwards.

**Clean-checkout gate.** I cloned the branch at `700ac09` from GitHub and ran `npm ci --ignore-scripts` with SSH disabled; 458 packages installed. `npm run check` exited 0 and `git status` stayed clean. The gate covers formatting, compilation (51 files), the ABI and surface checks, the 7 Forge tests, the 6 JS tests, the Vite build, the Phase 0 spike (AA24 at Alto and the EntryPoint, AA25) and the full module e2e on a disposable chain and bundler, with the same proposal hash `0xde764667…`. `npm audit --omit=dev` found 0 vulnerabilities.

## Signer and browser status

|Layer|Status|
|---|---|
|Approval cryptography and encoding|Verified: the frozen vector plus real approvals accepted by the real EntryPoint and the fixture account|
|ethers `BrowserProvider` → EIP-1193 `personal_sign`|Verified in Node over a bridge to Anvil's unlocked test accounts|
|Bundler access from the app origin|Verified at HTTP level through the Vite proxy, with Node `fetch` as client|
|Browser runtime of the modules|Vite bundles them. **Not executed in a browser tab.**|
|MetaMask extension (prompts, rejections, account and chain switching)|**Not verified.** No MetaMask session was used.|

## Fixture versus production

|Aspect|Fixture (verified)|Production (M1 account)|
|---|---|---|
|Proposal lifecycle, file exchange, approvals, submit, receipt|Verified for ETH 2-of-3|Not verified|
|ERC-20 transfer through the wallet|The encoding reaches the account, and the probe rejects it as designed|**Blocked on M1**|
|Thresholds other than 2-of-3, the verification floor for larger M|The code supports 2 ≤ M ≤ N ≤ 10; the probe accepts only 2-of-3|Not verified|
|Failed-execution receipt (T17, `status: 'failed'`)|The decoding path exists but has not run; the ETH-only probe offers no clean failing case|Not verified|
|Production `WalletFactory` and manifest|Product mode still refuses to deploy; the fixture manifest stays in `.work/fixture/`|Blocked on M1|

## University requirements touched

The professor awards points. The table shows evidence only, from fixture-backed runs.

|ID / T|Evidence|
|---|---|
|WEB-02 (M2 share: function calls through a Web3 library)|ethers v6 modules prepare, sign, submit and track operations. M3 owns the UI.|
|WEBO-02 gas estimates and limit control|Bundler estimate, the 125 % / floor rule, reviewed overrides that may only increase, maximum cost against the deposit|
|WEBO-03 transaction state and exceptions (M2 share)|Structured error codes, `null` (pending), success or failed status, decoded reasons, rejection passthrough|
|SCO-01 libraries, SCO-04 ERC-4337 and ERC-20|ethers v6 and OpenZeppelin semantics. Real EntryPoint v0.8.0 and Alto. ERC-20 encoding built, but execution blocked|
|SCO-02 tests|`node:test` offline boundary checks plus the real Anvil and Alto flow in the gate|
|T04–07 threshold and membership, T09 replay, T14 prefund, T15 import tampering|Demonstrated at the module boundary (above); T04–07 and T09 also on chain via the spike|

## Remaining dependencies and blockers

1. **M1 (blocking production).** M1 must deliver `MultiSigAccount.sol` with the v1 constructor, `missingAccountFunds` handling and the ERC-20 path. M2 will then:
   - add the eight-line `WalletFactory`;
   - run the product deployment;
   - switch e2e and the gate to product mode;
   - add the TKN transfer and a T17 failed-execution case;
   - recalibrate floors for M > 2;
   - ask M1 to review the approval codec against their `validateUserOp`.
2. **M3.** M3 should run the modules in the real app with MetaMask, using the `/bundler` proxy and the manifest import pattern from the handoff, then report prompt and switching behavior. M3 owns `EthersUtils.js`, history and subscriptions.
3. **Carried over.** Alto `--no-safe-mode` is acceptable only for trusted local use. `getAccountsByOwner` can be spammed. Linux and WSL have not been run. Signatures never expire, and an Anvil reset can revive an old file, so discard approvals after a reset.

## Revision

- **Verified implementation:** `700ac09` (clean-checkout gate above). This report is committed on top of it.
- **Commits in this phase**, on top of `427fc51`:
  - `3c4206d` modules and offline tests
  - `f0efa73` module-based e2e
  - `1c241e3` Vite proxy
  - `9d917ea` and `7def0a8` M3 handoff and docs
  - `700ac09` error hardening
- **Remote:** `origin/feature/blockchain-integration` is pushed and up to date. It has not been merged into `main`.

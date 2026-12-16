# M2 · Phase 1.4 report: gas management and frontend readiness

**16 December 2026 · branch feature/blockchain-integration · verdict: CONDITIONAL PASS**

**What is done:**
- The gas requirements M2 owns are complete and verified on the real stack. One gap was found and closed with a single additive, read-only export.
- The M3 handoff now covers connection, account and chain changes, gas display and configuration, and every display state.
- The modules ran in a real Chrome tab through Vite and the `/bundler` proxy.

**What is not done:**
- **MetaMask is not verified.** This Chrome profile has no wallet extension. The manual procedure is written and pending.
- **Production is not verified.** M1 has still pushed nothing, so all evidence uses the Phase 0 fixture.

## Preparation

- On 16 December 2026 the remote held `main` (9bd8773), `phase-0/bootstrap` and this branch. M1 and M3 have pushed nothing.
- No dependency or pin changed. No frozen signature changed.
- I reviewed the Phase 1.3 code against each gas item in the brief before writing anything. The only genuine gap was that `prepare` discarded the bundler's raw estimate (next section).

## Reused without change

| Capability | Where | Evidence |
|---|---|---|
| Fee quote, estimation with M dummy approvals, 125 % / floor rule, reviewed increases only | `prepare` | Phase 1.3 e2e and gate |
| Maximum cost, deposit check, INSUFFICIENT_FUNDS with `required` and `deposit` | `prepare`, `inspect`, `submit` | Phase 1.3; now also at submission (below) |
| Signed gas or fee fields are immutable | `checkProposal`, hash re-derivation, approval recovery | Offline test 5 (changed fee → INVALID_PROPOSAL); e2e fee +1 wei with recomputed hash → INVALID_SIGNATURE |
| `actualGasUsed` and `actualGasCost` from the operation's own `UserOperationEvent` | `receipt` | Phase 1.3; now checked against the block price (below) |
| Proposal files, approvals, submission, error codes, Vite proxy | Phase 1.3 modules | 6 JS tests, e2e, gate |

## New in this phase

**1. `quote(ctx, transfer, limits = {})` in UserOperation.js (additive export).**
- **What it returns** (all bigint): `{estimate, recommended, limits, fees, estimatedCost, maxCost, deposit}`.
- **Why it was needed.** The university requirement and the brief ask for the *estimated* call, verification and pre-verification gas. Before this, the app could only see the final limits, max(⌈125 % estimate⌉, floor). At the 2-of-3 floors that hides the estimate completely: 16,323 call gas estimated against 100,000 signed.
- **Why not change the proposal instead.** The proposal schema is strict and frozen, so a new field would have broken existing files.
- **Behavior of `prepare`.** It now uses the same internal step, so its output and rules are unchanged; the same tests pass with the same proposal hash.
- **Robustness.** A malformed estimate raises BUNDLER rather than a raw `RangeError`.
- **Coordination.** It is documented as a proposed addition in the handoff. `INTERFACES.md` is not edited until M1 and M3 acknowledge it.

**2. `scripts/e2e.mjs` gas checks** (extends the existing flow, not a new test file). On the real stack it now:
- prints the quote;
- raises the call limit before signing;
- shows a below-recommended override refused (ESTIMATION);
- shows submission refused while the deposit is below the larger maximum cost (INSUFFICIENT_FUNDS);
- after execution, asserts that `actualGasCost = actualGasUsed × min(maxFeePerGas, block.baseFee + tip)` and that it is ≤ `maxCost`.

**3. `test/browser/flow.js`.** A dev-only harness, not application UI. Run from a page served by `npm run dev`, it executes the module flow with any EIP-1193 provider:
- an in-page bridge to Anvil's unlocked test accounts, for the automated check;
- `window.ethereum`, for the manual MetaMask check.

**4. Documentation.** The [M3 handoff](../handoffs/M3_WEB3_INTEGRATION.md) gained:
- connecting MetaMask with `BrowserProvider`, chain switch and add;
- `accountsChanged` and `chainChanged` handling with cleanup;
- quote → configure → prepare;
- the three cost figures with real values and why actual exceeds estimated;
- a display-state table (waiting, user-rejected, rejected before execution, pending, succeeded, failed);
- the manual MetaMask procedure.

[DEPLOYMENT.md](../DEPLOYMENT.md) now describes the new e2e steps and the browser harness.

No new framework, module, backend, paymaster or network was added.

## Gas requirements (WEBO-02, T14)

Values below are from the gate on a fresh chain (2-of-3, ETH, call limit raised by 50,000 before signing).

| Requirement | Provided by | Verified value |
|---|---|---|
| Estimated callGasLimit, verificationGasLimit, preVerificationGas | `quote().estimate` | 16,323 / 49,783 / 49,104 |
| Recommended (minimum signable) limits | `quote().recommended` | 100,000 / 200,000 / 100,000 (floors) |
| maxFeePerGas, maxPriorityFeePerGas | `quote().fees`, signed in `userOperation` | 1,319,760,130 / 1,000,000,000 wei |
| Estimated cost | `quote().estimatedCost` = Σ estimate × maxFee | 152,049,564,577,300 wei |
| Maximum reserved cost | `quote().maxCost`, `inspect().maxCost` = Σ limits × maxFee | 593,892,058,500,000 wei |
| Required prefund and available deposit | `error.required` and `error.deposit`, `quote().deposit`, `inspect().deposit` | 546,144,755,200,000 required for estimation; submission refused below 593,892,058,500,000 |
| Insufficient deposit detection | `quote`, `prepare` (estimation), `submit` (maximum) | INSUFFICIENT_FUNDS both times |
| Configurable limits before signing | `limits` argument; below recommended → ESTIMATION | call limit 150,000 signed; 99,999 refused |
| Changed gas or fees need a new operation and new signatures | Hash covers every field; approvals recover only for the signed hash | Fee +1 wei → INVALID_PROPOSAL (unchanged hash) or INVALID_SIGNATURE (recomputed hash) |
| Actual gas used and cost | `receipt().actualGasUsed` and `actualGasCost` | 176,039 gas × 1,204,157,835 wei = 211,978,741,115,565 wei; deposit fell by exactly that |

**How the three costs relate in this run.** The actual cost lies between the estimated and the maximum reserved cost. It exceeds the estimate for two reasons, both checked in the EntryPoint v0.8 source:
- `preVerificationGas` is charged at its signed value.
- When more than 40,000 call gas is unused, 10 % of all unused call gas is charged.

Raising the call limit by 50,000 therefore cost 5,014 more gas than the Phase 1.3 run (171,025). The handoff tells M3 to label the estimate as informational, not as a bound.

## Browser verification (real Chrome, not MetaMask)

Setup: Chrome 159 on macOS, a new tab on `http://127.0.0.1:5173` served by `npm run dev`, against the long-running `npm run chain`, `npm run deploy -- --fixture` and `npm run bundler`. The provider was ethers `BrowserProvider` over an in-page EIP-1193 bridge to Anvil's unlocked accounts 0 and 1.

**Module loading.** The browser loaded the modules from Vite's dev transform. Vite rewrote `with { type: 'json' }` ABI imports into `?import` JS modules, so the import-attribute syntax M2 uses for Node does not break the app.

**Full flow result.** Create a 2-of-3 wallet → quote → prepare with a raised call limit → approval 1 → export (1,020 bytes) → import in a second `BrowserProvider` → approval 2 → top up → submit → poll receipt. The outcome:
- wallet `0x9f1ac54BEF0DD2f6f3462EA0fa94fC62300d3a8e`;
- UserOperation `0x997c9b62da1feb008905de700f8bc40527e728719f24d41996251f6f7be7662b`;
- status `success`, recipient +0.01 ETH, nonce 1;
- estimated 136,998,536,168,220 wei, reserved 487,539,274,620,000 wei, charged 192,812,349,516,451 wei (172,039 gas).

**Independent Cast check of bundle `0xfd6adf534211b1fac52de46e2268227fd8b2847eb8e0e379ebf48262b096e776`.**
- status 1, block 18;
- sent by that bundler run's executor `0xCBF98554feA400a8F5B96154FcA00d34Bcb23FE8` to the EntryPoint;
- logs: BeforeExecution, `Executed`, `UserOperationEvent`;
- `getNonce` returned 1 and `getOwners` returned the three owners.

**Network traffic.** Bundler calls went only to same-origin `/bundler` (HTTP 200); no request went to port 4337. Chain calls went to Anvil. There were no console errors.

**Error handling in the browser:**

| Case | Result |
|---|---|
| Provider reporting chain 1 | `DOMAIN: Connected to chain 1, expected 31337` |
| Wallet answering `personal_sign` with EIP-1193 4001 | `ACTION_REJECTED` propagated unchanged by `signApproval` |
| Fee changed in an imported file | INVALID_PROPOSAL |
| Quote after the deposit was spent | INSUFFICIENT_FUNDS with `required` 559,997,707,200,000 and `deposit` 294,726,925,103,549 |
| Wrong bundler path | `BUNDLER: Bundler answered HTTP 404 without JSON-RPC` |

The 4001 case used a simulated rejecting provider, not the real MetaMask button.

The tab was closed and every process I started was stopped.

## MetaMask status: not verified

- **Why it could not run.** `window.ethereum` was `undefined` in the automation profile, so no MetaMask extension is installed. Installing one, importing lab keys and approving prompts needs a person, and should happen in a dedicated profile.
- **What is not claimed:** MetaMask prompts, `personal_sign` display, signing from a connected but non-active account, `accountsChanged` and `chainChanged` behavior, and the real 4001 path. Node and bridge results are not presented as MetaMask evidence.
- **What exists:** the exact procedure in [M3 handoff §8](../handoffs/M3_WEB3_INTEGRATION.md#8-manual-metamask-check-pending-needs-a-person), which runs the same harness with `window.ethereum`.
- **Open question for the manual run:** does MetaMask sign for a connected account that is not active? The harness asks for owner B's signature without switching. If MetaMask refuses, the documented fallback is switching accounts.

## Fixture versus production

| Aspect | Fixture (verified) | Production (M1 account) |
|---|---|---|
| ETH proposal lifecycle, gas quote, limits, deposit rules, receipt accounting | Verified in the Node e2e, the gate and Chrome | Not verified |
| ERC-20 transfer | Encoding reaches the account; the ETH-only probe refuses it (ESTIMATION `InvalidCall()`) | **Blocked on M1** |
| Operation that passes validation and fails in execution (T17, `status: 'failed'`) | Decoder exists but has not run; the fixture cannot produce this case, and it was not extended to | **Blocked on M1** |
| Thresholds other than 2-of-3, verification floor for larger M | Code supports 2 ≤ M ≤ N ≤ 10; the probe accepts only 2-of-3 | Not verified |
| Production `WalletFactory` and manifest | Product deploy still refuses without `WalletFactory` | Blocked on M1 |

## Remaining blockers and dependencies

**M1** must deliver `MultiSigAccount.sol` matching v1: constructor, `missingAccountFunds` payment and the ERC-20 path. M2 will then, all scoped and not started:
- add the eight-line `WalletFactory`;
- deploy in product mode and switch the gate to it;
- verify TKN transfer and a failed-execution case with receipt, nonce and gas accounting;
- recalibrate floors for M > 2;
- ask M1 to review the approval codec.

**M3 needs to:**
1. Run the §8 MetaMask procedure in a dedicated profile and report the results.
2. Acknowledge or object to the additive `quote` export.
3. Build connection, account and chain handling, gas display and editing, the state display and `EthersUtils.js` from the handoff.

**Observation, not changed.** `npm run chain` keeps Anvil's default CORS (`*`). While it runs, any web page in the browser can use the unlocked lab accounts; only lab ETH is at risk. Restricting it to `http://127.0.0.1:5173` should wait until MetaMask has been checked with that setting. Carried over:
- Alto `--no-safe-mode` is for trusted local use only.
- `getAccountsByOwner` can be spammed.
- Linux and WSL have not been run.
- Approvals do not expire, so discard them after an Anvil reset.

## M2 completion checklist

| Item | Status |
|---|---|
| Toolchain, DemoToken, factory base, deployment scripts, ABI export | Done (1.1) |
| EntryPoint v0.8 attestation, local Alto, health checks, reset procedure | Done (1.2) |
| UserOperation and SignatureUtils v1, proposal files, error mapping | Done (1.3) |
| Vite same-origin bundler proxy, CORS kept off | Done (1.3), verified in Chrome (1.4) |
| Gas estimate, limits, fees, estimated, maximum and actual cost, deposit rules | Done (1.4) |
| Browser execution of the modules through Vite | Done (1.4, bridge provider) |
| M3 integration handoff | Done (1.4) |
| Real MetaMask verification | **Pending, needs a person (§8)** |
| Production `WalletFactory`, product deployment, ERC-20 and failed-execution evidence | **Blocked on M1** |
| `quote` acknowledged in the shared interfaces | **Pending M1 and M3** |

## Revision

- **Verified implementation:** `b08cb0e`. Clean clone from GitHub, `npm ci --ignore-scripts` with SSH disabled (458 packages), `npm run check` exit 0, tree clean.
  - The gate covers: formatting, compilation of 51 files, ABI and surface checks, 7 Forge tests, 6 JS tests, the Vite build, the Phase 0 spike and the gas-extended module e2e.
  - `npm audit --omit=dev`: 0 vulnerabilities.
- **This report** is committed on top of `b08cb0e`.
- **Commits in this phase:**
  - `6683de3` quote and e2e gas checks
  - `42a6f47` browser harness
  - `746326e` M3 handoff
  - `b08cb0e` deployment notes
- **Remote:** pushed to `origin/feature/blockchain-integration`. Not merged into `main`.

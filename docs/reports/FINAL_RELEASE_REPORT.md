# Final release report

## Final validation with real MetaMask

Verdict: **PASS.** All 15 requested MetaMask scenarios passed with the real MetaMask 13.61.1 extension. Each one has screenshots, transaction and UserOperation hashes, and on-chain assertions. The suite runs on every pull request and push to main. Validation used only disposable Anvil accounts on chain 31337.

### How MetaMask was driven

`e2e/metamask.spec.mjs` loads the official MetaMask 13.61.1 release. The SHA-256 is `8ca334c5d086f2b269c7f7f820b90ce631282d1074780127b0a06c673f3b3d1c`, matching the digest on its GitHub release. It runs in two fresh Chromium profiles and onboards them through MetaMask's own UI on every CI run. Owner A imports Anvil's public mnemonic and owner B the BIP-39 `abandon … about` test vector. The browsers resolve only loopback addresses. Every confirmation is clicked in MetaMask's own confirmation page, after the test checks the network, origin and destination. The app sees only MetaMask's provider. The injected EIP-1193 bridge belongs to the separate `test:e2e` suite, which is labelled as such everywhere.

Synpress was considered. Its MetaMask automation is tied to an older, pinned MetaMask release and its own prebuilt wallet cache. The project instead uses a small Playwright driver, `e2e/metamask.mjs`, pinned to the current release. MetaMask's LavaMoat sandbox blocks script evaluation in extension pages, so the driver reads accessibility snapshots and uses role locators.

### Scenario results

| # | Scenario | Result | Evidence (docs/evidence/metamask-e2e) |
|---|---|---|---|
| 1 | Connection, network and account switching | Pass | `01`: the app adds Anvil 31337 first, then connects two accounts. Switching to Account 2 updates the app, and switching back to the non-owner hides the wallet. Owner B declines the network, sees the wrong-network banner (`05a`) and recovers with **Switch to 31337**. |
| 2 | Wallet creation via factory | Pass | A rejected deployment leaves no wallet (`02`). A confirmed one (`03`) creates the 2-of-3 wallet `0xCafa…052c` in tx `0x2649a8bd…5ec9d`. Owners and threshold are read on-chain. |
| 3 | ETH funding and balance sync | Pass | Three MetaMask transactions fund 0.05 ETH, 10 TKN and a 0.02 ETH gas deposit. The balances are asserted on-chain and in the UI (`04`). |
| 4 | Proposal creation | Pass | Alto quote, edited call gas limit, frozen proposal. The exported JSON carries the edited limit. |
| 5 | Owner A approval | Pass | The first `personal_sign` is rejected (`05`, *Rejected by user*). The second is approved in MetaMask (`06`). |
| 6 | Owner B approval, separate profile | Pass | Owner B imports the file in its own browser profile and signs in its own MetaMask. |
| 7 | Threshold enforcement | Pass | Submit is disabled at 0/2 and 1/2. The same owner cannot approve twice. It is enabled only at 2/2. |
| 8 | UserOperation via bundler | Pass | ETH UserOp `0xa7147028…44bbe7`, bundled by Alto in tx `0xa8e2e198…c1454a`. |
| 9 | On-chain execution, recipient balance | Pass | The recipient gained exactly 0.01 ETH and the wallet lost exactly 0.01 ETH. The EntryPoint deposit dropped by exactly `actualGasCost`, 199618982792653 wei for 172451 gas. |
| 10 | ERC-20 flow | Pass | With roles reversed, B proposes and A submits. TKN UserOp `0xbdb7a584…e4cb8`, nonce 1, tx `0x36e2057d…22341b`, 178230 gas (`08`). |
| 11 | Gas estimation and fee display | Pass | The raw estimate and recommended minimums are recorded in `evidence.json`. The UI shows the maximum cost against the deposit and the actual charge on the receipt (`07`). |
| 12 | History and receipts | Pass | Activity lists *UserOp succeeded (nonce 0)* and the transfer events, with transaction hashes. |
| 13 | Oracle | Pass | The UI showed *≈ $100.00 · Simulated ETH/USD* for 0.05 ETH in the MetaMask profile. The stale-round path runs in the injected suite and in Forge. |
| 14 | IPFS retrieval and CID verification | Pass | Owner A archived the TKN receipt and owner B retrieved CID `bafkreicdfnf3…37c5q`. The browser recomputed the CID before showing the record (`09`). |
| 15 | Rejections, insufficient approvals, recovery | Pass | Rejected transaction, rejected signature, 1/2 approvals and the wrong-network recovery. Owner A also sees *Proposal no longer current* once B executes the proposal it had signed. |

The hashes refer to the disposable chain of that run, so they are not stable across runs. Codex's earlier, interrupted run with MetaMask produced the same two UserOperation results on its own chain, and its screenshots are kept in `docs/evidence/metamask-codex`.

### Bugs found with the real extension and fixed

| Bug | Cause | Fix |
|---|---|---|
| Wallet creation failed with *could not coalesce error* | The app connected before Anvil existed in MetaMask, then added it. MetaMask 13 grants signing only on networks known at connection, so it answered 4100 to every request. | **Connect MetaMask** selects or adds Anvil before `eth_requestAccounts`. **Switch to 31337** asks for the connection again when it had to add the network. Error 4100 now explains how to reconnect. |
| An executed proposal still looked open to the other owner | The proposal panel validated only on import | The panel re-checks the open proposal whenever the wallet observer refreshes. A proposal whose nonce was consumed is cleared with an explanation. |
| Importing right after execution reported a stale proposal | MetaMask's cached block data lags a few seconds behind Anvil | A proposal ahead of the provider's nonce reports `NONCE_AHEAD` and advises importing again shortly |
| Words such as "deposit" and "units" broke mid-word | `word-break: break-all` on value text | `overflow-wrap: anywhere` |

### Continuous integration

| Workflow | Jobs |
|---|---|
| `check.yml` | `npm run check -- --ipfs`: lint, format, ABI drift, 83 Forge and 6 JS tests, build, compatibility spike, protocol E2E and Kubo. A second job runs the injected browser suite on the real stack. |
| `metamask.yml` | The real MetaMask suite in fresh disposable profiles. Screenshots are always uploaded, and the Playwright report and trace on failure. |

Both workflows run on pull requests and on pushes to main. No test is skipped or retried. Waits are bound to UI or chain conditions rather than fixed sleeps.

### Live demo sequence (about five minutes)

Run `npm run demo:start`, then `npm run demo:prepare`. The [README](../../README.md#hands-on-demo-with-two-metamask-owners) describes the windows and accounts.

1. **Owner A window → Wallets.** Show the 2-of-3 wallet, its owners and threshold, and that the creator has no spending authority.
2. **Balances.** Show 1 ETH, 100 TKN, the 0.1 ETH gas deposit and the USD estimate from the oracle.
3. **Proposals.** Show the frozen 0.1 ETH proposal, with its quote, limits and maximum charge. Click **Sign Approval (personal_sign)**, then point out that **Submit (1/2)** stays disabled. Export the JSON.
4. **Owner B window.** Import the file, review it, sign, then **Submit UserOperation (2/2)**. Show the receipt with the actual gas charged.
5. **Owner A window.** Show the *Proposal no longer current* banner, then **Activity**, which lists the events. Archive the receipt to IPFS and retrieve it by CID in owner B.
6. Optionally reject a MetaMask prompt to show that nothing reaches the chain.

### Limitations

- The chain, bundler and IPFS node are local. Kubo runs offline. The oracle on Anvil is a simulated feed, and the Sepolia Chainlink read is a separate read-only simulation.
- The MetaMask suite runs one release, 13.61.1. Other MetaMask versions may change the confirmation screens the driver reads.
- No manual human pass is claimed here. The persistent demo is prepared for one.

## Oracle and IPFS release

The optional-criteria release extends the verified baseline at `7e1aba5`. The [grading matrix](../REQUIREMENTS.md) now records all nine mandatory and all nine listed optional criteria. The original course rubric still caps each category and leaves scoring to the professor.

| Check | Observed result |
|---|---|
| Full release gate | `npm run check -- --ipfs` passed using Node 22.14.0, npm 10.9.2, Foundry 1.7.1, Alto 0.0.21 and Kubo 0.43.1. It passed **83 Forge tests**, **6 JavaScript tests**, ABI and format checks, Vite build, the compatibility spike, and the two-owner ETH and TKN flow. The two added Solidity tests cover fresh, stale, invalid and unavailable oracle rounds. |
| Live Chainlink | At Sepolia block `12376992`, the Solidity reader returned `152592736619` at 8 decimals from the published ETH/USD proxy `0x694AA1769357215DE4FAC081bf1f309aDC325306`. The feed update was `1797777084` (20 December 2026 14:31:24 UTC). The script ran as a read-only Forge simulation. [Chainlink feed documentation](https://docs.chain.link/data-feeds/api-reference#aggregatorv3interface) |
| Kubo storage | The test pinned and retrieved the real mined TKN receipt from bundle `0x87742160367597f9f1c090b53d58452b20f5a9b2fef3014ecd86283e6eb4e35c`. Its CID was `bafkreihsskqro3iwlxc44t5nvr7e5krkd7ge232fckh7nnicoa5f4iyniu`. Independent byte verification passed and a changed byte was rejected. The node used a disposable repository. |
| Storage boundary | The route refused cross-origin writes, requests with additional fields, and hashes without a matching mined event. Retrieval returned a controlled unavailable response after the daemon stopped. The route derives archived fields from Anvil and never forwards browser request bodies to Kubo. |
| Compiled browser | Chrome showed the simulated $100.00 estimate for 0.05 ETH and $20.00 for a 0.01 ETH transfer. After expiring the mock round, the UI showed the stale status and ETH funding still mined. Two browser contexts used Alto for ETH and TKN, including an independently verified failure receipt, and passed the 390 px check. |
| Browser IPFS | Chrome archived the TKN operation and independently retrieved it in another browser context with verified CID `bafkreihyleso5ykzuhzoa5ky4wjrzlqyb7zzrmf4jicyseo2csl2cadvim`. Both browser contexts used disposable Anvil accounts. |
| Runtime dependencies | `npm audit --omit=dev` reported zero advisories at verification time. |

The browser demo uses a **simulated $2,000/ETH price** on Anvil chain 31337. The Sepolia result above is separate evidence of live feed interoperability. Prices are indicative, and the wallet never relies on the reader for authorization or execution. Kubo ran in offline mode. The reported CIDs identify the test records, whose availability depends on the test repositories. Public peer replication was outside this demo.

The [README](../../README.md#usd-estimates-and-ipfs-receipts) has setup and use instructions. [Deployment notes](../DEPLOYMENT.md#oracle-verification) include the live read-only check.

## Original wallet release

Verified on 20 December 2026 using only Anvil accounts, assets and chain 31337. The project includes MultiSigAccount, WalletFactory and DemoToken, the reference ERC-4337 v0.8.0 EntryPoint, Alto 0.0.21, and the React wallet. The browser uses the same proposal and approval modules as the automated end-to-end command.

## Integration and source review

GitHub showed five original branches and one pull request, [#1 for the multisig core](https://github.com/NuMaCheamaTudor/BlockChain/pull/1), already merged into main at `d09a7af`. The blockchain and frontend branches were merged at `23347e8` and `61bda61`. The bootstrap branch is already in their common history. Human contributor commits remain in the release ancestry.

The original rubric and Topic 12 description were read from the course archive. Laboratory 10 informed the static analysis and property checks. The [requirements matrix](../REQUIREMENTS.md) traces all nine mandatory rubric items and seven selected optional items. The standalone PROJECT_SPEC_MULTISIG_WALLET.md was referenced in earlier materials but was unavailable during integration. The repository's frozen v1 [interfaces](../INTERFACES.md), architecture and handoffs supplied the team baseline.

## Verification

| Check | Recorded result |
|---|---|
| `npm run check` with Node 22.14.0 and npm 10.9.2 | Passed format, contract compilation, ABI comparison, 81 Forge tests, six JavaScript tests, Vite build, the compatibility spike and the production Alto E2E |
| Production two-owner E2E | Created and discovered a 2-of-3 account, funded ETH and TKN, rejected insufficient and duplicate approvals and an altered proposal, and delivered 0.01 ETH and 1 TKN through Alto |
| Gas and nonce | Quoted with Alto, increased a limit before signing, refused a low limit and insufficient reserve, checked receipt charges against the deposit and effective fee, and rejected stale proposals after execution |
| Compiled React UI in Chrome | Wallet creation and discovery, funding all three balances, an injected user rejection, rejection of an oversized file, JSON download/import across two owner contexts, both transfers, and receipt display |
| Browser failure and observer | A test-only balance change after Alto queued a bundle caused inner execution to fail. The outer receipt succeeded, the nonce advanced, EntryPoint charged gas, and React displayed TransferFailed. An independent ETH deposit updated the open balance screen, and activity showed the mined operations. |
| Responsive browser navigation | Owner switching and all four mobile sections passed at 390 px without horizontal page overflow |
| `npm audit --omit=dev` | Zero runtime dependency advisories reported at verification time |
| MetaMask | At that release, only the EIP-1193 bridge to unlocked Anvil accounts had been run. Real MetaMask signing is now covered in [Final validation with real MetaMask](#final-validation-with-real-metamask). |

### Sample browser receipts

Wallet `0x8dAF17A20c9DBA35f005b6324F493785D239719d`. All three outer receipts have status 1. Hashes refer to the disposable browser demo chain.

| Operation | Nonce | Inner result | Gas used | Charge (wei) | Outer transaction |
|---|---:|---|---:|---:|---|
| 0.01 ETH | 0 | Success | 172451 | 172662142968615 | `0x3d1f914eb7cb60f1b2324eeb0435280a4283f5bbc87c3fe32c6fbf35bec2abf3` |
| 1 TKN | 1 | Success | 178230 | 215573097683190 | `0x9573c70529a146eb371b5fb8c5fbe8ff8c04636894294fd30339cd8191afe9d6` |
| 0.01 ETH, injected failure | 2 | TransferFailed | 156140 | 221155210640180 | `0x37b8c3a129a47231da8e247e93979a9c40a0161e2251d091b09a4290d5c002d8` |

### Laboratory 10 analysis

Slither 0.11.6 with solc 0.8.28 analyzed the application contracts. Running the WalletFactory and DemoToken targets separately avoided duplicate Foundry AST input. DemoToken had no findings. The account and factory target had seven findings. The two high-impact ETH-send findings correspond to prefund addressed only to the immutable EntryPoint and ETH transfers that require a validated account operation. The medium-impact unused return concerns the optional diagnostic argument of OpenZeppelin's recovery API, whose status and recovered address are both checked. The remaining findings concern emitting the success event after the checked external calls and the use of low-level calls. The Forge suite exercises EntryPoint-only access, valid and invalid approvals, failure handling and callbacks. The final candidate also makes the zero starting address in the sorted owner check explicit.

These checks cover the trusted local deployment. The course's illustrative vulnerable examples, formal proofs and public-mempool conformance are outside the evidence reported here.

## Reproduce

Run `npm ci --ignore-scripts` and `npm run check` from a clean checkout. For the browser, follow the [README demo](../../README.md#demonstrate-two-independent-approvals) and [deployment instructions](../DEPLOYMENT.md). Use separate test wallet profiles or switch the connected Anvil owner before importing the first owner's JSON.

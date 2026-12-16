# M2 · Phase 1.2 report: EntryPoint and bundler integration

**16 December 2026 · branch feature/blockchain-integration · verdict: CONDITIONAL PASS**

The local ERC-4337 path works end to end through the real bundler. The pieces are Anvil, the pinned EntryPoint v0.8.0 (its runtime is now attested), the deployed factory, and Alto 0.0.21 started and stopped by `npm run bundler`. The path covers fee quote, estimate, two owner approvals, `eth_sendUserOperation`, the receipt, and the on-chain effects. The wallet used is the **Phase 0 fixture account**, a 2-of-3, ETH-only probe created by the fixture factory. M1 has still not pushed `MultiSigAccount.sol`, so there is no production factory, product manifest or production integration. None is claimed.

## Preparation and M1 status

- **Remote.** After `git fetch --prune` on 16 December 2026, the remote has only `main` and `phase-0/bootstrap` (both at `9bd8773`) plus this branch. M1 has no branch and no account contract. Section 2 of the brief therefore falls back to the fixture. No production `WalletFactory.sol` was written. Fixture artifacts stay out of product paths: the fixture manifest is under the ignored `.work/fixture/`, and product mode still refuses to deploy.
- **Phase 1.1.** All seven Forge tests, the surface checks, the deployment pipeline and the Phase 0 spike still pass. The spike still produces the frozen proposal vector.
- **University materials.** `PROJECT_SPEC_MULTISIG_WALLET.md`, `CERINTE_PROIECTE.pdf` and `Exemple_Proiecte.pdf` are still not in the repository or on this machine. As in Phase 1.1, this report follows the Phase 0 requirements audit in [REQUIREMENTS.md](../REQUIREMENTS.md) and the frozen [interfaces](../INTERFACES.md). It does not reinterpret the original sources.

## Versions actually used

|Component|Version and identity|
|---|---|
|EntryPoint|`@account-abstraction/contracts` 0.8.0, published `EntryPoint.json` creation code. Placed by CREATE2 via `0x4e59…956C` with the v0.8.0 salt at `0x4337084D9E255Ff0702461CF8895CE9E3b5Ff108`. Runtime is 21,738 bytes. Domain is ERC4337 / 1 / 31337 / same address.|
|Bundler|`@pimlico/alto` 0.0.21 CLI. Uses its own PimlicoSimulations and EntryPointSimulations08 helpers. Configured with exactly one EntryPoint.|
|Chain and tools|Anvil, Forge and Cast 1.7.1 (`4072e48705`), chain 31337, Prague. Solc 0.8.28.|
|Runtime|Node 22.14.0, npm 10.9.2, ethers 6.17.0. No dependency was added or changed in this phase.|

## Implemented

|Item|Where|Behavior|
|---|---|---|
|EntryPoint runtime attestation|`attestEntryPoint` in [local.mjs](../../scripts/local.mjs)|Live code must have the artifact's length and equal `deployedBytecode` byte for byte, except where the artifact is zero-filled. In the observed deployment, 14 such regions differ, all constructor-set immutables: the SenderCreator address (equal to `CREATE(EntryPoint, nonce 1)`), `"ERC4337"` / `"1"`, the cached `this`, the domain separator, the name and version hashes, and chain ID 0x7a69. The EIP-712 domain must also match. Used by `deploy`, `bundler` and `e2e`. Together with the CREATE2 address, which commits to the init-code hash, this checks both the deployment and the runtime.|
|Shared Alto startup|`startAlto` and `assertBundler` in local.mjs|One code path for the spike, the long-running bundler and the check. It deploys the two helpers, funds a new random executor with 10 ETH, binds Alto to 127.0.0.1, and passes the executor key only through the child's environment. It then checks `GET /health` = 200, `eth_chainId` = 0x7a69 and `eth_supportedEntryPoints` = [v0.8.0].|
|Long-running bundler|[bundler.mjs](../../scripts/bundler.mjs) · `npm run bundler`|Requires a reachable loopback chain 31337 with an attested EntryPoint and a free port 4337. It prints a ready line, forwards Alto logs with the executor key redacted, exits non-zero if Alto dies, and stops Alto on Ctrl-C.|
|Minimal end-to-end proof|[e2e.mjs](../../scripts/e2e.mjs) · `npm run e2e -- --fixture` and `--fresh`|Runs against the running stack, or against a disposable chain and bundler on free ports for `npm run check`. Factory wallet → ETH funding → AA21 without deposit → deposit → estimate with dummy `0xff` approvals → v1 rule max(⌈125 % × estimate⌉, floor) → `getUserOpHash` → two `personal_sign` approvals in ascending order → AA24 with one approval → success with two → receipt and effects → AA25 on a funded replay. It is not the Phase 1.3 `UserOperation.js` / `SignatureUtils.js`.|
|Refactor|[deploy.mjs](../../scripts/deploy.mjs)|Exports `deployStack` and `freshChain` for reuse. CLI behavior is unchanged.|
|Errors|all three scripts|Each infrastructure gap gets a specific message naming the command that fixes it: no chain, non-loopback URL, wrong chain, no EntryPoint, tampered runtime, missing or stale manifest, no bundler, unhealthy bundler, or occupied port.|
|Docs|[DEPLOYMENT.md](../DEPLOYMENT.md), README|Covers startup and stop order, health probes, the trust boundary of `--no-safe-mode`, the e2e flow and the reset procedure, which now includes restarting the bundler.|

No new Forge tests were added. The new boundaries are the EntryPoint runtime, bundler connectivity and the bundled execution path, and they are verified on a real Anvil chain and a real Alto. The gate now runs `e2e.mjs --fresh --fixture` in place of the bare fixture deployment, which it includes.

## Reproducible commands

```sh
npm ci --ignore-scripts
npm run chain                 # terminal 1, Ctrl-C stops
npm run deploy -- --fixture   # fixture until M1 merges; product: npm run deploy
npm run bundler               # terminal 2, Ctrl-C stops
npm run e2e -- --fixture      # one bundled 2-of-3 transfer with rejection paths
npm run check                 # whole gate on disposable chains and bundlers
```

## Real UserOperation evidence on the long-running stack

These results are from the **fixture account**. I ran `npm run chain`, then `npm run deploy -- --fixture` (the factory landed at `0xe7f1725E…0512`), then `npm run bundler` (ready at 127.0.0.1:4337, executor `0x7737fD4D7050F1E98e20D6b3F7F8DE397FbD83bb`), then `npm run e2e -- --fixture`.

**Bundler probes.**
- `/health` returned HTTP 200.
- `eth_chainId` returned 0x7a69.
- `eth_supportedEntryPoints` returned [0x4337084D9E255Ff0702461CF8895CE9E3b5Ff108].
- `lsof` showed Alto listening on 127.0.0.1:4337 only.
- A second `npm run bundler` was refused with "Port 4337 on 127.0.0.1 is in use".

**Wallet.** `0xCafac3dD18aC6c6e92c921884f9E4176737C052c`, owned by Anvil accounts 1–3 with threshold 2. Account 4 created it in transaction `0x48a19cf980d50cdb0eb337b1bd28656f215555e969c390aa682efb2190e0b9b2`, and it was funded with 0.03 ETH.

**Estimate and signed operation.**

|Field|Alto estimate|Signed value (v1 rule)|
|---|---|---|
|callGasLimit|16,323|100,000 (floor)|
|verificationGasLimit|49,783|200,000 (floor)|
|preVerificationGas|49,104|100,000 (floor)|
|maxFeePerGas / maxPriorityFeePerGas|`pimlico_getUserOperationGasPrice` standard|1,365,361,888 / 1,000,000,000 wei|

The maximum cost is 546,144,755,200,000 wei, and exactly that amount was deposited with `depositTo`. The userOpHash, taken from `EntryPoint.getUserOpHash`, is `0xaaa72475174e0899c2c92ee5cc502c2093c57a3d93f905fd9550c5829ab5ed06`. Owners 1 and 2 signed it.

**Rejections.**

|Case|Result at the bundler|State afterwards|
|---|---|---|
|Estimate with zero deposit|`AA21 didn't pay prefund`|—|
|One approval|AA24|Nonce and recipient unchanged|
|Funded replay of the executed operation|AA25|Nonce still 1|

For the replay, the deposit was first topped back up to the maximum cost. Otherwise EntryPoint's earlier prefund check would report AA21 and mask the nonce.

**Successful execution.** `eth_sendUserOperation` returned the same hash. `eth_getUserOperationReceipt` reported success, the sender, nonce 0x0, actualGasCost 210,935,523,958,434 wei and actualGasUsed 171,039. It pointed to bundle transaction `0x19a300b14415dbf889da1bc02a659b696bd84e445b6dc6e15eb758abfe5f1997`.

**Independent Cast check of that transaction.**
- Status 1, block 13. Sent from the Alto executor to the EntryPoint, so it was submitted by the bundler, not by a direct `handleOps` from the test. The outer transaction used 106,315 gas. The larger actualGasUsed includes the signed preVerificationGas charge.
- Logs, in order: BeforeExecution, then the wallet's `Executed(recipient = account 5, 0.01 ETH)`, then `UserOperationEvent(hash, wallet, paymaster 0)`. Decoded data: nonce 0, success true, 210,935,523,958,434, 171,039.
- Afterwards: `getNonce(wallet, 0)` = 1, wallet balance 0.02 ETH, and account 5 gained exactly 0.01 ETH. The deposit equalled the earlier deposit minus actualGasCost before the replay top-up. That relationship is asserted in the script.

**Restart.** After Ctrl-C, Alto was gone and port 4337 was free while Anvil kept running. A new `npm run bundler` on the same chain started with fresh helpers and a new executor. A second wallet, `0x9f1ac54BEF0DD2f6f3462EA0fa94fC62300d3a8e`, then executed UserOperation `0x32e84bf9d5b8e3cef022c684f99b041c7ca8a8724d69624cde4b50b6c6575429` in transaction `0x8c557c370e122c57c51b8edd0d3bd0bec164ed5e98add88d9a058b7abc9ae18b` (block 21), with the same three rejections. Afterwards both processes were stopped and no Alto or Anvil processes remained.

**Infrastructure errors**, each observed:
- no chain: "No local chain at http://127.0.0.1:8545. Start one with npm run chain."
- no EntryPoint: "No EntryPoint at 0x4337… Deploy first with npm run deploy…"
- no manifest: "No manifest at .work/fixture/addresses.json…"
- no bundler: "No bundler at http://127.0.0.1:4337. Start one with npm run bundler."
- non-loopback RPC URL: assertion failure.

**Runtime attestation negative check.** On a disposable chain the genuine runtime passed. After `anvil_setCode` changed one opcode byte, the check failed with "EntryPoint runtime differs from the pinned v0.8.0 artifact". This was a throwaway script and was not committed.

## Test results

- **Forge.** `npm run test:contracts` passed 7 of 7. Fresh compilation in the clean clone covered 51 files with solc 0.8.28.
- **Clean-checkout gate.** I cloned the branch at `b60f8c6` from GitHub and ran `npm ci --ignore-scripts` with SSH disabled; 458 packages installed. `npm run check` exited 0 and `git status` stayed clean. The gate ran:
  - format check
  - build
  - ABI and surface checks (DemoToken and WalletFactoryBase match, while WalletFactory and MultiSigAccount report "not built yet")
  - 7 of 7 Forge tests
  - the Vite build
  - the Phase 0 spike (six AA24 cases, a 2-of-3 bundle using 171,025 gas, and AA25)
  - the disposable end-to-end run, which reproduced the same userOpHash `0xaaa72475…ed06`, AA21, AA24, success with actualGasUsed 171,039, and AA25

## Fixture versus production status

|Aspect|Fixture (Phase 0 probe through Phase0WalletFactory)|Production (M1 MultiSigAccount through WalletFactory)|
|---|---|---|
|EntryPoint v0.8.0 deployment and runtime attestation|Verified|Same EntryPoint, verified independently of the account|
|Alto startup, health, discovery, shutdown, restart|Verified|Independent of the account|
|Wallet creation and initialization through the factory|Verified (2-of-3 only)|**Not verified.** No M1 contract exists.|
|Bundled ETH transfer, AA21 / AA24 / AA25|Verified|**Not verified**|
|Prefund via `missingAccountFunds`|The probe ignores it, so predeposit is mandatory. This was demonstrated.|M1 must implement the reference prefund pattern. Not verified.|
|ERC-20 transfer through the wallet|Not possible: the probe is ETH-only|**Not verified**|
|Product manifest `src/contracts/addresses.json`|Never written for the fixture|Not produced|

**Interface compatibility.** IMultiSigAccount extends the pinned `IAccount`, so `validateUserOp` keeps the selector EntryPoint calls. The fixture implements IMultiSigAccount and is driven successfully by the real EntryPoint. Once M1's account is built, `export.mjs --check` will compare its surface with IMultiSigAccount.

## University requirements touched

The professor awards points. The table lists evidence only, and every row involving the wallet used the fixture.

|ID / T|Evidence this phase|Remaining|
|---|---|---|
|SCO-04 ERC standards (ERC-4337)|Real EntryPoint v0.8.0, real Alto, `eth_sendUserOperation`, receipt and event|Repeat with M1's account and TKN|
|SC-05 ETH transfer, SC-06 inter-contract|Bundler → EntryPoint → wallet → recipient, with exact balance deltas|M1's account|
|SC-07 local deployment|Chain, contracts and bundler are reproducible, and all three were restarted|Product factory|
|SCO-02 tests|Real Anvil plus Alto integration in the gate. Forge suite preserved.|M1 suite; Phase 1.3 module tests|
|WEBO-02 gas estimates and limit control (M2 share)|Bundler estimate, 125 % / floor rule, maximum cost and deposit checked against the actual charge|M3 display and editing, Phase 1.3 module|
|T03 funding, T05 (ETH), T09 replay, T14 prefund and estimation|Demonstrated at the bundler on the fixture|T05 for ERC-20, T15 import tampering (Phase 1.3), production account|

## Remaining blockers and dependencies

1. **M1 (blocking production).** M1 must deliver `contracts/src/MultiSigAccount.sol` with `constructor(address[] memory, uint256, address)`, `missingAccountFunds` handling and the ERC-20 execute path. M2 will then:
   - add the eight-line `WalletFactory` binding from the Phase 1.1 report;
   - run the surface check;
   - rerun the factory tests;
   - run `npm run deploy` for the product manifest;
   - switch `npm run check` and `e2e` from `--fixture` to product;
   - add the TKN transfer to the end-to-end proof.

   The rest of the pipeline already handles both modes.
2. **M3.** M3 can now develop against `npm run chain`, `deploy` and `bundler` on 127.0.0.1:8545 and 4337. Fixture addresses are for M2 verification only.

   Browser access to Alto from the Vite origin has not been exercised. The architecture calls for a same-origin dev proxy or a restricted local origin, and that remains to be set up with M3.
3. **Phase 1.3 (M2).** The reusable `UserOperation.js` and `SignatureUtils.js` per v1, file import validation (T15), structured error codes, and dynamic recalibration for larger thresholds.
4. **Carried limitations.** Alto `--no-safe-mode` is acceptable only for trusted local use. Linux/WSL and real MetaMask prompts have not been exercised.

## Revision

- **Verified implementation:** `b60f8c6` (clean-checkout gate above). This report is committed on top of it.
- **Commits in this phase:** `517cf85` (bundler and e2e) and `b60f8c6` (documentation), on top of Phase 1.1's `a2d2b8f`.
- **Remote:** `origin/feature/blockchain-integration` is pushed and up to date. It has not been merged into `main`.

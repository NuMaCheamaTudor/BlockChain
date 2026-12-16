# M2 · Phase 1.1 report: blockchain foundation, ERC-20 and wallet factory

**16 December 2026 · branch feature/blockchain-integration · verdict: CONDITIONAL PASS**

DemoToken, the factory logic, the deployment pipeline and the local chain are implemented, tested and deployed on Anvil. The *product* `WalletFactory` and the product address manifest depend on M1's `MultiSigAccount`, which is not on the remote yet. Until it is, the factory is exercised only with the Phase 0 probe account, a disposable 2-of-3, ETH-only account. No integration with M1's account is claimed.

## Preparation

- **Phase 0 gate.** The gate passed at `9bd8773`: PHASE_0_REPORT.md records PASS. I re-ran `npm ci --ignore-scripts && npm run check` on macOS arm64 with the pinned Node 22.14.0 and npm 10.9.2, and it exited 0. This is the first macOS run; Phase 0 ran only on Windows. The frozen proposal vector matched.
- **Toolchain.** This machine has Node 26.12.1. I downloaded the official 22.14.0 tarball outside the repository and checked it against the nodejs.org SHA256SUMS.
- **Remote.** Only `main` and `phase-0/bootstrap` exist. M1 (`feature/multisig-core`) and M3 have not pushed anything.
- **Sources.** `PROJECT_SPEC_MULTISIG_WALLET.md`, `CERINTE_PROIECTE.pdf` and `Exemple_Proiecte.pdf` are not in the repository or on this machine. I used REQUIREMENTS.md, which records the Phase 0 audit of those sources with their archive hash. On this machine I found only Laborator_1.md, the Foundry/Anvil lab, and unrelated cryptography course material. Lab 1 is consistent with what this phase uses: Anvil on chain 31337 at 127.0.0.1:8545, Cast, and Anvil accounts used only for local test funds.

## Implemented

|Area|Files|What it does|
|---|---|---|
|ERC-20|[DemoToken.sol](../../contracts/src/DemoToken.sol)|OpenZeppelin 5.4.0 `ERC20` with name Demo Token, symbol TKN and 18 decimals. `constructor(address recipient)` mints 1,000,000 × 10^18 once. No mint, owner, fee or pause. The ABI is exactly IDemoToken.|
|Factory logic|[WalletFactoryBase.sol](../../contracts/src/WalletFactoryBase.sol)|Implements IWalletFactory. The constructor accepts only the canonical EntryPoint v0.8.0, and it must have code; otherwise it reverts `InvalidEntryPoint()`. `createAccount` deploys a new account per call and bubbles the account's constructor errors. It then checks that `account.entryPoint()` equals its own, indexes every owner in creation order, and emits `AccountCreated(account, msg.sender, threshold)`. `getAccountsByOwner` provides discovery. The creator gets no privilege. The only deferred piece is one internal hook, `_deployAccount`.|
|EntryPoint placement|[LocalEntryPoint.sol](../../contracts/script/LocalEntryPoint.sol)|Reads the pinned creation bytecode. It checks that CREATE2 with the deterministic deployer and the v0.8.0 salt gives the canonical address, deploys only if that address has no code, and verifies the EIP-712 domain (ERC4337, version 1, chain, address). The deployment script and the tests both use it.|
|Deployment|[Deploy.s.sol](../../contracts/script/Deploy.s.sol), [deploy.mjs](../../scripts/deploy.mjs)|Deploys in dependency order: EntryPoint, then factory, then DemoToken, then seeds accounts 1–3 with 10,000 TKN each. It then re-reads mined receipts and live state and atomically writes `{chainId, entryPoint, factory, demoToken, fromBlock}`. It refuses non-loopback RPC URLs, chain IDs other than 31337, and product mode while M1's account is missing. It uses `--unlocked` Anvil accounts, so no private key exists anywhere.|
|Environment|[package.json](../../package.json), [foundry.mjs](../../scripts/foundry.mjs), [foundry.toml](../../contracts/foundry.toml)|`npm run chain` starts Anvil 1.7.1 on 127.0.0.1:8545 with chain 31337 and Prague rules. `npm run deploy` and `npm run test:contracts` are new. forge-std v1.9.7 is pinned at commit 77041d2c, with one `forge-std/` remapping and read-only access to the EntryPoint artifact and `out/`.|
|Export and gate|[export.mjs](../../scripts/export.mjs)|`npm run check` now also fails if a built product contract exposes anything beyond its frozen interface. It runs the Forge tests and a disposable fixture deployment.|
|Docs|[DEPLOYMENT.md](../DEPLOYMENT.md), README|Covers startup, deployment, Cast verification, development account roles and the reset procedure.|

Test-only: [Phase0WalletFactory](../../contracts/test/fixtures/Phase0WalletFactory.sol) binds `WalletFactoryBase` to the unmodified Phase 0 probe. Product code never imports it.

## University criteria touched

Points are awarded by the professor. The table shows evidence produced in this phase only.

|ID|Evidence here|Still needed|
|---|---|---|
|SC-02 events|`AccountCreated` is asserted in Forge, including emitter and indexed fields, and decoded from a real Anvil receipt. Standard `Transfer` is asserted for TKN.|M1's `Received` and `Executed`|
|SC-06 inter-contract|The factory deploys the account and calls its `entryPoint()` getter.|EntryPoint → account → token through M1's account|
|SC-07 local deployment|Real Anvil deployment, with receipts, code, getters and balances attested by script and by Cast|Product factory after M1|
|SCO-01 libraries|OpenZeppelin ERC20, IERC5267; forge-std|—|
|SCO-02 tests|7 Forge tests plus the fixture deployment, all in the gate|M1 account tests, M2 Alto integration (T03/T05/T09/T14)|
|SCO-03 patterns|Factory pattern, token inheritance (`ERC20, IDemoToken`), template-method hook|—|
|SCO-04 ERC standards|ERC-20; EntryPoint v0.8.0 deployed canonically|ERC-4337 flow with the product account|

## Actual results

**Compilation.** A clean build compiled 26 files with solc 0.8.28+commit.7893614a, Cancun target, optimizer 200. `forge fmt --check` passed.

**Forge tests.** 7 passed, 0 failed (`npm run test:contracts`).

|Test|Requirement|
|---|---|
|DemoToken · MintsFrozenSupplyOnceToRecipient|Metadata, 10^24 supply, `Transfer(0, recipient, supply)`|
|DemoToken · TransferMovesBalanceAndReturnsCanonicalTrue|Balances move and the return data is exactly `abi.encode(true)`, the shape M1's account requires|
|WalletFactory · BindsOnlyCanonicalEntryPoint|Rejects the zero address and a non-canonical contract|
|WalletFactory · CreatesAccountWithPolicyEntryPointAndEvent|Predicted address, event, input order, threshold, EntryPoint, creator not an owner and not indexed|
|WalletFactory · IndexesEveryOwnerInCreationOrder|Overlapping owners discover both accounts in order|
|WalletFactory · BubblesAccountPolicyErrors|`InvalidOwner(0)`, `InvalidOwner(dup)` and `InvalidPolicy(1,3)` surface unchanged and nothing is indexed|
|WalletFactory · RejectsAccountBoundToAnotherEntryPoint|Factory-side EntryPoint association check|

The tests run against the real pinned EntryPoint, placed by CREATE2; it is not mocked. I also mutation-checked them: dropping the post-deploy EntryPoint check, accepting any code-bearing EntryPoint, skipping an owner index and using `tx.origin` as creator each made exactly the intended test fail. Separately, adding a public `mint` to DemoToken made `export.mjs --check` fail. All of these mutations were reverted.

**Anvil deployment**, using `npm run chain`, then `npm run deploy -- --fixture`, then verification with the pinned Cast:

- `cast chain-id` returned 31337.
- Code sizes: EntryPoint 21,738 bytes, factory 4,403 bytes, token 1,764 bytes.
- The EntryPoint returned `eip712Domain` = (0x0f, "ERC4337", "1", 31337, 0x4337…F108).
- `factory.entryPoint()` returned 0x4337084D9E255Ff0702461CF8895CE9E3b5Ff108.
- The token returned "Demo Token" / "TKN" / 18 / 10^24. Account 0 holds 9.7 × 10^23 and accounts 1–3 hold 10^22 each.
- Broadcast order: CREATE2 EntryPoint in block 1, factory in block 2, token in block 3, seed transfers in blocks 4–6. All receipts had status 1. The manifest has `fromBlock` "1".
- Account 4, a non-owner, called `createAccount([acct1, acct2, acct3], 2)`:
  - Transaction `0x4b2ab72c2a13c550927b6a8e7387f6b1536f90332edc7ca0fbb8b81a15bb5eb0` succeeded in block 7 and used 818,106 gas with the probe account.
  - The log carried topic0 `0x33310a89…cfff` (= `AccountCreated(address,address,uint256)`), account `0xCafac3dD18aC6c6e92c921884f9E4176737C052c`, creator account 4, and threshold 2.
  - `getAccountsByOwner` returned that account for each owner and `[]` for the creator.
  - The account returned its owners in input order, threshold 2, the canonical EntryPoint, and `isOwner(creator)` = false.
- Invalid configurations, checked by `eth_call`, reverted with these errors:
  - duplicate owner: `0xb20f76e3…` = `InvalidOwner(acct1)`
  - threshold 1: `0xf432588f…` = `InvalidPolicy(1,3)`
  - zero owner: `InvalidOwner(0x0)`
- A redeploy on the same chain reused the EntryPoint (no CREATE2 transaction), created a new factory and token, and moved `fromBlock` to 8.
- Two fresh `--fresh --fixture` runs produced identical addresses: factory `0xe7f1725E…0512`, token `0x9fE46736…a6e0`.
- Product mode correctly stops with "WalletFactory is not built…". Its error messages for a missing chain and a non-loopback RPC URL are also correct.

**Clean-checkout gate.** I cloned `feature/blockchain-integration` at `9fa7801` from GitHub into an empty directory and ran `npm ci --ignore-scripts` with SSH disabled; it installed 458 packages. `npm run check` then exited 0 and `git status` stayed clean. The Phase 0 probe still shows AA24 for all six negative cases, a 2-of-3 bundle that used 171,025 gas, and AA25 on replay. `npm audit --omit=dev` reported 0 vulnerabilities.

## Technical decisions and deviations

1. **The concrete `WalletFactory.sol` is deferred.** A deployable factory must reference M1's `MultiSigAccount` with `new`, and that file does not exist. Writing a stand-in would mean implementing M1's contract, and importing the probe would put test code into product code. So all the logic sits in `WalletFactoryBase`, and the product factory will be only the binding below. The frozen `constructor(address entryPoint)` and ABI are unchanged.

   ```solidity
   contract WalletFactory is WalletFactoryBase {
       constructor(address entryPoint_) WalletFactoryBase(entryPoint_) {}
       function _deployAccount(address[] calldata owners, uint256 threshold) internal override returns (address) {
           return address(new MultiSigAccount(owners, threshold, entryPoint));
       }
   }
   ```
2. **The factory enforces the canonical EntryPoint address**, not merely an address with code. This is my reading of v1's "Use only EntryPoint 0.8.0 at 0x4337…" and "checks the same EntryPoint". The address is the same on all chains.
3. **The factory does not duplicate the owner and threshold policy.** v1 says to bubble the account's constructor errors, so M1's account remains the single source for 2 ≤ M ≤ N ≤ 10 and owner uniqueness. Configurability beyond 2-of-3 can only be shown once M1's account exists, because the probe rejects everything else.
4. **forge-std is an npm git dependency** pinned by commit over HTTPS. npm has no v1.9.7 release, and HTTPS avoids requiring SSH keys. This keeps the single `node_modules` library root and lockfile. M1 should reuse this remapping and not add a second one.
5. **The factory is deployed from its build artifact** (`vm.deployCode`), so `Deploy.s.sol` compiles before M1's account exists. `FACTORY_ARTIFACT` selects the fixture. The fixture's manifest goes only to the ignored `.work/fixture/` directory.
6. **Seeding.** Accounts 1–3, which are the fixture's owners, receive 10,000 TKN each so that any owner can fund a wallet. The amount is my choice; it is not frozen.
7. **Shared scripts.** `local.mjs` now also exports `port`, `start` and `stop`; its behavior is unchanged. `foundry.mjs` also runs `anvil` and `cast`. The gate gained about 3 s.

## Security and complexity review

- **No secrets.** Deployment uses unlocked loopback Anvil accounts. The Forge cache file "sensitive values" contains only the RPC URL and is ignored. No key, manifest or broadcast file is tracked.
- **Access control.** Anyone can create an account, and that is intended. The creator has no authority, which is tested. There is no owner or admin in the token or the factory, and no upgrade path.
- **External calls in `createAccount`.** The only external calls go to the account the factory just deployed. State is written after those calls, but the account's code is reviewed M1 code, not caller-controlled.
- **Known limitation: discovery spam.** Anyone can list any address as an owner, and the per-owner array is unbounded. On the trusted local chain this is a theoretical denial of service. Consumers must verify `getOwners()`, `threshold()` and `entryPoint()` before trusting a listed account, and can fall back to `AccountCreated` logs from `fromBlock`.
- **Size.** The changes are 17 files, +488 / −13 lines. There is no backend, database, extra test framework or token extension.

## Dependencies and blockers

**Blocker (M1).** `contracts/src/MultiSigAccount.sol` with `constructor(address[] memory, uint256, address)` is needed. M2 will then:

1. add the binding above;
2. let `export.mjs --check` compare both surfaces;
3. re-run the factory tests against the real account, including a non-2-of-3 policy and the N > 10 and M < 2 rejections;
4. run `npm run deploy` for the product manifest;
5. switch the gate from `--fixture` to the product deployment.

A TKN transfer executed *by the wallet* also waits for M1, because the probe supports ETH only.

**M3.** M3 can use:

- the frozen ABI arrays;
- the `AccountCreated` and `getAccountsByOwner` behavior shown above;
- the development account roles and reset steps in [DEPLOYMENT.md](../DEPLOYMENT.md).

`src/contracts/addresses.json` will exist only after the product deployment. The fixture manifest is for M2 verification only.

**Next M2 phase (1.2).** It covers `SignatureUtils.js`, `UserOperation.js`, a long-running Alto on 127.0.0.1:4337, and T03/T05/T09/T14/T15.

**Not exercised.** Linux/WSL, real MetaMask prompts, and gas with M1's account.

## Revision

- **Verified implementation:** commit `9fa7801`. The clean-checkout gate ran on it. This report is committed on top of it.
- **Remote branch:** `origin/feature/blockchain-integration` was pushed and is up to date. It is based on `origin/main` at `9bd8773` and has not been merged into `main`.

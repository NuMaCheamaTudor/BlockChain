# M1 Phase 1 report · MultiSigAccount core and security · 19 December 2026

**Status: account core complete on `feature/multisig-core`, ready for M2 to bind in the product `WalletFactory`.** The frozen v1 interface is unchanged. All results below were observed on this branch. Nothing here is a demo of the full product: the factory binding, Alto run on the product account and UI remain Phase 2.

## Phase 0 confirmation (before any implementation)

- **Interfaces agreed.** [INTERFACES.md](../INTERFACES.md) v1 is frozen on `main` at `9bd8773`, and the [Phase 0 report](../PHASE_0_REPORT.md) is accepted. M2 (`feature/blockchain-integration`) and M3 (`feature/web3-frontend`) both branch from `9bd8773`. This branch starts from the same commit.
- **Gate re-run on Linux.** The Phase 0 report listed Linux as never independently run. On WSL2 Linux x64 with Node 22.14.0 and npm 10.9.2, from a clean `main` with no local changes, `npm ci --ignore-scripts` followed by `npm run check` **exited 0**. The results were identical to Windows: same vector hash `0xb361…8f84` and digest `0x818d…561d`, same Alto estimates (pre-verification 49,090, verification 49,783, call 16,323), the same AA24 rejections, 2-of-3 executed with 171,025 gas, and replay AA25.

## Delivered

|File|Content|
|---|---|
|[contracts/src/MultiSigAccount.sol](../../contracts/src/MultiSigAccount.sol)|The account. `constructor(address[] owners, uint256 threshold, address entryPoint)`, in exactly the order M2 relies on.|
|[contracts/test/MultiSigAccount.t.sol](../../contracts/test/MultiSigAccount.t.sol)|38 unit tests|
|[contracts/test/MultiSigAccountEntryPoint.t.sol](../../contracts/test/MultiSigAccountEntryPoint.t.sol)|31 end-to-end tests through the real EntryPoint `handleOps`|
|[contracts/test/Security.t.sol](../../contracts/test/Security.t.sol)|5 adversarial and property tests|
|[contracts/test/utils/](../../contracts/test/utils/)|Shared fixture (real EntryPoint, test keys, operation building and signing, log decoding) and test-only mocks. None of these is deployable product code.|
|[docs/ACCOUNT_DESIGN.md](../ACCOUNT_DESIGN.md)|Technical decisions, rubric line mapping, rollback semantics, gas figures and limitations|

Shared infrastructure was adopted **byte-identical** from M2 so the merge stays conflict-free. It comprises forge-std v1.9.7 (`77041d2`) with the single `forge-std/` remapping and `LocalEntryPoint.sol` (from M2 `50d7682`), and the ABI surface guard in `export.mjs` (from M2 `ded2059`). This is the coordination DECISIONS.md asks for before adding test imports.

## Commands and results

All commands were run from the repository root with Node 22.14.0.

|Command|Result|
|---|---|
|`node scripts/foundry.mjs forge test --root contracts`|**74 passed, 0 failed** (38 + 31 + 5). The 5 fuzz tests ran 256 runs each.|
|`node scripts/export.mjs --check`|`MultiSigAccount surface matches IMultiSigAccount`. All four frozen ABI arrays are unchanged.|
|`node scripts/foundry.mjs forge fmt --root contracts --check`|Clean|
|`npm run check` (full Phase 0 gate on this branch)|**Exit 0**. Format, build, ABI drift, surface match, Vite build and the Alto spike all passed.|
|Mutation check (24 deliberate defects, one at a time)|**24/24 detected.** Each defect made at least one named test fail. The source was restored and verified clean afterwards.|

The mutation check removed or weakened, one at a time:

- the order or duplicate check, the membership check, and the exact-length check;
- either `onlyEntryPoint`;
- the nonce-key, sender and selector checks;
- prefund ordering;
- each token return-data check and the token code check;
- the self-target, zero-value and mixed value/data checks;
- the owner cap, the minimum threshold, and the duplicate, zero-owner and EntryPoint checks;
- ETH failure handling, zero units and the dirty address word;
- the `Received` event.

The script lives outside the repository. It used 64 fuzz runs per test.

### Requirement coverage

Rejections through the EntryPoint assert the exact `FailedOp` reason, and also assert that wallet ETH, tokens, deposit, recipient balances and nonce are unchanged.

|ID|Evidence (test names)|
|---|---|
|T01|`test_T01_Constructor_StoresPolicyInInputOrder`, `…AcceptsBoundaryPolicies` (2-of-2, 3-of-5, 10-of-10)|
|T02|`test_T02_*`: threshold 0/1, M > N, empty list, 11 owners, zero owner, duplicate owner (adjacent and not), wrong, EOA or code-free EntryPoint. `testFuzz_T02_Constructor_PolicyBounds` covers every N, M in 0..12.|
|T03|`test_T03_*`: `Received` event and balance, ERC-20 deposit, no fallback or admin selector|
|T04|`test_T04_NoSignatureIsRejected`, `…OneOwnerAloneIsRejected` (each owner, ETH and token) → AA24|
|T05|ETH and ERC-20 through `handleOps`, any owner pair, any submitter. 3-of-5 and 10-of-10 generalization. `UserOperationEvent.success` and `Executed` checked, gas taken from the deposit.|
|T06|Identical approval twice, the same owner with its high-s twin, descending order, 64/129/131/195 bytes, all-zero, high-s, v 0/1, v 29, s ≥ n. `testFuzz_T06_RandomSignatureBytesNeverValidate`.|
|T07|Outsider plus owner → AA24. `testFuzz_T07_AnyNonOwnerKeyIsRejected`.|
|T08|Mutated destination, amount, asset, token contract, raw data, verification/call/pre-verification gas, fee cap and tip → AA24. Nonce → AA25.|
|T09|Replay after execution → AA25. Same operation twice in one bundle → `FailedOp(1, AA25)`. Re-approval of a consumed nonce by another pair → AA25.|
|T10|Approvals for a twin wallet with the same owners, for chain 11155111, for a second EntryPoint copy, and with nonce key 7 → AA24. The account refuses to bind to the copy.|
|T11|Direct `execute` by owner, outsider or bundler and direct `validateUserOp` by owner → `OnlyEntryPoint`, with no prefund paid. `test_SingleOwnerHasNoBypass`.|
|T12|ETH above balance, refusing recipient, token above balance, token returning false, nothing, non-bool or 64 bytes → `TransferFailed`. Through the EntryPoint, an approved but failing transfer yields `success = false`, the decoded `TransferFailed`, no `Executed`, nonce consumed and gas charged (also T17 at contract level).|
|T13|`test_T13_ReentrantRecipientIsPaidOnceAndGainsNothingElse`: nested `execute` and `validateUserOp` fail with OnlyEntryPoint, nested `handleOps` fails with `ReentrancyGuardReentrantCall`, paid once. `test_T13_ReentrantTokenCannotDrainEth`.|
|T14|Prefund only for valid operations and only the missing amount. A wallet with no deposit pays from its ETH and keeps the unused part as deposit. A wallet with no funds gets AA21.|
|Vector|`test_Vector_Phase0ProposalIsAcceptedByMultiSigAccount`: the product account at the probe address derives `userOpHash` `0xb361…8f84` and digest `0x818d…561d`, recovers the declared signers and executes the exact JSON approval bytes.|
|Property (3)|`testFuzz_EachOwnerCountsAtMostOnce`: any 3 approvals from 5 owners plus an outsider, in any order, are valid if and only if they are distinct owners in ascending order.|

## Review of M2 SignatureUtils.js (`a497f3c`)

Every rule matches the account: EIP-191 over the 32 hash bytes, exactly 65 bytes, v 27/28, nonzero r and s, low-s, recovery equal to the claimed signer, current membership, strictly ascending order, 0…M approvals in files and exactly M on encode. `UserOperation.js` also enforces nonce key 0 and decodes `execute`, both of which the account requires. **No blocking findings.** Two non-blocking notes:

1. `signApproval` rejects a fresh signature whose v is 0/1, as some hardware wallets return. It could normalise v only for signatures the module just produced, never for imported ones. MetaMask software keys return 27/28, so the demo is unaffected.
2. r ≥ n is not pre-checked. It is rejected by ethers' recovery (caught as INVALID_SIGNATURE), consistent with the contract.

## For M2 and M3

- **M2 binding.** `_deployAccount` returns `address(new MultiSigAccount(owners, threshold, entryPoint))`. M2's factory tests can then re-run general M-of-N bounds. Error data bubbles unchanged: `InvalidPolicy(M, N)`, `InvalidOwner(owner)`, `InvalidEntryPoint()`.
- **Gas.** The account's own validation costs about 12.4k gas at M = 2, 30.4k at M = 6 and 48.3k at M = 10. M2's floor of `100000 + 50000·M` verification gas is ample, and 10-of-10 passes end to end at 200,000.
- **M3 error mapping.** In `UserOperationRevertReason`, `TransferFailed()` (`0x90b8ec18`) is a failed downstream transfer, and `InvalidCall()` (`0xae962d4e`) is an unsupported call shape. Both mean the nonce was consumed and a new proposal is needed.
- **Repo hygiene.** Forge writes fuzz-failure replay files to `cache/fuzz` relative to the working directory. Running from the root with `--root contracts` (as `npm run test:contracts` does) creates an untracked root `cache/`. I suggest adding `/cache/` to `.gitignore` in M2's next shared-config change. I did not edit the shared files.

## Open points needing team agreement

- **Token address without code → `InvalidCall`** (the request is unsupported) rather than `TransferFailed`. The frozen text lists token code among the requirements without naming the error. No ABI change either way.
- No interface change is proposed.

## Remaining risks and next steps

- Phase 2, with M2: product `WalletFactory` over this account, then a 2-of-3 ETH and DemoToken run through Alto on the product account. M2's `e2e.mjs --fixture` currently exercises the Phase 0 probe.
- Phase 3, M1: Slither, plus Halmos or Echidna where applicable (Lab 10), and an invariant campaign. ERC-7562 validation compliance is reasoned only, since Alto runs without tracing.
- Limits by design: fixed owners, no expiry, no recovery. A malicious token can lie. See [ACCOUNT_DESIGN.md](../ACCOUNT_DESIGN.md#known-limitations).
- Merge into `main` only through `integration/final` after team approval.

# MultiSigAccount · design and technical decisions (M1)

The contract is [MultiSigAccount.sol](../contracts/src/MultiSigAccount.sol). It implements the frozen [v1 interface](INTERFACES.md) exactly. The compiled public surface is checked against `IMultiSigAccount` by `node scripts/export.mjs --check`. Test evidence is in the [M1 Phase 1 report](reports/M1_PHASE_1_REPORT.md).

## How an approved transfer reaches the recipient

1. The owners sign the EntryPoint's `userOpHash` off-chain, using EIP-191 `personal_sign` over the 32 hash bytes.
2. A bundler calls `EntryPoint.handleOps`, and the EntryPoint calls `account.validateUserOp(op, userOpHash, missingAccountFunds)`.
3. The account accepts only if all of the following hold:
   - the caller is its immutable EntryPoint;
   - `op.sender` is the account itself;
   - the nonce key is 0;
   - `callData` targets `execute`;
   - `op.signature` is exactly M valid owner approvals in strictly ascending signer order.

   It returns 0 (valid) or 1 (invalid) and never reverts for a bad signature. Only when valid does it pay the missing prefund to the EntryPoint.
4. The EntryPoint consumes the nonce, then calls `account.execute(target, value, data)`. This performs exactly one ETH or ERC-20 transfer and emits `Executed`.

There is no other path that moves funds. The account has no fallback, no administration function, no `delegatecall` and no generic call.

## Decisions

|Topic|Decision|Reason|
|---|---|---|
|EntryPoint binding|The constructor requires the canonical v0.8.0 address `0x4337…5108` **and** deployed code there. Stored as `immutable`.|An account bound to any other contract would let that contract call `execute`. Requiring code catches a chain where the EntryPoint is not deployed. M2's factory applies the same rule.|
|Constructor check order|EntryPoint, then policy `2 ≤ M ≤ N ≤ 10`, then owners.|The policy check runs before the owner loop, so the loop is bounded by 10 before any storage is written. With several faults, the first failing check sets the error.|
|Owner storage|`address[] owners` preserves input order for `getOwners()`. `mapping(address => bool) ownerSet` provides O(1) membership.|Enumeration for the UI, constant-cost membership in validation. Both are written once and never change, so there is no owner or threshold management in v1.|
|Owners that are contracts|Not rejected on-chain. Only zero and duplicate owners are rejected (`InvalidOwner`).|Since Prague (EIP-7702), an EOA can carry delegation code, so "has code" no longer means "not an EOA". An owner that cannot produce an ECDSA signature only reduces liveness. The UI should warn about it.|
|Approval scheme|EIP-191 digest `toEthSignedMessageHash(userOpHash)` with OpenZeppelin `ECDSA.tryRecover`.|This matches `signer.signMessage(getBytes(hash))` in ethers and MetaMask (frozen v1). OpenZeppelin rejects high-s values and v other than 27/28, so each key has exactly one accepted signature.|
|Distinctness|Signers must be strictly ascending (`signer > previous`, starting at `address(0)`).|This rejects duplicates, and also a recovery failure that yields `address(0)`, with no storage writes. Validation writes nothing, which suits the ERC-4337 validation rules and keeps gas linear.|
|Signature count|Exactly `M × 65` bytes. More is rejected.|This gives one encoding per approval set, a bounded loop and the same rule as M2's `encodeSignatures`. A surplus approval adds nothing and could hide malformed data.|
|Invalid authorization|`validateUserOp` returns `SIG_VALIDATION_FAILED` (1) for a wrong sender, nonce key, selector, length, order, membership or recovery.|ERC-4337 requires a return value rather than a revert so that simulation and estimation work. The EntryPoint turns it into `AA24 signature error`.|
|Hash trust|`userOpHash` is used as given, but only after `onlyEntryPoint` has checked the caller.|The EntryPoint's hash binds chain ID, EntryPoint address, sender, nonce, call data and all gas fields. A direct caller cannot reach the check.|
|Nonce|No second counter. The account only requires key 0 (`nonce >> 64 == 0`). Sequence and replay are enforced by the EntryPoint's `NonceManager`.|One source of truth. Key 0 keeps one ordered lane, as frozen in v1.|
|Prefund|Paid only for valid operations, only to the immutable `entryPoint`, and only `missingAccountFunds`. A failed payment is ignored.|This follows the reference `BaseAccount._payPrefund`. Unlike the reference, which also pays before an invalid result, an invalid operation never moves wallet ETH. The EntryPoint itself checks sufficiency (`AA21`). Predeposit with `depositTo` is the normal path.|
|Execution shapes|ETH: `execute(recipient, value > 0, "")`. ERC-20: `execute(token, 0, transfer(recipient, units > 0))`, exactly 68 bytes, clean address word, token has code.|Only the two v1 cases. `approve`, `transferFrom` and other selectors are refused, so no allowance path can bypass the threshold.|
|Error classes|A bad request is `InvalidCall`: zero or self target, zero ETH, mixed value and data, any non-canonical payload, or a token address without code. A downstream failure is `TransferFailed`: ETH call failed, token reverted, returned false, returned nothing or returned anything other than 32 bytes equal to 1.|A token address without code is treated as a precondition (`InvalidCall`), not a downstream failure. This is M1's reading of the frozen text and needs team confirmation.|
|Token result|Accept only `returndata.length == 32 && word == 1`.|OpenZeppelin `SafeERC20` accepts empty return data from non-standard tokens, which v1 forbids. `abi.decode(…, (bool))` would revert without `TransferFailed` on a malformed value.|
|Reentrancy|`execute` writes no storage, and any callback into the account fails `onlyEntryPoint`. The EntryPoint's `handleOps` is `nonReentrant` (transient guard).|With no intermediate state there is no checks-effects-interactions window. A `ReentrancyGuard` in the account would add storage access in validation for no benefit. Tested in T13.|
|`Executed` event|Emitted after the transfer succeeded.|A revert rolls the log back with everything else. The event is never evidence on its own, so clients must also check `UserOperationEvent.success`.|
|Return data|Plain `token.call(data)` copies all return data.|A hostile token could return a large payload. The cost is capped by the signed `callGasLimit` and paid from the wallet's own deposit, and only an owner-approved target is called. Readability was preferred over an assembly-limited copy.|
|Token recipient equal to the wallet|Allowed. Only `target == address(this)` is rejected.|A token self-transfer is harmless (it wastes one nonce). Rejecting the wallet as target prevents the account from calling itself.|

## Rubric mapping (SC-01 to SC-06)

Line numbers refer to [MultiSigAccount.sol](../contracts/src/MultiSigAccount.sol).

|ID|Where|
|---|---|
|SC-01 types|`address[] private owners` (35), `mapping(address owner => bool) private ownerSet` (37), `address public immutable entryPoint` (30), `uint256 public immutable threshold` (32), `PackedUserOperation` struct (81), `bytes calldata` slices (137, 175)|
|SC-02 events|`Received` in `receive` (67), `Executed` in `execute` (105). The EntryPoint adds `UserOperationEvent` and `UserOperationRevertReason`, and ERC-20 adds `Transfer`.|
|SC-03 modifiers|`onlyEntryPoint` (40) on `validateUserOp` (81) and `execute` (96)|
|SC-04 function types|constructor (48). `receive` external payable (66). `execute` external nonpayable (96). `validateUserOp` external, state-changing through the prefund (81). `getOwners` external view (71). `isOwner` public view, also called internally (110). Automatic public getters `entryPoint()` and `threshold()` (30, 32). `_isAuthorized` and `_hasThresholdApprovals` internal view (116, 129). `_payPrefund`, `_sendEth` and `_transferToken` private (146, 153, 160). `_approvalDigest` and `_isCanonicalTransfer` private pure (170, 175).|
|SC-05 ETH|`receive` deposits (66). Checked value transfer in `_sendEth` (154). Prefund payment (148).|
|SC-06 contract interaction|EntryPoint → account (`validateUserOp`, `execute`). Account → ERC-20 `transfer` (162). Account → EntryPoint prefund (148). M2's factory creates accounts.|
|SCO-01 libraries|OpenZeppelin `ECDSA`, `MessageHashUtils` and `IERC20`. eth-infinitism `PackedUserOperation` and `Helpers` constants.|
|SCO-03 OOP|Implements `IMultiSigAccount`, which extends the reference `IAccount`.|

## What rolls back when

|Failure|Effect|
|---|---|
|Validation fails (`validateUserOp` returns 1, or `AA21`/`AA25`)|The EntryPoint reverts the whole `handleOps` with `FailedOp`. Nothing changes: no nonce consumed, no prefund, no transfer. A bundler drops the operation in simulation, so it never reaches the chain.|
|Validation succeeds, `execute` reverts|Only the inner call is rolled back. The nonce **is consumed** and gas **is charged** to the deposit. The EntryPoint emits `UserOperationRevertReason` (for example `TransferFailed()`) and `UserOperationEvent(success = false)`. No `Executed` is emitted. A new proposal with a new nonce is required.|
|Constructor fails|The deployment (or `createAccount`) reverts with the account's custom error, and no account exists.|

## Gas reference

These are measured in Forge for the account's own `validateUserOp` only, excluding EntryPoint overhead: M = 2: 12,406; M = 6: 30,381; M = 10: 48,349. That is roughly 4,500 per additional approval. The 10-of-10 end-to-end test runs within a 200,000 verification limit. With the 0xff dummy signature, validation exits at the first approval, so estimates understate full recovery. Add headroom as described in INTERFACES §2.

## Known limitations

- Owners and threshold are fixed. A lost quorum of keys means permanent loss of access. There is no recovery or key rotation (P2 scope).
- Approvals have no expiry. A complete proposal file can be submitted by anyone until the nonce moves on.
- The contract checks transfer shape, not token honesty. A malicious token can lie, so the UI restricts transfers to the configured DemoToken.
- The ERC-4337 validation-rule compliance (ERC-7562) is reasoned, not tool-checked. Validation reads only the account's own storage and immutables and calls only the ecrecover precompile. Alto runs locally without tracing (see the Phase 0 report).
- No formal verification. Static analysis and symbolic checks (Slither, Halmos or Echidna) are Phase 3.

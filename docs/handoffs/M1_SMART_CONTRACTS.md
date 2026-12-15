# M1 · Account core and security

Start feature/multisig-core from the accepted Phase 0 revision. Run npm ci --ignore-scripts and npm run check from the root. Read [v1](../INTERFACES.md), [threats](../THREAT_MODEL.md) and [T IDs](../REQUIREMENTS.md). The repo is the source of truth. No dependency on a live frontend or completed factory.

## Own

- contracts/src/MultiSigAccount.sol and account/security Forge tests under contracts/test. Coordinate the [pinned forge-std mapping](../DECISIONS.md) with M2 before adding test imports.
- Implement [IMultiSigAccount](../../contracts/src/interfaces/IMultiSigAccount.sol) including inherited IAccount, compile with 0.8.28. Use constructor(address[] memory owners, uint256 threshold, address entryPoint). M2 relies on that exact order. No extra public execution or administration entry points.
- Review M2's SignatureUtils.js against the same recovery rules. Leave the factory, token, bundler, UI and JS implementation to their owners. Keep [Phase0Account](../../contracts/test/Phase0Account.sol) isolated. It lacks general thresholds, token handling and prefund support.

## Implementation order

1. Validate canonical v0.8 EntryPoint code/address, 2 ≤ threshold ≤ owners.length ≤ 10 and unique nonzero owners. Preserve order and use a membership mapping. No owner changes, proxy, global admin or bypass. Expose read-only getters and emit Received for normal deposits.
2. Restrict validateUserOp and execute with onlyEntryPoint. Check sender, key-zero lane and execute selector. Trust the caller-supplied hash only after checking caller. Return 1 on invalid authorization. A malformed signature must never increment approval count. Use OpenZeppelin MessageHashUtils and ECDSA.tryRecover, low-s, v 27/28, 65-byte slices and strict address increase. Do not recover from the literal hex characters.
3. For valid operations only, handle missingAccountFunds according to the pinned reference and let EntryPoint enforce payment. Never pay an arbitrary caller. No second nonce counter. Keep validation limited to the account's own policy, with no external owner calls.
4. Implement exactly the ETH and transfer(address,uint256) cases in v1. Reject invalid shapes and token false, missing or malformed results. Check effects before interactions, avoid state updates that create a callback window, propagate failure as specified and emit Executed only after success. No arbitrary delegatecall, approve, fallback or generic byte execution.
5. Explain where each function visibility and mutability, modifier, event and mapping appears for SC-01–06. Identify which state changes roll back on failed validation versus failed execution.

## Verification and delivery

Use the [proposal vector](../proposal.example.json) for the hash, raw signature order and execution bytes. The fixed sender belongs to the probe. For a fresh production deployment, recompute the operation with its actual address and nonce before signing. Use real EntryPoint integration with M2 for the final authorization path.

Cover T01–02 bounds, T04–07 threshold/membership/encoding, T08–10 mutation and replay, T11 caller restrictions and T12–13 false returns, insufficient assets and hostile recipients. Include a successful non-demo threshold to validate generalization. Postpone broad fuzz/invariant campaigns to Phase 3. Use meaningful assertion names and retain the failing reason.

Run npm run contracts, node scripts/foundry.mjs forge test --root contracts -vvv and npm run check. Return implementation, test evidence, remaining risks and the commit M2 can consume. Compare compiled public functions/events/errors with the frozen ABI. Never regenerate the baseline to hide a difference. All three owners must agree on any interface change.

# Threat model and verification boundaries

Protect wallet assets, signing intent, nonce integrity, gas deposits and truthful UI status. Trust the selected local chain, pinned EntryPoint, reviewed account code, owner's signing environment and correct preview. A bundler can censor or delay. It must not be able to forge an approval. Treat files, RPC responses, counterparties and recipients as untrusted.

|Threat|Control|Evidence or remaining work|
|---|---|---|
|One owner, repeated signer, outsider, invalid lengths or order|Exactly M × 65 bytes, low-s ECDSA, strict numeric recovery order and membership|Probe exercises each class except explicit high-s. M1 tests canonical edge cases.|
|Direct call or substituted validation hash|Only immutable EntryPoint can validate or execute. Restrict execution selector. Factory binds one known version.|Both direct calls rejected in probe. M1 tests wrong EntryPoint and malicious calls.|
|Mutation, replay, competing proposals|EntryPoint binds chain, address, sender, nonce, data and fees. Use key 0. Re-read after inclusion.|Probe changes fee and retries consumed nonce. M1/M2 extend to T08/T10. Equal chain ID and identical state after Anvil reset can revive old files. Discard local approvals after every reset.|
|Forged JSON, spoofed transfer or stale signer|Bound input, strict schema, independent reconstruction, canonical call decoding, owner recovery, explicit review before signing|Vector freezes a valid example. M2/M3 implement and test T15–16. A compromised client can misrepresent an opaque hash.|
|Hostile recipient or token|Restrict call shape, checks before external calls, no allowance path, require true and revert on failure. Never use tx.origin.|M1 tests T12–13. A malicious token can lie. The UI limits transfers to known DemoToken.|
|Bundler misreports success, event spoofing, chain reorg|Verify emitter, operation hash and sender, inner status, scoped logs and balances. Requery canonical receipt after changes.|Probe checks event, nonce, deposit and recipient delta. M3 tests failed inner calls and listener cleanup.|
|Excessive fees, insufficient deposit, denial of service|Bound owner loop, review fee caps, predeposit, resimulate, never edit signatures in place. Poll with timeout and allow status refresh.|Estimation and successful deposit debit verified. Production fee policy and outages remain T14/T16.|
|Local RPC or dependency exposure|Fresh isolated loopback processes, temporary executor, no keys in Git, no arbitrary imported endpoints, no browser connections to probe|Trusted lab only. Public mempool checks were unavailable. See [audit](PHASE_0_REPORT.md).|

If M owners collude or their keys are compromised, the policy permits spending. Fewer than M available keys means permanent loss of access. Signatures have no expiry. Sharing a complete file authorizes anyone to submit it while valid. Deleting a file cannot revoke approvals. Do not use valuable keys or assets. This prototype provides no audit, formal proof, recovery, key rotation, censorship resistance or public deployment assurance.

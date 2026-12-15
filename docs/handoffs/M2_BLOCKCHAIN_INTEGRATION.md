# M2 · Deployment, AA client and integration

Start feature/blockchain-integration from the same accepted revision. Read [v1](../INTERFACES.md), [pins](../DECISIONS.md), [results](../PHASE_0_REPORT.md) and [T IDs](../REQUIREMENTS.md). Run npm ci --ignore-scripts and npm run check. Own the dependency lock, local infrastructure and integration evidence. No changes to M1 validation or M3 state management.

## Build before M1 finishes

1. Use [local.mjs](../../scripts/local.mjs) and [spike.mjs](../../scripts/spike.mjs) as working references. Implement named exports in src/utils/SignatureUtils.js and src/utils/UserOperation.js exactly as in v1. Keep them browser-compatible, without Node imports, secrets, React or implicit selected addresses. M3 supplies ctx and the connected signer.
2. Start with [the proposal](../proposal.example.json). Decode execute, reproduce the packed tuple, hash and signer order. Test tampering at the file boundary before UI integration. Enforce schema, numeric bounds, recovered membership and ordering. Never trust an imported chain endpoint, hash, recipient or declared signer. Get M1's review on ECDSA encoding.
3. Read nonce key 0 from EntryPoint. Resolve an estimate with dummy approvals, include reviewed limits, check deposit, get the authoritative hash, then freeze fields. Inspect again before approval and send. Recollect after any change. Poll by UserOperation hash separately from transaction hash and verify individual receipt/event scope. Preserve structured errors.
4. Build contracts/src/DemoToken.sol with OpenZeppelin ERC20 and the frozen one-time supply. M1 can use it in transfer tests. Implement WalletFactory.sol against IWalletFactory once M1 supplies the account constructor. Do not import a test account into product code. Until then, develop the factory tests and deployment plan against the interface. New wallets are indexed by owner, independent of creator.

## Join the components

- Coordinate forge-std with M1. Write contracts/script/Deploy.s.sol and local orchestration under scripts. Reproduce the pinned reference bytecode, salt and CREATE2 deployer on a fresh Anvil. Use the canonical singleton only. Deploy factory and token, seed test accounts, then attest code and getters before writing the v1 address manifest. Use npm run abi only for approved interface revisions.
- Use one long-running lab chain on 127.0.0.1:8545 and Alto on 127.0.0.1:4337 for the later UI demo. The Phase 0 subprocesses terminate after each run. Allow UI access through a same-origin local development proxy or a restricted local origin. Never expose Anvil or trusted-only Alto publicly. Keep executor material transient and separate from user EOAs. No broadcast secrets in Vite, repository or logs.
- Check eth_chainId and eth_supportedEntryPoints, use only the v0.8 simulation contract, and send through eth_sendUserOperation. A direct handleOps call is useful to isolate a rejection. It does not satisfy the live bundler demo. Preserve the plan for ERC-7562-compatible tracing before any untrusted network use.
- M3 needs a confirmed addresses.json, ABI arrays, sample token units, JS error codes and a reset procedure. Document how to clear stale nonce state and proposals. Coordinate integration/final in the order described in [architecture](../ARCHITECTURE.md).

## Exit criteria

Run npm run check and the product Forge suite, then demonstrate T01 factory discovery, T03 funding, T04 vs T05 on both assets, T09 replay, T14 prefund and T15 import failures. Include a T17 failed execution with a successful outer transaction. Record addresses, operation and transaction hashes, event fields, balance deltas, nonce, gas and reproducible commands. Keep the spike independent. Later add CI for build, lint, Forge and integration after M3 provides lint configuration.

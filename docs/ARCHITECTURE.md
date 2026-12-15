# Architecture · local multisig wallet

Topic 12 requires an account-abstraction wallet that moves tokens with multiple approvals. The final demo will use two of three independent owners for ETH and DemoToken. Phase 0 proves the authorization and submission path with ETH. The product contracts and screens are assigned in the [handoffs](handoffs/).

```mermaid
flowchart LR
  A[Owner A · MetaMask] --> UI[React + ethers]
  B[Owner B · MetaMask] --> UI
  UI <-->|proposal file| J[Off-chain JSON]
  UI -->|create| F[WalletFactory]
  F -->|deploy| W[MultiSigAccount]
  UI -->|fund assets| W
  UI -->|depositTo and reads| E[EntryPoint 0.8.0]
  UI -->|estimate and send| R[Local Alto]
  R -->|handleOps transaction| E
  E -->|validateUserOp then execute| W
  W -->|ETH| D[Recipient]
  W -->|transfer| T[DemoToken]
  T -->|Transfer| UI
  E -->|UserOperationEvent| UI
```

## Lifecycle and authority

1. **Create.** M3 requests permission from an EOA, checks the network and calls M2's factory. The factory deploys M1's non-upgradeable account with fixed owners, threshold and trusted EntryPoint. The creator cannot spend by virtue of deploying. Verify discovered accounts against their getters.
2. **Fund.** Deposit ETH and transfer tokens to the account, then separately credit its gas deposit at EntryPoint. Token balances live in the token contract. An EOA pays for setup transactions. Local Anvil supplies all test funds.
3. **Propose.** M2's JS reads key-zero nonce and builds one canonical execute call. It estimates with Alto and obtains the hash from EntryPoint. M3 previews decoded fields and maximum gas exposure. The owner's EOA signs bytes without publishing a transaction.
4. **Exchange.** Export a versioned proposal file. Another owner rechecks domain, calldata, fees, nonce and approvals independently. No shared server, database or on-chain proposal registry. A partial proposal stays local.
5. **Authorize.** Anyone with M approvals can send the operation. Alto pays for the bundle transaction. EntryPoint checks nonce and prefund, passes its hash to the account and invokes execution only after successful validation. The account requires strictly ordered owners. The EntryPoint reimburses gas from the deposit.
6. **Reconcile.** M3 correlates hash, sender, nonce, per-operation result and asset effect. Failed validation and failed execution differ. Execution can fail after consuming nonce and gas. Refresh on relevant logs, account or network changes and after reset. Rebuild history from the deployment block.

## Integration order

Start all three branches from the same accepted bootstrap revision. M1 can compile against IAccount alone. M2 can build modules against the fixture and the real probe, then link the factory to M1. M3 can render against the frozen ABIs, vector and explicitly labelled local data. Merge account and deployment first into integration/final, then JS and bundler integration, then live UI. Re-run security checks before the release PR.

Use [interfaces](INTERFACES.md) as the common contract, [decisions](DECISIONS.md) for version constraints, [threat model](THREAT_MODEL.md) for trust boundaries and [requirements](REQUIREMENTS.md) for evidence. No proxy, paymaster, batching, owner mutation, recovery, counterfactual deployment, external RPC or paid service is part of this foundation.

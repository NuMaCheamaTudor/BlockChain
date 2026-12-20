# Multi-signature wallet with account abstraction

A local wallet for university topic 12. Create a smart wallet with 2–10 owners, collect the required number of independent approvals, and send ETH or DemoToken (TKN) through Alto and ERC-4337 EntryPoint v0.8.0. The founder and the operation submitter have no special spending authority. Owners exchange proposal files directly.

## Start the demo

Use Node 22.14.0, npm 10.9.2 and Git. From the repository root, run:

```sh
npm ci --ignore-scripts
npm run chain
```

With Anvil running, deploy the contracts from a second terminal and start Alto:

```sh
npm run deploy
npm run bundler
```

Start Vite from a third terminal with `npm run dev` and open [the local app](http://127.0.0.1:5173). The deployment command generates the local address manifest consumed by Vite. Run `npm run build` after deployment if you need a bundle for that chain.

Use disposable Anvil accounts in a dedicated MetaMask profile. Anvil and Alto listen on loopback. Keep them there. The first Forge build may download Solidity 0.8.28. [Deployment, test-account roles and reset instructions](docs/DEPLOYMENT.md)

## Demonstrate two independent approvals

1. Connect the first owner to chain **31337**. In **Wallets**, create a **2-of-3** wallet with Anvil accounts 1, 2 and 3.
2. In **Balances**, fund the wallet with ETH and TKN. Use **Deposit Gas** to fund its separate EntryPoint reserve.
3. In **Proposals**, enter a recipient and amount. Quote gas, review the recommended limits and any edits, then freeze the proposal. Inspect the decoded fields and click **Sign Approval**. Export the proposal JSON after the first signature.
4. Switch to owner 2 in MetaMask or use a second browser profile. Select the same wallet, import the JSON, review the recipient, amount, nonce and maximum charge, then sign and submit.
5. Check the per-operation receipt for execution status and actual gas charged. Open **Activity** for the on-chain events. Prepare a fresh proposal at the next nonce and repeat with the other asset.

An approval signs the exact operation, including the gas limits and fees. Edits require fresh approvals. An inner execution failure still consumes the nonce and gas if EntryPoint included the operation. [Wallet and proposal interfaces](docs/INTERFACES.md)

## USD estimates and IPFS receipts

**ETH/USD.** Balances and ETH transfers show an indicative USD value from the Solidity reader. Anvil deploys a deterministic simulated $2,000/ETH feed. The reader rejects missing, invalid and stale rounds. Wallet actions work independently of the quote. The production reader can also be exercised against the published Chainlink proxy with the read-only Sepolia command in [deployment notes](docs/DEPLOYMENT.md#oracle-verification).

**IPFS.** With [Kubo](https://dist.ipfs.tech/#kubo) 0.43.1 installed, run the following in a separate terminal. Use a dedicated Kubo repository so these settings apply only to the lab.

```sh
export IPFS_PATH="$PWD/.work/ipfs"
ipfs init --profile=server       # once per repository
ipfs config Addresses.API /ip4/127.0.0.1/tcp/5001
ipfs config Addresses.Gateway ''
ipfs daemon --offline
```

Open **Activity** after an operation is mined. Click **Archive receipt** beside its EntryPoint event, then copy the verified CID. Paste it into **Receipt CID** to retrieve and verify the same record. Storage handles public mined fields, including hashes, nonce, outcome and gas. Archived receipts are pinned in the configured Kubo repository. In offline mode, retrieval relies on that node's local storage. Keep the API on loopback. Wallet actions continue if Kubo stops.

## Verify the release

| Command | What it checks |
|---|---|
| `npm run check` | Format, Solidity compile, ABI drift, Forge and JS tests, frontend build, the compatibility probe and production E2E |
| `npm run check -- --ipfs` | Full release gate plus a disposable real Kubo archive, pin, retrieve and CID verification. Requires Kubo on PATH. |
| `npm run e2e -- --fresh` | Production factory, independent approvals, both assets, receipts and gas on disposable Anvil and Alto |
| `npm run test:contracts` | Smart-contract behavior, authorization, replay, failed execution and security properties |
| `npm run test:js` | Proposal format and approval validation |

The automated gate runs in [GitHub Actions](https://github.com/NuMaCheamaTudor/BlockChain/actions). The [requirements matrix](docs/REQUIREMENTS.md) maps the mandatory and selected optional criteria to evidence. See the [release report](docs/reports/FINAL_RELEASE_REPORT.md) for observed results and the [threat model](docs/THREAT_MODEL.md) for the local trust boundary.

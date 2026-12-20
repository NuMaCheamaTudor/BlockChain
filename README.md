# Multi-signature wallet with account abstraction

A local wallet for university topic 12. Create a smart wallet with 2–10 owners, collect the required number of independent approvals, and send ETH or DemoToken (TKN) through Alto and ERC-4337 EntryPoint v0.8.0. The founder and the operation submitter have no special spending authority. Owners exchange proposal files directly.

## Start everything with one command

Use Node 22.14.0, npm 10.9.2 and Git. With [Kubo](https://dist.ipfs.tech/#kubo) 0.43.1 on PATH (or `IPFS_BIN` set), run:

```sh
npm ci --ignore-scripts
npm run stack                       # Anvil, deployment, Alto, Kubo and Vite; Ctrl-C stops all of them
```

It prints `Stack ready: http://127.0.0.1:5173/` once the app answers and the `/bundler` proxy reaches Alto. Add `-- --no-ipfs` to skip Kubo. `APP_PORT=5180 npm run stack` uses another port if 5173 is taken.

## Hands-on demo with two MetaMask owners

This leaves the app running with two visible Chromium windows. Each window has its own MetaMask profile, a funded 2-of-3 wallet and an unsigned 0.1 ETH proposal ready to approve.

```sh
npm run demo:start                  # stack in the background; chain state, IPFS repo and log in .work/demo
npm run demo:prepare                # profiles, connection, wallet, funding, pending proposal; opens both windows
npm run demo:status                 # every service, port and window
```

After a reboot or closed windows, run `npm run demo:start`, then `npm run demo:browsers`. MetaMask locks when its browser restarts. `npm run demo:unlock` unlocks it with the test password `Anvil-test-profile-only`. `npm run demo:stop` stops the stack and saves its state. The windows stay open.

| Window | MetaMask profile | Accounts |
|---|---|---|
| Owner A | Public Anvil mnemonic (`test test … junk`) | Account 1 `0xf39F…2266` is not an owner and deploys the contracts. Account 2 `0x7099…79C8` is owner A. |
| Owner B | BIP-39 test vector (`abandon` ×11 `about`) | Account 1 `0x9858…da94` is owner B |

Owner C is Anvil account 3 `0x90F7…b906`, which neither window holds. Both mnemonics are public test vectors. Never send real funds to these accounts.

To approve the pending proposal:

1. **Owner A → Proposals.** Check the recipient, amount, nonce and maximum charge, then click **Sign Approval (personal_sign)** and confirm in MetaMask. Click **Export .json**.
2. **Owner B → Proposals → Import .json.** Select the exported file. Review it, then click **Sign Approval (personal_sign)** and confirm.
3. **Owner B → Submit UserOperation (2/2).** Alto bundles the operation. The receipt shows the gas actually charged.
4. **Owner A** shows *Proposal no longer current*. Its proposal now belongs to the executed nonce. **Activity** lists the events. **Archive receipt** pins one to IPFS, and its CID can be retrieved in either window.

Insufficient approvals, a repeated approval from the same owner and a rejected MetaMask prompt can all be tried at any step, and none of them changes the chain.

## Start the demo manually

From the repository root, run:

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

Use disposable Anvil accounts in a dedicated MetaMask profile. **Connect MetaMask** first asks MetaMask to add or select Anvil 31337, then to connect. MetaMask 13 grants signing only on networks that were known when the site connected. If you declined the network, **Switch to 31337** adds it and asks for the connection again. Anvil and Alto listen on loopback. Keep them there. The first Forge build may download Solidity 0.8.28. [Deployment, test-account roles and reset instructions](docs/DEPLOYMENT.md)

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
| `npm run check` | Lint, format, Solidity compile, ABI drift, Forge and JS tests, frontend build, the compatibility probe and production E2E |
| `npm run check -- --ipfs` | Full release gate plus a disposable real Kubo archive, pin, retrieve and CID verification. Requires Kubo on PATH. |
| `npm run e2e -- --fresh` | Production factory, independent approvals, both assets, receipts and gas on disposable Anvil and Alto |
| `npm run test:contracts` | Smart-contract behavior, authorization, replay, failed execution and security properties |
| `npm run test:js` | Proposal format and approval validation |
| `npm run test:e2e` | The compiled app in Chromium on the real stack, with two owners, through a clearly labelled EIP-1193 test bridge to unlocked Anvil accounts. Covers rejection, threshold, inner failure, observer, oracle, IPFS and 390 px. |
| `npm run test:metamask` | The same flows through the real MetaMask 13.61.1 extension (pinned, SHA-256 verified), in two disposable profiles with public test mnemonics, offline except loopback. Set `E2E_EVIDENCE_DIR` to keep the screenshots. |

Before running the browser suites, install Chromium once with `npx playwright install chromium`. Each suite starts its own stack on the standard ports, so stop a running demo first.

All three run in [GitHub Actions](https://github.com/NuMaCheamaTudor/BlockChain/actions) on pull requests and on main. The real MetaMask suite has its own workflow, which uploads its screenshots. The [requirements matrix](docs/REQUIREMENTS.md) maps the mandatory and selected optional criteria to evidence. See the [release report](docs/reports/FINAL_RELEASE_REPORT.md) for observed results and the [threat model](docs/THREAT_MODEL.md) for the local trust boundary.

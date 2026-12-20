# Local chain, deployment and bundler

Operating notes for the lab chain and the local ERC-4337 bundler. Contracts and the manifest follow [v1](INTERFACES.md). Use only the disposable Anvil accounts below. Their keys come from Anvil's public test mnemonic, so never send real funds to them or expose the node to a network.

## Start, deploy, verify

Run from the repository root after `npm ci --ignore-scripts`. The chain and the bundler each keep running in their own terminal. Ctrl-C stops each one, and the bundler shuts down its Alto process with it.

```sh
npm run chain              # terminal 1: Anvil 1.7.1 on 127.0.0.1:8545, chain 31337, Prague rules
npm run deploy             # product stack, writes src/contracts/addresses.json
npm run bundler            # terminal 2: Alto 0.0.21 on 127.0.0.1:4337, needs the chain and the EntryPoint
npm run e2e   # optional: the two-owner proposal flow against the running stack
npm run dev                # terminal 3: Vite on 127.0.0.1:5173, same-origin /bundler proxy to Alto
```

`npm run deploy` compiles the product stack, including the factory and its MultiSigAccount implementation. Set `RPC_URL` only to another loopback Anvil port. The deployment uses the following steps.

1. Checks chain 31337 and compiles with Forge.
2. Runs [Deploy.s.sol](../contracts/script/Deploy.s.sol) with `--unlocked --sender` set to Anvil account 0. No private key is passed, stored or logged.
3. Places EntryPoint v0.8.0 at `0x4337084D9E255Ff0702461CF8895CE9E3b5Ff108`. It uses the pinned published bytecode, the v0.8.0 salt and the deterministic deployer, as [local.mjs](../scripts/local.mjs) does. If the EntryPoint is already there, the script reuses it after checking the address derivation and the EIP-712 domain. The live runtime must then equal the pinned `deployedBytecode`. The only bytes allowed to differ are the zero-filled immutables set by the constructor: the SenderCreator address, the EIP-712 cache and the chain ID.
4. Deploys the factory, then DemoToken with the full 1,000,000 TKN going to account 0. It then transfers 10,000 TKN to each of accounts 1–3, the demo owners.
5. Deploys a simulated ETH/USD feed and its read-only oracle after the wallet contracts.
6. Re-reads every mined receipt, the code, the EntryPoint domain, `factory.entryPoint()`, token metadata, balances and the initial oracle quote. Only after these checks does it atomically write `{chainId, entryPoint, factory, demoToken, ethUsdOracle, fromBlock}`.

On a fresh chain, the addresses are deterministic:

|Contract|Address|
|---|---|
|EntryPoint v0.8.0|0x4337084D9E255Ff0702461CF8895CE9E3b5Ff108|
|WalletFactory|0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512|
|DemoToken|0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0|

Redeploying on a running chain creates a new factory and token and moves `fromBlock`. `npm run check` runs `node scripts/e2e.mjs --fresh` on its own disposable chain and bundler on free ports, so it never touches the lab chain.

Verify independently with Cast through the pinned binary:

```sh
export ETH_RPC_URL=http://127.0.0.1:8545
cast() { node scripts/foundry.mjs cast "$@"; }
cast chain-id
cast call 0x4337084D9E255Ff0702461CF8895CE9E3b5Ff108 "eip712Domain()(bytes1,string,string,uint256,address,bytes32,uint256[])"
cast call <factory> "entryPoint()(address)"
cast call <demoToken> "totalSupply()(uint256)"
cast send <factory> "createAccount(address[],uint256)" "[<o1>,<o2>,<o3>]" 2 --from <creator> --unlocked
cast call <factory> "getAccountsByOwner(address)(address[])" <o1>
cast call <account> "getOwners()(address[])"
```

## One-command stack and persistent demo

`npm run stack` runs the steps above in one process. It starts Anvil, then reuses the manifest if every listed contract still has code, or otherwise deploys and verifies as described. It then starts Alto, Kubo if available, and Vite on `APP_PORT` (default 5173). It refuses ports that are already in use and stops everything on Ctrl-C. Options: `--state DIR` keeps the Anvil state (`DIR/anvil-state.json`, written every 10 s) and the Kubo repository (`DIR/ipfs`) between runs. `--keep-oracle-fresh` re-posts the simulated $2,000 round before the one-hour freshness limit. `--no-ipfs` skips Kubo.

`npm run demo:start` runs the stack in the background with `--state .work/demo --keep-oracle-fresh` and logs to `.work/demo/stack.log`. Its settings, process IDs, wallet and pending proposal are in `.work/demo/demo.json`.

|Port (loopback)|Service|
|---|---|
|8545|Anvil, chain 31337|
|4337|Alto bundler|
|5001|Kubo API (offline mode)|
|5173 or `APP_PORT`|Vite app, with `/bundler` proxied to Alto and the receipt archive route|
|9301, 9302|DevTools ports of the owner A and owner B demo windows, used by `demo:prepare`, `demo:unlock` and `demo:status`|

The demo profiles are in `.work/demo/profiles` and use public test mnemonics. They are git-ignored and must never hold real keys. To start the demo from scratch, run `npm run demo:stop` and close both windows. Then delete `.work/demo` and run `npm run demo:start` and `npm run demo:prepare` again. Downloaded proposal files from the old chain become invalid.

## Bundler

`npm run bundler` first attests the EntryPoint on the chain and refuses to start if port 4337 is in use. It then:

1. Deploys Alto's two simulation helpers, PimlicoSimulations and EntryPointSimulations08, from Alto's own package.
2. Funds a new random executor with 10 ETH from account 0. The executor key exists only in the Alto child's environment, and the key is redacted from forwarded logs.
3. Starts Alto bound to 127.0.0.1.
4. Checks `GET /health`, `eth_chainId` = 0x7a69 and `eth_supportedEntryPoints` = [EntryPoint v0.8.0] before printing the ready line.

Every restart repeats these steps. Restart the bundler after resetting the chain. `RPC_URL` and `BUNDLER_PORT` override the defaults, and both must stay on loopback.

Alto runs with `--no-safe-mode`, which is Phase 0's trusted-local configuration. Account validation, estimation, simulation and on-chain checks remain active. ERC-7562 tracing and reputation checks are off. Never expose this bundler to other machines. See [decisions](DECISIONS.md) and the [Phase 0 report](PHASE_0_REPORT.md).

The browser app reaches Alto only through the Vite proxy: it sets `ctx.bundlerUrl = '/bundler'`, defined in [vite.config.js](../vite.config.js). Alto's CORS stays disabled, so other websites cannot call it. Usage of the client modules is in [M3 integration](handoffs/M3_WEB3_INTEGRATION.md).

Check the bundler by hand:

```sh
curl -s http://127.0.0.1:4337/health
curl -s -X POST -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"eth_supportedEntryPoints","params":[]}' http://127.0.0.1:4337
```

`npm run e2e` drives the stack through the client modules ([UserOperation.js](../src/utils/UserOperation.js), [SignatureUtils.js](../src/utils/SignatureUtils.js)) with two independent owner contexts exchanging a proposal file. To use the proxy, run it with `BUNDLER_URL=http://127.0.0.1:5173/bundler`. It does the following:

1. Creates a wallet through the deployed factory, owned by accounts 1–3, with account 4 as creator.
2. Funds the wallet with ETH, deposits the amount that `quote` reports, and prints the raw estimate, the recommended limits, the fees and the estimated and maximum costs.
3. Owner 1 raises the call limit before signing, sees a lower override refused, prepares the proposal, approves it and exports it.
4. Shows that a duplicate approval, a non-owner approval and a below-threshold submission are rejected.
5. Owner 2 imports the file in a separate context, approves it, is refused while the deposit is below the maximum cost, tops it up and submits through Alto.
6. Polls the receipt and checks the balances, the nonce, the deposit, and that the charge equals gas used × min(maxFee, baseFee + tip), within the maximum.
7. Shows that an altered operation with a recomputed hash is rejected and the executed file is stale.
8. Repeats the two-owner exchange and Alto submission with DemoToken and verifies the token balances, advance to nonce 2 and debit from the gas deposit.

Use the [README walkthrough](../README.md#demonstrate-two-independent-approvals) for the actual React app. The [browser module harness](../test/browser/flow.js) is a test-only alternative for the ETH path.

Raw-signature rejections below the module layer stay covered by the Phase 0 spike in `npm run check`: AA24 at Alto and at the EntryPoint, and AA25 at the EntryPoint.

Each infrastructure gap gets a specific error naming the command that fixes it: no chain, no EntryPoint, a missing or stale manifest, no bundler, or a port already in use.

## Development accounts

|Anvil index|Role|
|---|---|
|0|Deployer. Keeps 970,000 TKN.|
|1, 2, 3|Demo owners, 10,000 TKN each. These are the same owners as the [proposal fixture](proposal.example.json).|
|4|Suggested non-owner creator for factory demos|
|5|Recipient in the proposal fixture|

Import only these accounts into a separate MetaMask profile used only for the lab. Every account starts with 10,000 test ETH.

## Reset

Anvil keeps state only in memory. To reset:

1. Stop Vite, the bundler and the chain with Ctrl-C.
2. Run `npm run chain`, `npm run deploy` and `npm run bundler` again. This produces the same contract addresses as before. The bundler's helpers and executor are new.
3. Start Vite again. If MetaMask retains old nonces, clear activity data for the lab accounts in its advanced settings.
4. Discard local proposal files, including exported copies.

On an identical fresh chain, an old approval can become valid again, so discard every approval after a reset. See the [threat model](THREAT_MODEL.md).

## Oracle verification

The Anvil manifest points to an EthUsdOracle backed by a deterministic mock. The reader accepts a fresh positive answer with an update timestamp and supported decimals. The local quote expires an hour after its round timestamp. If you need a fresh demo quote, from the lab deployer account use the mock feed's `setRound(int256,uint256)` with `200000000000` and the current Anvil block timestamp. The reader exposes its feed address through `feed()`.

For a live integration check, use a Sepolia RPC in Forge simulation mode. The script deploys the reader inside the simulation and calls [Chainlink’s published proxy](https://docs.chain.link/data-feeds/api-reference#aggregatorv3interface) with a 24-hour freshness limit. It needs no signer, funds or broadcast.

```sh
node scripts/foundry.mjs forge script --root contracts contracts/script/CheckChainlink.s.sol:CheckChainlink \
  --rpc-url https://ethereum-sepolia-rpc.publicnode.com
```

## Receipt storage boundary

Vite dev and preview expose a same-origin route for archive and retrieval on loopback. An archive request contains only two identifiers. The route queries Anvil for the mined bundle and matching EntryPoint event, then constructs a fixed public receipt record. It never forwards browser request bodies to Kubo. Kubo pins each receipt as a single raw block. The browser recomputes its SHA-256 CIDv1 and validates the receipt schema on retrieval. CID verification establishes content integrity. The original bundle hash and event can also be checked against the chain.

Kubo's administration API is bound to 127.0.0.1:5001. Keep the demo repository in offline mode to avoid publishing the test receipts to peers. Offline pins are available to that local Kubo repository. See the [README](../README.md#usd-estimates-and-ipfs-receipts) for node setup and the [Kubo RPC security guidance](https://docs.ipfs.tech/reference/kubo/rpc/#getting-started) for its API boundary.

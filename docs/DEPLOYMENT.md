# Local chain and deployment

M2 operating notes for the lab chain. Contracts and the manifest follow [v1](INTERFACES.md). Use only the disposable Anvil accounts below. Their keys come from Anvil's public test mnemonic, so never send real funds to them or expose the node to a network.

## Start, deploy, verify

Run from the repository root after `npm ci --ignore-scripts`. Keep the chain in its own terminal.

```sh
npm run chain              # Anvil 1.7.1 on 127.0.0.1:8545, chain 31337, Prague rules
npm run deploy             # product stack, writes src/contracts/addresses.json
npm run deploy -- --fixture   # until M1 merges: Phase 0 probe factory, writes .work/fixture/addresses.json
```

`npm run deploy` refuses to run until M1's `MultiSigAccount` and the product `WalletFactory` are built. It never writes a product manifest for the fixture. Set `RPC_URL` only to another loopback Anvil port. The deployment:

1. Checks chain 31337 and compiles with Forge.
2. Runs [Deploy.s.sol](../contracts/script/Deploy.s.sol) with `--unlocked --sender` set to Anvil account 0. No private key is passed, stored or logged.
3. Places EntryPoint v0.8.0 at `0x4337084D9E255Ff0702461CF8895CE9E3b5Ff108`. It uses the pinned published bytecode, the v0.8.0 salt and the deterministic deployer, as [local.mjs](../scripts/local.mjs) does. If the EntryPoint is already there, the script reuses it after checking the address derivation and the EIP-712 domain.
4. Deploys the factory, then DemoToken with the full 1,000,000 TKN going to account 0. It then transfers 10,000 TKN to each of accounts 1–3, the demo owners.
5. Re-reads every mined receipt, the code, the EntryPoint domain, `factory.entryPoint()`, token metadata and balances. Only after these checks does it atomically write `{chainId, entryPoint, factory, demoToken, fromBlock}`.

On a fresh chain, the addresses are deterministic:

|Contract|Address|
|---|---|
|EntryPoint v0.8.0|0x4337084D9E255Ff0702461CF8895CE9E3b5Ff108|
|WalletFactory (fixture or product)|0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512|
|DemoToken|0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0|

Redeploying on a running chain creates a new factory and token and moves `fromBlock`. `npm run check` deploys to its own disposable chain on a free port (`node scripts/deploy.mjs --fresh --fixture`), so it never touches the lab chain.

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

1. Stop the chain with Ctrl-C.
2. Run `npm run chain` and `npm run deploy` again. This produces the same addresses as before.
3. In MetaMask, clear activity and nonce data for the lab accounts.
4. Delete local proposal files.

On an identical fresh chain, an old approval can become valid again, so discard every approval after a reset. See the [threat model](THREAT_MODEL.md).

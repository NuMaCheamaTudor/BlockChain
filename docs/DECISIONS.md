# Phase 0 decisions

## Reproducible matrix

The root [package manifest](../package.json) pins direct packages. [npm lockfile v3](../package-lock.json) pins transitive packages and platform binaries. The [Foundry profile](../contracts/foundry.toml) fixes solc. One dependency tree covers the frontend, interfaces and local tooling.

|Component|Pin and reason|
|---|---|
|Node / npm|22.14.0 / 10.9.2, tested together. Use npm ci --ignore-scripts with optional packages present.|
|Forge, Anvil, Cast|Official @foundry-rs packages 1.7.1 each. Resolve native binaries directly to avoid shim collisions and propagate exit codes.|
|Solidity|0.8.28, Cancun output, optimizer 200. Lab 8 and reference IAccount accept it. Some other lab examples use ^0.8.36 and cannot be copied verbatim. Anvil executes Prague rules, including Cancun opcodes.|
|OpenZeppelin Contracts|5.4.0, used for ECDSA.tryRecover, MessageHashUtils and ERC-20 interfaces.|
|@account-abstraction/contracts|0.8.0 exclusively. Compile against its interface and deploy its published creation bytecode. Local recompilation with different settings would change CREATE2 identity.|
|@pimlico/alto|0.0.21, published CLI, one EntryPoint and v0.8 simulation helper only. viem 2.58.13 is internal to Alto.|
|React and react-dom / Vite|19.2.9 / 7.3.8, JavaScript JSX as in Lab 7. Vite handles JSX directly. No router needed for the skeleton.|
|ethers / ws|6.17.0 / 8.23.2. Override ethers' vulnerable ws 8.21.0 within major 8. Recheck audit when changing either.|
|MetaMask signing|@metamask/eth-sig-util 11.0.0, development only. BrowserProvider, EIP-1193 personal_sign and EIP-191 are the integration boundary. No extension binary is bundled or claimed tested.|

Forge-std is unnecessary for the JS-driven probe. When M1 starts Forge unit tests, use foundry-rs/forge-std v1.9.7 (commit 77041d2ce690e692d6e03cc812b57d1ddaa4d505) and add a single explicit forge-std/ remapping with M2. No other test runner is planned.

## Constraints behind the choices

- Lab 1 uses Anvil chain 31337. Local runs use dynamically assigned loopback ports so they cannot reset a developer's existing deployment. Use the lab's Linux/WSL setup for class. Native Windows x64 was exercised here because WSL has no installed distribution.
- The [v0.8 release](https://github.com/eth-infinitism/account-abstraction/releases/tag/v0.8.0), [deployment salt](https://github.com/eth-infinitism/account-abstraction/blob/v0.8.0/hardhat.config.ts) and locked bytecode determine the address. [ERC-4337](https://eips.ethereum.org/EIPS/eip-4337) is a living standard. Resolve version questions with the pinned contracts. Do not mix transport shapes or use a legacy hash.
- [Pimlico's local deployment guidance](https://docs.pimlico.io/references/bundler/self-host) permits trusted input without a compatible JS tracer. Here default safe mode failed to decode Anvil's trace. The private runner disables only the public mempool policy checks, restricts listening to loopback and retains account validation, gas estimation, bundler simulation and on-chain checks. No alternative EntryPoint or direct relay on the success path. Never expose this mode to untrusted senders.
- [MetaMask personal signing](https://docs.metamask.io/wallet/how-to/sign-data/), [ethers byte hashing](https://docs.ethers.org/v6/api/hashing/) and [EIP-191](https://eips.ethereum.org/EIPS/eip-191) support a consistent byte-based approval. EntryPoint internally uses typed hashing. Owners apply a personal-message prefix once. Since a hash prompt is opaque, decoded preview and independent checking are essential.
- Fixed 2 ≤ M ≤ N ≤ 10 bounds validation and file size while keeping the 2-of-3 presentation simple. Ten is a team cap, not a measured gas guarantee. Deterministic owner ordering applies to signatures only. One nonce lane and predeployment avoid speculative concurrency and deployment fields.
- Prefund via depositTo before proposal. No sponsorship. The spike uses fixed conservative local limits checked against an actual estimate. The product computes and displays limits per operation. [ERC-20](https://eips.ethereum.org/EIPS/eip-20) can return false. Accept only canonical true for our supported token.

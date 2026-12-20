# Multi-signature wallet with account abstraction

Phase 0 for university topic 12. This repository contains the shared interfaces, a React skeleton and a disposable ERC-4337 compatibility exercise. It does not contain a production wallet. Use only disposable local assets.

## Reproduce the gate

Use Node 22.14.0, npm 10.9.2 and Git. The labs target Linux or WSL Ubuntu. Native Windows x64 was also exercised. Run from the repository root. In PowerShell use npm.cmd if script execution is restricted.

```sh
git clone https://github.com/NuMaCheamaTudor/BlockChain.git
cd BlockChain
git switch phase-0/bootstrap
npm ci --ignore-scripts
npm run check
```

Keep platform-specific optional dependencies enabled. The clean install fetches pinned packages, including the native Foundry tools. The first Forge build may download Solidity 0.8.28. No global Foundry, Docker, credentials, browser extension, public chain, API key or existing service is needed. The run needs local subprocess and loopback access. Do not copy secrets into this project.

The check formats in check-only mode, compiles, compares four ABI arrays and the product contract surfaces, runs the Forge tests and offline proposal checks, builds the frontend and runs one end-to-end probe. It finally deploys the fixture stack to a disposable Anvil, starts a disposable Alto against it and runs the two-owner proposal flow through the client modules, including its rejection paths. It starts fresh Prague Anvil on chain 31337 and Alto on ephemeral loopback ports. It deploys the official EntryPoint v0.8.0 and simulation helpers, funds a temporary executor, deploys a 2-of-3 test account and proves a 0.01 ETH transfer and rejection paths. Expect the final replay to be rejected with AA25 and the process to exit successfully. The chain is discarded. The outer transaction hash varies. The proposal vector must match exactly.

**Local trust boundary.** Alto runs without public mempool tracing in this isolated test. Do not expose it or unlocked Anvil accounts to a network. See [limitations and audit](docs/PHASE_0_REPORT.md).

## Working independently

|Command|Purpose|
|---|---|
|npm run contracts|Compile contracts, tests and scripts with Forge|
|npm run test:contracts|Run the Forge unit tests|
|npm run test:js|Run the offline proposal and approval checks|
|npm run abi|Regenerate tracked ABIs after an agreed change and build|
|npm run chain|Start the long-running lab Anvil on 127.0.0.1:8545|
|npm run deploy|Deploy and attest EntryPoint, factory and DemoToken, then write the address manifest. See [deployment](docs/DEPLOYMENT.md).|
|npm run bundler|Start the local Alto bundler on 127.0.0.1:4337 against the lab chain|
|npm run e2e|Run the two-owner proposal flow through the running chain and bundler|
|npm run spike|Compile and exercise the real local path|
|npm run dev|Open the Vite app on 127.0.0.1:5173 with the local /bundler proxy|
|npm run build|Build the frontend into dist|
|npm audit --omit=dev|Check runtime dependency advisories|

The example environment is reserved for later integration. No .env file is required. If a binary is missing, verify Node architecture, optional packages and registry access, then rerun the documented clean install in the same OS. Never share node_modules between Windows and WSL. If an RPC times out, check local port restrictions. Do not substitute a public URL. A changed vector requires investigation before approving a replacement.

Read [requirements](docs/REQUIREMENTS.md), [architecture](docs/ARCHITECTURE.md), [decisions](docs/DECISIONS.md), [v1 interfaces](docs/INTERFACES.md), [threats](docs/THREAT_MODEL.md) and [local deployment](docs/DEPLOYMENT.md). Start from the accepted bootstrap revision and use the relevant handoff.

- [M1 · account and security](docs/handoffs/M1_SMART_CONTRACTS.md)
- [M2 · blockchain integration](docs/handoffs/M2_BLOCKCHAIN_INTEGRATION.md)
- [M3 · Web3 frontend](docs/handoffs/M3_WEB3_FRONTEND.md) and [using the M2 modules](docs/handoffs/M3_WEB3_INTEGRATION.md)

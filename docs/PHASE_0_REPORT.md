# Phase 0 acceptance report · 15 December 2026

**PASS for the isolated local architecture and repository bootstrap.** The contract interfaces compile, their ABI arrays match the frontend exports, and a real Alto bundle executed on the official EntryPoint v0.8.0. No production wallet, public mempool, browser extension session or complete token workflow is certified.

## Evidence

On Windows x64, a fresh GitHub checkout of feature code at 3a65449 installed 457 packages with npm ci --ignore-scripts --no-fund --no-audit --prefer-offline. npm run check exited successfully and git status stayed clean. The same gate also passed in the working tree. See [setup](../README.md), [pins](DECISIONS.md), [source audit](REQUIREMENTS.md) and [frozen protocol](INTERFACES.md). The fresh checkout used the local npm cache where available.

|Check and purpose|Observed result|
|---|---|
|Forge fmt --check and build, including the account implementation against IAccount|Pass. Clean compilation of 17 files with solc 0.8.28+commit.7893614a, Cancun target.|
|ABI drift and ethers decoding of the shared interfaces|Pass. IMultiSigAccount 15 entries, IWalletFactory 5, IDemoToken 17, reference EntryPoint 45.|
|Vite production build of JSX importing the account ABI|Pass. Vite 7.3.8 transformed 170 modules.|
|Fresh Anvil, Cast and official deployment|Pass. Cast reported 31337. CREATE2 prediction matched 0x4337084D9E255Ff0702461CF8895CE9E3b5Ff108, deployed code responded to v0.8 calls.|
|Alto discovery, estimation and deposit accounting|Pass in private mode. Only that address advertised. Estimated call 16,323, verification 49,783 and pre-verification 49,090 gas. Signed ceilings 100,000 / 200,000 / 100,000 respectively. Deposit debit matched actualGasCost.|
|Packed operation and signature compatibility|Pass. Independent ethers hash equalled getUserOpHash and bundler hash. BrowserProvider sent raw bytes via personal_sign to Anvil. ethers and MetaMask's utility recovered the same owners. Solidity accepted the sorted 130 bytes. Frozen proposal matched exactly.|
|One approval|Pass. Real EntryPoint handleOps simulation returned FailedOp with AA24. Alto also rejected eth_sendUserOperation. Recipient balance and nonce remained unchanged.|
|Duplicate, unauthorized, descending and truncated signatures|Pass. Each returned AA24 separately. The outsider was a valid signature created with MetaMask's personalSign utility.|
|Change maxFeePerGas by 1 wei after signing|Pass. AA24.|
|Direct owner calls to execute and validateUserOp|Pass. Both reverted OnlyEntryPoint.|
|Two distinct owners through Alto|Pass. Matching individual receipt, chain receipt, UserOperationEvent and Executed. Recipient gained 10^16 wei, nonce 0 → 1, actualGasUsed 171,025.|
|Replay the identical operation|Pass. EntryPoint rejected it with AA25 invalid account nonce.|

The negative EntryPoint calls used eth_call against deployed handleOps to inspect exact revert reasons. The positive path used eth_sendUserOperation and eth_getUserOperationReceipt. No direct submission fallback, mocked EntryPoint, public funds or paid service was used.

- [Deterministic vector](proposal.example.json) has UserOperation hash `0xb3612421a4554aedf51be1dad4b01a44e35b43029991b0babbdd2a71b9c28f84`.
- Its EIP-191 digest is `0x818d38be8f1b0c2fc5bb8c5af48aacb7016ba71ed00cbae982280a4ae8bd561d`.
- Fresh checkout local bundle transaction was `0xee803581d3b2a2abe098298027428db82e06b06442450b3789353334143a910f`. The transient executor changes per run. These hashes are local evidence and have no public explorer link.

## Limitations and unresolved items

- **Default Alto safe mode failed** at submission. Its trace decoder received DelegateAndRevert selector 0x99410554 instead of the expected outer simulation result. Estimation alone would have missed this. The [trusted local configuration](https://docs.pimlico.io/references/bundler/self-host) omits ERC-7562 tracing and reputation enforcement. The runner restricts binding to loopback, uses a disposable executor and tests the actual signature failure at both layers. This mode is unsuitable for public or untrusted traffic. A compatible tracing node and separate validation are required for such use.
- **Dependency audit** after the ws override found zero runtime advisories with npm audit --omit=dev. Full npm audit reported 46 development-tree findings, 8 high and 38 moderate, zero critical. These include Alto's Fastify, Zod and instrumentation dependencies and MetaMask utility dependencies. No forced major upgrades. Review upstream fixes before broader use. Keep the toolchain local.
- The lab recommends Linux/WSL. No WSL distribution was installed here. Native Windows passed. Linux and macOS have not been independently run. An early npm override left a stale nested ws. Regenerating the lock in an empty directory and rerunning npm ci verified ws 8.23.2.
- Real MetaMask permissions, prompts and account switching remain for integration. The EIP-1193 transport, personal-sign bytes and MetaMask cryptography were exercised. Solidity interface compilation does not establish behavior of unimplemented contracts. File import validation, dynamic gas for general thresholds, missing-funds handling, Factory, ERC-20 behavior, address export and live history are future work.
- No separate Forge unit suite, ESLint configuration, fuzzing, invariants, static analysis, symbolic execution, CI or browser E2E was added to this phase. The single [integration harness](../scripts/spike.mjs) provides the executable gate. No coverage or product security claim is made.

## Release boundary

No remaining blocker for the three local development branches. Start from the same accepted tip. Follow [M1](handoffs/M1_SMART_CONTRACTS.md), [M2](handoffs/M2_BLOCKCHAIN_INTEGRATION.md) and [M3](handoffs/M3_WEB3_FRONTEND.md). The final university demo still requires actual token management and the Web3 application. A passing Phase 0 does not award the rubric points.

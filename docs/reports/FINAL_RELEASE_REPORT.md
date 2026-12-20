# Final release report

Verified on 20 December 2026 using only Anvil accounts, assets and chain 31337. The project includes MultiSigAccount, WalletFactory and DemoToken, the reference ERC-4337 v0.8.0 EntryPoint, Alto 0.0.21, and the React wallet. The browser uses the same proposal and approval modules as the automated end-to-end command.

## Integration and source review

GitHub showed five original branches and one pull request, [#1 for the multisig core](https://github.com/NuMaCheamaTudor/BlockChain/pull/1), already merged into main at `d09a7af`. The blockchain and frontend branches were merged at `23347e8` and `61bda61`. The bootstrap branch is already in their common history. Human contributor commits remain in the release ancestry.

The original rubric and Topic 12 description were read from the course archive. Laboratory 10 informed the static analysis and property checks. The [requirements matrix](../REQUIREMENTS.md) traces all nine mandatory rubric items and seven selected optional items. The standalone PROJECT_SPEC_MULTISIG_WALLET.md was referenced in earlier materials but was unavailable during integration. The repository's frozen v1 [interfaces](../INTERFACES.md), architecture and handoffs supplied the team baseline.

## Verification

| Check | Recorded result |
|---|---|
| `npm run check` with Node 22.14.0 and npm 10.9.2 | Passed format, contract compilation, ABI comparison, 81 Forge tests, six JavaScript tests, Vite build, the compatibility spike and the production Alto E2E |
| Production two-owner E2E | Created and discovered a 2-of-3 account, funded ETH and TKN, rejected insufficient and duplicate approvals and an altered proposal, and delivered 0.01 ETH and 1 TKN through Alto |
| Gas and nonce | Quoted with Alto, increased a limit before signing, refused a low limit and insufficient reserve, checked receipt charges against the deposit and effective fee, and rejected stale proposals after execution |
| Compiled React UI in Chrome | Wallet creation and discovery, funding all three balances, an injected user rejection, rejection of an oversized file, JSON download/import across two owner contexts, both transfers, and receipt display |
| Browser failure and observer | A test-only balance change after Alto queued a bundle caused inner execution to fail. The outer receipt succeeded, the nonce advanced, EntryPoint charged gas, and React displayed TransferFailed. An independent ETH deposit updated the open balance screen, and activity showed the mined operations. |
| Responsive browser navigation | Owner switching and all four mobile sections passed at 390 px without horizontal page overflow |
| `npm audit --omit=dev` | Zero runtime dependency advisories reported at verification time |
| MetaMask | The React app was exercised with an EIP-1193 bridge to unlocked Anvil accounts. The actual extension loaded in an isolated Chromium profile. Extension onboarding and signing were pending consent at the time of this report. |

### Sample browser receipts

Wallet `0x8dAF17A20c9DBA35f005b6324F493785D239719d`. All three outer receipts have status 1. Hashes refer to the disposable browser demo chain.

| Operation | Nonce | Inner result | Gas used | Charge (wei) | Outer transaction |
|---|---:|---|---:|---:|---|
| 0.01 ETH | 0 | Success | 172451 | 172662142968615 | `0x3d1f914eb7cb60f1b2324eeb0435280a4283f5bbc87c3fe32c6fbf35bec2abf3` |
| 1 TKN | 1 | Success | 178230 | 215573097683190 | `0x9573c70529a146eb371b5fb8c5fbe8ff8c04636894294fd30339cd8191afe9d6` |
| 0.01 ETH, injected failure | 2 | TransferFailed | 156140 | 221155210640180 | `0x37b8c3a129a47231da8e247e93979a9c40a0161e2251d091b09a4290d5c002d8` |

### Laboratory 10 analysis

Slither 0.11.6 with solc 0.8.28 analyzed the application contracts. Running the WalletFactory and DemoToken targets separately avoided duplicate Foundry AST input. DemoToken had no findings. The account and factory target had seven findings. The two high-impact ETH-send findings correspond to prefund addressed only to the immutable EntryPoint and ETH transfers that require a validated account operation. The medium-impact unused return concerns the optional diagnostic argument of OpenZeppelin's recovery API, whose status and recovered address are both checked. The remaining findings concern emitting the success event after the checked external calls and the use of low-level calls. The Forge suite exercises EntryPoint-only access, valid and invalid approvals, failure handling and callbacks. The final candidate also makes the zero starting address in the sorted owner check explicit.

These checks cover the trusted local deployment. The course's illustrative vulnerable examples, formal proofs and public-mempool conformance are outside the evidence reported here.

## Reproduce

Run `npm ci --ignore-scripts` and `npm run check` from a clean checkout. For the browser, follow the [README demo](../../README.md#demonstrate-two-independent-approvals) and [deployment instructions](../DEPLOYMENT.md). Use separate test wallet profiles or switch the connected Anvil owner before importing the first owner's JSON.

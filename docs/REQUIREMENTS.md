# University requirements and evidence

The official rubric is on page 1 of CERINTE_PROIECTE.pdf. Topic 12 is on page 2 of Exemple_Proiecte.pdf. Both came from the supplied course archive with SHA-256 e9919afe935baabd7c53c7dbd3df6762512f81ba6ee3487a0275c4cdaa6391e6. The requirement and test IDs below follow the v1 project baseline carried into [the repository interfaces](INTERFACES.md) and [handoffs](handoffs/).

The rubric lists one default point, six regular points and up to three complexity bonus points. Both mandatory groups are required to pass. Scoring and any complexity bonus are at the professor's discretion.

## Topic and mandatory criteria

| ID | Criterion | Implementation and evidence |
|---|---|---|
| 12 | Account abstraction wallet that needs multiple users to move tokens | A 2-of-3 MultiSigAccount accepted two distinct owners via Alto and transferred TKN. One approval could not submit. T04–T07. |
| SC-01 | Solidity types including mapping and address | MultiSigAccount uses a membership mapping and address array. WalletFactory indexes accounts by owner. Forge checks getters, bounds and duplicates. T01–T02. |
| SC-02 | Events | AccountCreated, Received, Executed, ERC-20 Transfer and EntryPoint events. Forge verifies emission and the live UI reads logs. T03, T18. |
| SC-03 | Modifiers | onlyEntryPoint gates validation and execution. Forge rejects unauthorized direct calls. T11. |
| SC-04 | Function types and mutability | Constructor, payable receive, external nonpayable execution, external and public view getters, internal validation and private pure helpers. T01, T03, T05. |
| SC-05 | ETH transfer | The real wallet received ETH and Alto delivered 0.01 ETH to the recipient. Forge also checks failed value calls. T03, T05, T12. |
| SC-06 | Inter-contract interaction | Factory deploys account, EntryPoint validates and executes, and account calls DemoToken. Real Alto receipts and balances demonstrate the path. T01, T05. |
| SC-07 | Local or testnet deployment | Foundry broadcasts to Anvil chain 31337. The script confirms receipts, contract code, EntryPoint binding and token metadata. |
| WEB-01 | Web3 library and provider, address and balance | React uses ethers BrowserProvider and EIP-1193. The UI showed independent EOA addresses, wallet ETH/TKN and the gas reserve against real Anvil. T16, T18. |
| WEB-02 | Initiate transfers or function calls through a Web3 library | React creates the wallet, funds it and deposits gas via ethers. Approved transfers are sent as UserOperations through Alto. T01, T03, T05. |

## Selected optional criteria

| ID | Criterion | Evidence |
|---|---|---|
| SCO-01 | Libraries | OpenZeppelin ECDSA utilities, ERC20 and ERC-4337 interfaces. |
| SCO-02 | Tests | Foundry tests, offline JS tests and fresh Anvil/Alto integration. |
| SCO-03 | Advanced OOP and patterns | IAccount implementation, ERC20 inheritance and the WalletFactory pattern. |
| SCO-04 | ERC standards | Actual ERC-20 and ERC-4337 v0.8.0 execution through Alto. |
| SCO-05 | Oracles | The Solidity reader checks Chainlink ETH/USD rounds. The UI shows indicative USD values. Foundry covers fresh, stale, invalid and unavailable rounds, and the same reader was exercised against the published Sepolia proxy. |
| SCO-06 | Decentralized storage | A local Kubo node pins mined-operation receipt records. The browser retrieves by CID and independently verifies the bytes before displaying the receipt. |
| WEBO-01 | Observer pattern | Filtered ethers events refresh balances and on-chain history. An external ETH deposit updated the open browser without a manual refresh. T18. |
| WEBO-02 | Gas estimation and cost limit | Alto quote, editable gas and fee limits, maximum prefund and actual on-chain charge. The browser edited call gas before signing. T14. |
| WEBO-03 | Transaction states and exceptions | Browser rejection handling, bundler submission, receipt polling, revert reason and successful bundle with inner failure. T16–T17. |

## Coverage by evidence type

Every column below is produced by an automated suite that runs in GitHub Actions on each pull request and push to main. **Real MetaMask** means the actual MetaMask 13.61.1 extension in two isolated Chromium profiles, with no injected or mocked provider. **On-chain** means the run checked the result against Anvil state or receipts, beyond what the UI displayed. **Manual** means a person operating the app. The persistent demo (`npm run demo:prepare`) is ready for that pass, but no manual pass is claimed here.

| ID | Contract tests (Forge/JS) | Protocol E2E (Anvil + Alto) | Browser, injected test provider | Real MetaMask | On-chain check | Manual |
|---|---|---|---|---|---|---|
| 12 Multi-user token movement | ✓ | ✓ | ✓ | ✓ ETH and TKN, roles reversed | ✓ | Ready |
| SC-01 Mapping and address types | ✓ | ✓ discovery | ✓ discovery | ✓ discovery in owner B | ✓ | — |
| SC-02 Events | ✓ | ✓ | ✓ activity and observer | ✓ activity screenshot 09 | ✓ UserOperationEvent | Ready |
| SC-03 Modifiers | ✓ onlyEntryPoint | — | — | — | — | — |
| SC-04 Function types | ✓ | — | — | — | — | — |
| SC-05 ETH transfer | ✓ | ✓ | ✓ | ✓ 0.01 ETH delivered | ✓ recipient and wallet balances | Ready |
| SC-06 Inter-contract calls | ✓ | ✓ | ✓ | ✓ factory → account → EntryPoint → token | ✓ | Ready |
| SC-07 Local deployment | — | ✓ attested deploy per run | ✓ | ✓ | ✓ code, domain, manifest | — |
| WEB-01 Provider, address, balance | — | — | ✓ | ✓ connect, add network, switch accounts | — | Ready |
| WEB-02 Transfers via Web3 library | — | ✓ | ✓ | ✓ creation, three funding transactions, two UserOps | ✓ | Ready |
| SCO-01 Libraries | ✓ | — | — | — | — | — |
| SCO-02 Tests | ✓ | ✓ | ✓ | ✓ | — | — |
| SCO-03 OOP and patterns | ✓ | — | — | — | — | — |
| SCO-04 ERC-20 and ERC-4337 | ✓ | ✓ | ✓ | ✓ | ✓ | Ready |
| SCO-05 Oracle | ✓ fresh, stale, invalid | — | ✓ $100.00, stale, restored | ✓ $100.00 shown | — | Ready |
| SCO-06 IPFS | ✓ Kubo check (`--ipfs`) | — | ✓ archive and retrieve across contexts | ✓ archive in A, retrieve in B | CID recomputed in browser | Ready |
| WEBO-01 Observer | — | — | ✓ external deposit | ✓ A sees B's execution | — | Ready |
| WEBO-02 Gas estimation and limit | ✓ | ✓ | ✓ edited limit | ✓ quote and edited call gas | ✓ charge against deposit | Ready |
| WEBO-03 States and exceptions | ✓ | ✓ AA24/AA25 | ✓ rejection, inner failure, stale | ✓ rejected transaction, rejected signature, wrong-network recovery | ✓ nothing mined on rejection | Ready |

The Sepolia Chainlink read is a separate read-only Forge simulation. It is recorded in the release report and is not part of CI. The real MetaMask screenshots and their transaction hashes are in [docs/evidence/metamask-e2e](evidence/metamask-e2e/).

## Course and test traceability

Labs 1–2 informed provider and account handling. Labs 3–4 informed Solidity function and event coverage, gas and Foundry assertions. Labs 5–6 informed ERC-20 and checked ETH transfer behavior. Lab 7 informed the React provider and listener lifecycle. Lab 8 informed factory creation and access checks. Lab 9 informed oracle integration and stale-round handling. Lab 10 informed Slither triage and defensive property testing.

| Test IDs | Evidence |
|---|---|
| T01–T03 | Factory policy and discovery, invalid policies, creation logs, ETH and token funding |
| T04–T10 | Threshold, independent owners, duplicate and outsider rejection, signed-field/domain checks and nonce consumption |
| T11–T14 | EntryPoint-only operations, failed execution, callback safety and prefund/fee accounting |
| T15–T18 | Canonical JSON, stale approvals, account switching and rejection handling, inner failure and event-driven balances |

Commands, transaction evidence and any verification limits are in the [final release report](reports/FINAL_RELEASE_REPORT.md).

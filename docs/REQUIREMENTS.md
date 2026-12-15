# Requirements and evidence plan

The controlling sources are CERINTE_PROIECTE.pdf p.1 and Exemple_Proiecte.pdf pp.1–2 (topic 12) in OneDrive_1_12-15-2026.zip (SHA-256 e9919afe935baabd7c53c7dbd3df6762512f81ba6ee3487a0275c4cdaa6391e6). IDs and T numbers follow PROJECT_SPEC_MULTISIG_WALLET.md v1.0. These are plans for the final project. See [actual spike results](PHASE_0_REPORT.md) for the subset already demonstrated.

The rubric states 1 point by default + 6 points + up to 3 complexity bonus points that may substitute for the general blockchain knowledge test. Difficulty is indicative. The professor determines the score. Do not sum category ceilings as a promise. Both mandatory groups are minimum passing work. Frameworks, Web3 libraries and test tools are team choices.

## Required topic and mandatory work

|ID|Official criterion|Planned implementation and owner|Evidence to present|
|---|---|---|---|
|12|Advanced AA wallet, token movement requires multiple users|M1 MultiSigAccount, M2 DemoToken and EntryPoint, M3 approval flow|T04–07 show one signature cannot move tokens and two owners can. Compare Transfer log and balances.|
|SC-01|Solidity types including mapping and address|M1 membership mapping and owner list|T01–02 check enumeration, membership and invalid owners|
|SC-02|Emit events|M1 Received, Executed and M2 AccountCreated|T03/T18 assert emitter, indexed fields and amounts|
|SC-03|Modifiers|M1 onlyEntryPoint|T11 revert on direct validation and execution even by owner|
|SC-04|Examples of all function types|M1 constructor, receive payable, external execute nonpayable, public view getters, internal validation, private pure digest helper. M2 external payable deposit via reference.|Review source and ABI, T01 getters, T03 deposit, T05 digest and execution. Explain visibility, mutability, receive and rejection of unknown selectors.|
|SC-05|ETH transfer|M1 receive and checked value call|T03/T05/T12 compare wei before/after success and failure|
|SC-06|Inter-contract interaction|M2 factory creates M1 account, EntryPoint calls account which calls token|T01/T05 trace calls and token effect|
|SC-07|Local or Ethereum testnet deployment|M2 Forge deployment on Anvil|Fresh chain, verify bytecode, exported addresses and T01|
|WEB-01|Web3 library and provider, address and balance|M3 ethers BrowserProvider and MetaMask|T16/T18 compare selected EOA, wallet and balances to Cast after switch|
|WEB-02|Initiate transfers or function calls through Web3 library|M3 factory and funding transactions, M2 UserOperation client|T01/T03/T05 compare receipts and recipient balances|

Contract mandatory ceiling is 3 points. Web3 mandatory ceiling is 1.5 points.

## Optional rubric choices

Select several. Contract options carry up to 2 points and Web3 options up to 2.5 points.

|ID|Option|Team plan and evidence|
|---|---|---|
|SCO-01|Libraries|M1 OpenZeppelin ECDSA, M2 ERC20. T05–07 recovery and transfer.|
|SCO-02|Tests|M1 Forge negatives, M2 Anvil integration. Reproduce T04–14 from a clean checkout.|
|SCO-03|Advanced OOP and patterns|M1 IAccount implementation, M2 Factory pattern and token inheritance. T01 factory discovery and T11 access.|
|SCO-04|ERC standards|M2 ERC-20 and ERC-4337. T05 real bundler, logs and balances.|
|SCO-05|Oracles|Declined. No pricing dependency. If selected later, reject stale feeds as in Lab 9.|
|SCO-06|Decentralized storage e.g. IPFS|Declined. Private file exchange suffices. If selected later, verify content hash and reject altered files.|
|WEBO-01|Observer pattern|M3 subscribe, refresh and dispose listeners. T18 switch wallets without duplicated events.|
|WEBO-02|Gas estimates and limit control|M2 estimate, M3 show and edit limits before approval. T14 compare maximum with actual charge and reject unfunded send.|
|WEBO-03|Transaction state and exception handling|M3 distinguish rejection, pending, failure and success. T16–17 include failed inner call in successful bundle.|

## Team acceptance beyond the rubric

- M1 tests T01–02 for unique nonzero owners and threshold bounds. T04–07 cover zero/one, valid pair, duplicate/malformed and outsider. T08 mutates destination, value, data or fees. T09 replays the consumed nonce. T10 changes wallet, chain or EntryPoint. T11 blocks bypass. T12–13 cover insufficient balances, false token return and hostile callbacks.
- M2 tests T03 funding, T05 ETH and ERC-20 via Alto, T09 replay and T14 deposit/estimation. M2 and M3 test T15 JSON tampering, false signer, domain and nonce mismatch.
- M3 demonstrates T16 account change, user rejection and RPC outage, T17 per-operation failure, T18 log history and refresh. Pending JSON proposals stay separate from chain history.
- Phase 1 builds components. Phase 2 joins both assets end to end. Phase 3 adds security analysis and browser checks. Phase 4 assembles presentation, demo, README and evidence. CI and free Sepolia are later work. No official coverage count, slide format or deadline appears in these sources.

## Course alignment

Lab 1 and its report distinguish signer from publisher and warn about equal chain IDs. Lab 2 introduces the provider. Labs 3–4 motivate Solidity types, errors, gas, events and Forge assertions. Lab 5 uses OpenZeppelin token semantics. Lab 6 covers receive, checked calls and reentrancy. Lab 7 supplies the JSX, provider cleanup and deployment export pattern. Lab 8 supplies the factory and access patterns. Lab 9's oracles and randomness are unnecessary. Lab 10 and C10 inform later property checks and analysis.

C1–3 distinguish ledgers, Bitcoin UTXOs and Ethereum accounts/EVM. C4's Rust/Solana path does not apply. C5 covers forks, fees and tokens. C6–8 motivate distinguishing inclusion from finality, verifying commitments and avoiding external trust. ERC-4337 is a team extension to the course.

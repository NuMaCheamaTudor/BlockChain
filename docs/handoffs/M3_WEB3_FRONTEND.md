# M3 · Web3 frontend and UX

Start feature/web3-frontend from the accepted bootstrap revision. Run npm ci --ignore-scripts, npm run check and npm run dev. Read [v1](../INTERFACES.md), [workflow](../ARCHITECTURE.md) and [T IDs](../REQUIREMENTS.md). The starting screen only loads an ABI. It has no connection to the disposable probe.

## Own and avoid duplicating

Own src/main.jsx, App.jsx, components, styles, src/utils/EthersUtils.js and React state. Use React JSX, Vite and ethers v6 as in Lab 7. Use the named exports and ctx shape in v1. M2 owns addresses, ABIs, UserOperation.js, SignatureUtils.js and bundler policy. M1 owns all account authorization. Never independently implement a second hash, approval codec or bundler client.

Start offline with [ABI arrays](../../src/contracts/abi/) and the [proposal fixture](../proposal.example.json). Render a visibly labelled read-only fixture with no write controls. The call sends 0.01 ETH to Anvil account 5 and has two approvals. The owner set is Anvil indices 1, 2 and 3. Never treat those historical bytes as live authorization. Until M2 delivers a real manifest and modules, keep fixture paths isolated and do not invent product addresses.

## User workflow

1. On explicit connect request eth_requestAccounts through MetaMask, wrap the injected provider with BrowserProvider, check chain 31337 (0x7a69), deployment and code, and read signer/address. Offer a network switch with user consent. Distinguish missing extension, 4001 rejection, 4902 unknown chain and disconnected accounts. Never request private keys.
2. Show selected EOA separately from smart wallet, creator, owners and threshold. Validate 2 ≤ M ≤ N ≤ 10 and unique nonzero addresses. Create via factory and wait for its AccountCreated log. List getAccountsByOwner, confirm getters and require explicit selection. An unsolicited listing is not proof of trust.
3. Display balances for EOA ETH, wallet ETH, token and EntryPoint deposit. Fund via ordinary ethers transactions and wait for receipts. Use parseEther/parseUnits and bigint. Avoid Number for monetary values. Refresh after mining.
4. Choose ETH or configured TKN and pass base units to prepare. Show decoded destination, token address, amount, wallet, network, nonce, fee caps, estimates, maximum cost and deposit before asking for a signature. Changing a field restarts collection. Warn that personal_sign displays an opaque hash. Never auto-sign an import.
5. Import exclusively via M2 importProposal, re-inspect before signing, addApproval and exportProposal for file exchange. Count verified distinct owners only. Disable signing by nonowners and duplicates. Permit submission by any holder of M valid approvals. Keep local proposals outside on-chain history.
6. Model draft → partially signed → ready → submitted → success or failed. Rejection before submission leaves the proposal available. Timeout or RPC loss after submission means unknown, resume by hash. AA25 means stale. Never equate outer receipt status with inner success. Show actual gas and decoded reason. Verify TKN Transfer and refresh balances.
7. Query past events from fromBlock, subscribe for changes and deduplicate by chain, transaction hash and log index. Unsubscribe on unmount or wallet/network switch. Clear signer, stale requests and chain-specific approvals on accountsChanged or chainChanged. Ignore old async results. Use the correct emitter and handle a chain reset.

## Exit criteria

Run npm run build and npm run check, then report actual fixture and live results separately. Demonstrate WEB-01–02 and WEBO-01–03. During integration use three disposable MetaMask owners, exchange a file and verify both asset transfers. Exercise T15 tampered inputs, T16 rejection/switch/outage, T17 failed operation and T18 refresh without doubled events. No fixture success in the real demo. Coordinate lint with M2. Defer browser automation and visual polish until the live flow works.

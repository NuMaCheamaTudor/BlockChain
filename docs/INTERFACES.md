# Integration contract v1 · frozen

Applies to all three branches. Change only with agreement from M1, M2 and M3, a version decision, updated fixtures, regenerated ABIs and a passing gate. The [example proposal](proposal.example.json) is executable **only on the disposable test deployment**. Never reuse its approvals.

## ABI authority

[Solidity interfaces](../contracts/src/interfaces/) and [generated JSON arrays](../src/contracts/abi/) are normative. Import the arrays directly into ethers.Interface or Contract. Constructors below are deployment-only and absent from interface ABIs. Parameter order, indexed fields, return values and mutability are binding. The release implements these interfaces.

### M1 · MultiSigAccount

```solidity
constructor(address[] memory owners, uint256 threshold, address entryPoint)
receive() external payable
function entryPoint() external view returns (address)
function getOwners() external view returns (address[] memory)
function isOwner(address owner) external view returns (bool)
function threshold() external view returns (uint256)
function validateUserOp(PackedUserOperation calldata userOp, bytes32 userOpHash,
    uint256 missingAccountFunds) external returns (uint256 validationData)
function execute(address target, uint256 value, bytes calldata data) external
event Received(address indexed sender, uint256 amount)
event Executed(address indexed target, uint256 value, bytes data)
```

Preserve input order. Fixed, unique, nonzero EOA signers, 2 ≤ M ≤ N ≤ 10. Constructor rejects invalid bounds with InvalidPolicy(M,N), zero or repeated owner with InvalidOwner(owner) and wrong or code-free EntryPoint with InvalidEntryPoint(). Both restricted functions revert OnlyEntryPoint() on caller mismatch. Check sender, execution selector, signatures and key zero in validation. Use the trusted supplied hash. Return 0 for valid, 1 for invalid signatures. No aggregator or validity interval. Only fund missingAccountFunds to that EntryPoint during valid validation, following the reference prefund pattern. EntryPoint enforces sufficiency. Predeposit is the normal path.

- ETH uses execute(recipient, wei, 0x) with positive value. Check low-level call success.
- ERC-20 uses execute(token, 0, abi.encodeCall(IERC20.transfer, (recipient, units))). Require token code, exactly 68 inner bytes, selector 0xa9059cbb, canonical arguments, positive units, successful call and ABI bool true. Reject false, empty and malformed returns. UI supports only the configured DemoToken. Contract checks standard call shape, which cannot establish honesty of an arbitrary target.
- Reject zero recipient/target, unsupported payload, mixed value/data and self-target with InvalidCall(). No arbitrary calls, delegatecall or fallback. Revert TransferFailed() on downstream failure. Emit Executed only after success. No balance inferred from events alone.

### M2 · WalletFactory, DemoToken and EntryPoint

```solidity
constructor(address entryPoint) // WalletFactory
function entryPoint() external view returns (address)
function createAccount(address[] calldata owners, uint256 threshold) external returns (address account)
function getAccountsByOwner(address owner) external view returns (address[] memory)
event AccountCreated(address indexed account, address indexed creator, uint256 threshold)
```

Factory checks the same EntryPoint or reverts InvalidEntryPoint(). Deploy a new account for each call and bubble constructor errors. Index once for every owner, in creation order. Creator is msg.sender, with no implicit privilege. Derive new address from the factory log in the mined receipt. Anyone may list an address, so discovery is not endorsement.

DemoToken constructor(address recipient) mints 1,000,000 × 10^18 units once. Name Demo Token, symbol TKN, decimals 18. OpenZeppelin ERC20 surface, standard Transfer/Approval events and IERC20Errors per IDemoToken. No public mint.

Use only EntryPoint **0.8.0** at `0x4337084D9E255Ff0702461CF8895CE9E3b5Ff108` on chain 31337. The exported reference ABI includes getNonce(address,uint192) → uint256, getUserOpHash(PackedUserOperation) → bytes32, payable depositTo(address), balanceOf(address) → uint256 and handleOps(PackedUserOperation[],address payable). Only bundler sends handleOps in normal use.

## Bytes and transport

All module arithmetic is bigint. JSON is UTF-8. [The vector](proposal.example.json) gives all required fields. Reject unknown, missing, duplicate or wrong-typed keys. Limit input to 64 KiB before parsing. No whitespace normalization of fields.

|Object|Exact shape|
|---|---|
|Proposal|schemaVersion numeric 1, chainId decimal string "31337", entryPoint, userOperation, userOpHash bytes32, signatures array|
|userOperation (Op)|sender address, nonce, callData bytes, callGasLimit, verificationGasLimit, preVerificationGas, maxFeePerGas, maxPriorityFeePerGas|
|signatures element (Approval)|signer address and signature bytes65|

Use EIP-55 addresses, lowercase 0x-prefixed even-length hex bytes and minimal lowercase RPC quantity strings (zero 0x0, no leading zeros). All numeric Op fields are quantities. Nonce fits uint256 and must equal getNonce(sender,0), upper 192 bits zero. Gas and fees are positive, at most 2^120−1 per reference AA94. Tip ≤ fee cap. RPC submission adds one signature bytes field to Op. Omit optional factory, paymaster and authorization fields entirely.

Solidity tuple in ABI order follows. Each pair is two big-endian uint128 words packed into one bytes32 with the first in the high half.

```text
address sender
uint256 nonce
bytes   initCode = 0x
bytes   callData = ABI execute(address,uint256,bytes), selector 0xb61d27f6
bytes32 accountGasLimits = verificationGasLimit || callGasLimit
uint256 preVerificationGas
bytes32 gasFees = maxPriorityFeePerGas || maxFeePerGas
bytes   paymasterAndData = 0x
bytes   signature = 0x for hashing, concatenated approvals for submission
```

1. Read live chain, code, deployment, selected wallet, entryPoint(), owners, threshold and nonce. Reject mismatches. Decode outer and inner calls and re-encode for byte equality before preview. Display actual recipient, asset address, integer units, human amount, wallet, network, nonce and maximum cost. Never sign a display label or imported hash alone.
2. Check both RPC chain IDs and eth_supportedEntryPoints. Estimate with eth_estimateUserOperationGas([opWithDummy,entryPoint]) where the dummy is 65 × M nonzero bytes (0xff). Simulations may exit validation early. Add headroom, especially for full signature recovery. Re-estimate before first signature if limits change. Local initial floors for 2-of-3 are call 100000, verification 200000, pre-verification 100000. Use at least 125% of each estimate rounded up and the corresponding floor, then allow reviewed increases. Recheck full signed operation before submission. Never rewrite a signed limit. Increase and recollect if insufficient. Recalibrate for larger M.
3. No paymaster. Reserve (call + verification + preVerification) × maxFeePerGas wei via depositTo(sender), separate from wallet assets. Check balanceOf(sender) and asset funds. One live proposal per (chain, EntryPoint, sender, nonce) in the UI. Other clients can race. Re-read before signing and sending.
4. Fetch getUserOpHash(packed). It already binds the ERC4337 domain, version 1, chain and verifying contract. The [independent derivation](../scripts/spike.mjs) excludes signature. Compare imported hash exactly. Sign with signer.signMessage(getBytes(hash)) using personal_sign. Solidity digest is MessageHashUtils.toEthSignedMessageHash(hash) over 32 bytes. No text hex signing, second prefix or typed-data wallet prompt.
5. Each approval is r[32] || s[32] || v[1], low-s, v 27 or 28. Recover from the digest, require claimed address equality and current membership. Reject duplicates, invalid components and nonascending imported arrays. Sort new approvals by numeric recovered address ascending. Permit 0…M signatures in files, exactly M in a send. Concatenate without offsets or separators. Any changed signed field invalidates every approval.
6. Send eth_sendUserOperation([opWithSignature,entryPoint]) and compare returned hash. Poll eth_getUserOperationReceipt([hash]). Null means pending. Verify chain receipt, sender, nonce and matching EntryPoint UserOperationEvent(bytes32 indexed userOpHash,address indexed sender,address indexed paymaster,uint256 nonce,bool success,uint256 actualGasCost,uint256 actualGasUsed). Require success, wallet Executed and matching token Transfer for TKN. Scope logs to the individual operation. On failure decode UserOperationRevertReason and account errors if available. A consumed nonce requires a new proposal even if execution reverted. Timeout is unknown and resumable by hash.

## JS boundaries · named exports in src/utils

These are signatures for plain JS. Async functions return promises. No module owns React state except M3. ctx is {provider, bundlerUrl, deployment, wallet} with ethers BrowserProvider and selected wallet address. Op and Proposal use the wire format above. Transfer is {asset: 'ETH'|'TKN', recipient, amount} with amount bigint in base units.

|Owner / file|Exports and results|
|---|---|
|M2 SignatureUtils.js|async signApproval(signer,hash) → Approval. verifyApprovals(hash,approvals,owners,threshold) → validated Approval[] in supplied order. addApproval(proposal,approval,owners,threshold) → new sorted Proposal. encodeSignatures(proposal,owners,threshold) → hex after full validation.|
|M2 UserOperation.js|pack(op,signature='0x') → tuple object. async prepare(ctx,transfer,limits={}) → unsigned Proposal after estimation. limits contains optional bigint overrides by gas/fee field. async inspect(ctx,proposal) → {transfer,owners,threshold,maxCost,deposit}, threshold number, costs bigint. async importProposal(ctx,text) → inspected Proposal. exportProposal(proposal) → JSON string.|
|M2 UserOperation.js|async submit(ctx,proposal) → hash after fresh inspection. async receipt(ctx,hash,nonce?) → null or {status:'success'\|'failed',hash,txHash,actualGasCost,actualGasUsed,reason}, costs bigint, reason string or null. One query per call.|
|M3 EthersUtils.js|async connect() → {provider,signer,address}; selects or adds chain 31337 before eth_requestAccounts, because MetaMask 13 authorizes only networks known at connection. switchConnectedToAnvil() re-requests permission when it had to add the network. contracts(ctx,runner=ctx.provider) → {entryPoint,factory,token,account}. async balances(ctx,address) → {eth,token,deposit} bigint. subscribe(ctx,onChange) → async cleanup, onChange receives {kind,blockNumber}. M3 owns creation, funding, event queries and React lifecycle.|

M2 throws Error with code DOMAIN, INVALID_PROPOSAL, STALE_NONCE, NONCE_AHEAD, INVALID_SIGNATURE, INSUFFICIENT_SIGNATURES, INSUFFICIENT_FUNDS, ESTIMATION, BUNDLER, SUBMISSION_UNKNOWN or RPC and original cause. Preserve user rejection 4001/ACTION_REJECTED. M3 maps these to actionable messages. Decode FailedOp(index,reason), e.g. AA24 invalid signatures, AA25 stale nonce, AA21 prefund shortfall. No silent retries of writes.

## Deployment export

M2 uses contracts/script/Deploy.s.sol for local product deployment. Start clean Anvil, deploy the pinned artifact by CREATE2 as in [local.mjs](../scripts/local.mjs), verify runtime and EntryPoint domain, then deploy Factory, DemoToken and the local ETH/USD reader. Write ignored src/contracts/addresses.json atomically after confirmed broadcast and code checks only. Fields are chainId "31337", entryPoint, factory, demoToken and ethUsdOracle (EIP-55 addresses), and fromBlock (decimal string, first deployment block). A manifest without ethUsdOracle can still be used with USD estimates unavailable. No private material or account list. Validate code, factory.entryPoint(), token metadata and wallet provenance on connection. Clear stale state after a reset.

Run npm run contracts then npm run abi for reviewed interface changes. Commit generated arrays with their sources. npm run check detects drift. The Phase 0 probe never writes product addresses.

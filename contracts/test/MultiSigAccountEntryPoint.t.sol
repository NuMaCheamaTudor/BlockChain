// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Vm} from "forge-std/Test.sol";
import {IEntryPoint} from "@account-abstraction/contracts/interfaces/IEntryPoint.sol";
import {PackedUserOperation} from "@account-abstraction/contracts/interfaces/PackedUserOperation.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {MessageHashUtils} from "@openzeppelin/contracts/utils/cryptography/MessageHashUtils.sol";
import {IMultiSigAccount} from "../src/interfaces/IMultiSigAccount.sol";
import {MultiSigAccount} from "../src/MultiSigAccount.sol";
import {LocalEntryPoint} from "../script/LocalEntryPoint.sol";
import {AccountTestBase} from "./utils/AccountTestBase.sol";
import {MockERC20, FalseReturnToken} from "./utils/Mocks.sol";

/// End-to-end authorization through the real EntryPoint v0.8.0: handleOps, called as a bundler
/// would, is the only path to the account's funds. Rejections assert the exact EntryPoint reason
/// and that no balance or nonce changed. M2 repeats the positive path through the Alto bundler.
contract MultiSigAccountEntryPointTest is AccountTestBase {
    uint256[] internal keys;
    MultiSigAccount internal account;
    MockERC20 internal token;

    function setUp() public override {
        super.setUp();
        keys = ownerKeys(3);
        account = fundedAccount(keys, 2);
        token = new MockERC20();
        token.mint(address(account), 1_000e18);
    }

    struct Snapshot {
        uint256 accountEth;
        uint256 recipientEth;
        uint256 accountTokens;
        uint256 recipientTokens;
        uint256 deposit;
        uint256 nonce;
    }

    function snap() internal view returns (Snapshot memory s) {
        s.accountEth = address(account).balance;
        s.recipientEth = recipient.balance;
        s.accountTokens = token.balanceOf(address(account));
        s.recipientTokens = token.balanceOf(recipient);
        s.deposit = entryPoint.balanceOf(address(account));
        s.nonce = entryPoint.getNonce(address(account), 0);
    }

    function assertUnchanged(Snapshot memory before) internal view {
        Snapshot memory current = snap();
        assertEq(current.accountEth, before.accountEth, "account ETH unchanged");
        assertEq(current.recipientEth, before.recipientEth, "recipient ETH unchanged");
        assertEq(current.accountTokens, before.accountTokens, "account tokens unchanged");
        assertEq(current.recipientTokens, before.recipientTokens, "recipient tokens unchanged");
        assertEq(current.deposit, before.deposit, "gas deposit unchanged");
        assertEq(current.nonce, before.nonce, "nonce not consumed");
    }

    /// Submits and requires the whole bundle to be rejected with `reason`, changing nothing.
    function assertRejected(PackedUserOperation memory op, string memory reason) internal {
        Snapshot memory before = snap();
        expectFailedOp(reason);
        submit(op);
        assertUnchanged(before);
    }

    function submitRecorded(PackedUserOperation memory op) internal returns (OpResult memory result) {
        vm.recordLogs();
        submit(op);
        result = readResult(vm.getRecordedLogs(), address(account));
        assertTrue(result.found, "UserOperationEvent emitted");
    }

    // ------------------------------------------------------------------ T05 success

    function test_T05_TwoDistinctOwnersExecuteEthTransfer() public {
        PackedUserOperation memory op = signedOp(address(account), ethCall(recipient, 1 ether), pick(keys, 0, 1));
        Snapshot memory before = snap();

        OpResult memory result = submitRecorded(op);

        assertTrue(result.success, "inner execution succeeded");
        assertTrue(result.executedEmitted, "Executed emitted");
        assertEq(result.nonce, 0, "nonce in event");
        assertEq(recipient.balance, before.recipientEth + 1 ether, "recipient received 1 ETH");
        assertEq(address(account).balance, before.accountEth - 1 ether, "wallet paid only the transfer");
        assertEq(entryPoint.balanceOf(address(account)), before.deposit - result.actualGasCost, "gas from deposit");
        assertEq(entryPoint.getNonce(address(account), 0), 1, "nonce consumed");
    }

    function test_T05_TwoDistinctOwnersExecuteTokenTransfer() public {
        PackedUserOperation memory op =
            signedOp(address(account), tokenCall(address(token), recipient, 250e18), pick(keys, 1, 2));

        OpResult memory result = submitRecorded(op);

        assertTrue(result.success && result.executedEmitted, "token transfer executed");
        assertEq(token.balanceOf(recipient), 250e18, "recipient received 250 tokens");
        assertEq(token.balanceOf(address(account)), 750e18, "wallet debited");
    }

    function test_T05_AnyPairOfOwnersAndAnySubmitterWork() public {
        uint256[2][3] memory pairs = [[uint256(0), 1], [uint256(0), 2], [uint256(1), 2]];
        for (uint256 i; i < pairs.length; ++i) {
            PackedUserOperation memory op =
                signedOp(address(account), ethCall(recipient, 0.1 ether), pick(keys, pairs[i][0], pairs[i][1]));
            // Authorization does not depend on who submits: here a random outsider bundles it.
            PackedUserOperation[] memory ops = new PackedUserOperation[](1);
            ops[0] = op;
            vm.prank(outsider, outsider);
            entryPoint.handleOps(ops, beneficiary);
        }
        assertEq(recipient.balance, 0.3 ether, "three approved transfers");
        assertEq(entryPoint.getNonce(address(account), 0), 3, "three nonces consumed");
    }

    // ------------------------------------------------------------------ generalization

    function test_General_ThreeOfFiveRequiresThreeApprovals() public {
        uint256[] memory five = ownerKeys(5);
        account = fundedAccount(five, 3);
        uint256[] memory two = pick(five, 1, 4);
        uint256[] memory three = new uint256[](3);
        (three[0], three[1], three[2]) = (five[0], five[2], five[4]);

        assertRejected(signedOp(address(account), ethCall(recipient, 1 ether), two), "AA24 signature error");

        OpResult memory result = submitRecorded(signedOp(address(account), ethCall(recipient, 1 ether), three));
        assertTrue(result.success, "3-of-5 executed");
        assertEq(recipient.balance, 1 ether);
    }

    function test_General_TenOfTenFitsVerificationFloor() public {
        uint256[] memory ten = ownerKeys(10);
        account = fundedAccount(ten, 10);
        OpResult memory result = submitRecorded(signedOp(address(account), ethCall(recipient, 1 ether), ten));
        assertTrue(result.success, "10-of-10 executed within 200,000 verification gas");
    }

    /// Calibration data for M2's gas limits: the account's validation cost grows with M.
    function test_General_ValidationGasByThreshold() public {
        uint256[] memory ten = ownerKeys(10);
        uint256 previous;
        for (uint256 m = 2; m <= 10; m += 4) {
            uint256[] memory signers = new uint256[](m);
            for (uint256 i; i < m; ++i) {
                signers[i] = ten[i];
            }
            account = fundedAccount(signers, m);
            PackedUserOperation memory op = signedOp(address(account), ethCall(recipient, 1), signers);
            bytes32 hash = entryPoint.getUserOpHash(op);
            vm.prank(address(entryPoint));
            uint256 start = gasleft();
            uint256 validation = account.validateUserOp(op, hash, 0);
            uint256 used = start - gasleft();
            assertEq(validation, 0, "valid");
            assertGt(used, previous, "cost grows with M");
            assertLt(used, VERIFICATION_GAS / 2, "well below the verification floor");
            emit log_named_uint(string.concat("validateUserOp gas, M=", vm.toString(m)), used);
            previous = used;
        }
    }

    // ------------------------------------------------------------------ T04 below threshold

    function test_T04_NoSignatureIsRejected() public {
        PackedUserOperation memory op = buildOp(address(account), ethCall(recipient, 1 ether));
        assertRejected(op, "AA24 signature error");
    }

    function test_T04_OneOwnerAloneIsRejected() public {
        for (uint256 i; i < keys.length; ++i) {
            assertRejected(
                signedOp(address(account), ethCall(recipient, 1 ether), one(keys[i])), "AA24 signature error"
            );
            assertRejected(
                signedOp(address(account), tokenCall(address(token), recipient, 250e18), one(keys[i])),
                "AA24 signature error"
            );
        }
    }

    // ------------------------------------------------------------------ T06 duplicate / malformed

    function test_T06_SameApprovalTwiceIsRejected() public {
        PackedUserOperation memory op = buildOp(address(account), ethCall(recipient, 1 ether));
        bytes memory a = approve(keys[0], entryPoint.getUserOpHash(op));
        op.signature = bytes.concat(a, a);
        assertRejected(op, "AA24 signature error");
    }

    function test_T06_SameOwnerSigningTwiceWithDifferentBytesIsRejected() public {
        PackedUserOperation memory op = buildOp(address(account), ethCall(recipient, 1 ether));
        bytes memory a = approve(keys[0], entryPoint.getUserOpHash(op));
        // Same owner, different bytes: the canonical approval and its high-s twin.
        op.signature = bytes.concat(a, highS(a));
        assertRejected(op, "AA24 signature error");
    }

    function test_T06_DescendingOrderIsRejected() public {
        PackedUserOperation memory op = buildOp(address(account), ethCall(recipient, 1 ether));
        bytes32 hash = entryPoint.getUserOpHash(op);
        uint256[] memory sorted = sortByAddress(pick(keys, 0, 1));
        op.signature = bytes.concat(approve(sorted[1], hash), approve(sorted[0], hash));
        assertRejected(op, "AA24 signature error");
    }

    function test_T06_WrongLengthsAreRejected() public {
        PackedUserOperation memory op = signedOp(address(account), ethCall(recipient, 1 ether), keys);
        bytes memory three = op.signature; // 195 bytes: M + 1 valid approvals
        bytes memory two = slice(three, 0, 130);

        op.signature = three;
        assertRejected(op, "AA24 signature error");
        op.signature = slice(three, 0, 129);
        assertRejected(op, "AA24 signature error");
        op.signature = bytes.concat(two, hex"00");
        assertRejected(op, "AA24 signature error");
        op.signature = slice(three, 0, 64);
        assertRejected(op, "AA24 signature error");
    }

    function test_T06_MalformedComponentsAreRejected() public {
        PackedUserOperation memory op = buildOp(address(account), ethCall(recipient, 1 ether));
        bytes32 hash = entryPoint.getUserOpHash(op);
        uint256[] memory sorted = sortByAddress(pick(keys, 0, 1));
        bytes memory first = approve(sorted[0], hash);
        bytes memory second = approve(sorted[1], hash);

        bytes[] memory badSeconds = new bytes[](5);
        badSeconds[0] = new bytes(65); // all zero
        badSeconds[1] = highS(second); // malleable twin, same signer
        badSeconds[2] = withV(second, uint8(second[64]) - 27); // v 0/1
        badSeconds[3] = withV(second, 29);
        badSeconds[4] = bytes.concat(bytes32(uint256(1)), bytes32(SECP256K1_N), bytes1(0x1b)); // s out of range
        for (uint256 i; i < badSeconds.length; ++i) {
            op.signature = bytes.concat(first, badSeconds[i]);
            assertRejected(op, "AA24 signature error");
        }
        // Control: the untouched pair is accepted.
        op.signature = bytes.concat(first, second);
        submit(op);
        assertEq(recipient.balance, 1 ether, "control pair executes");
    }

    /// Random bytes of the right length never count as approvals and never make validation revert.
    function testFuzz_T06_RandomSignatureBytesNeverValidate(
        bytes32 r1,
        bytes32 s1,
        uint8 v1,
        bytes32 r2,
        bytes32 s2,
        uint8 v2
    ) public {
        PackedUserOperation memory op = buildOp(address(account), ethCall(recipient, 1 ether));
        op.signature = abi.encodePacked(r1, s1, v1, r2, s2, v2);
        bytes32 hash = entryPoint.getUserOpHash(op);
        vm.prank(address(entryPoint));
        assertEq(account.validateUserOp(op, hash, 0), 1, "random bytes rejected");
    }

    // ------------------------------------------------------------------ T07 non-owner

    function test_T07_OutsiderCannotSubstituteForAnOwner() public {
        uint256[] memory mixed = new uint256[](2);
        (mixed[0], mixed[1]) = (keys[0], outsiderKey);
        assertRejected(signedOp(address(account), ethCall(recipient, 1 ether), mixed), "AA24 signature error");
    }

    function testFuzz_T07_AnyNonOwnerKeyIsRejected(uint256 key) public {
        key = bound(key, 1, SECP256K1_N - 1);
        vm.assume(!account.isOwner(vm.addr(key)));
        uint256[] memory mixed = new uint256[](2);
        (mixed[0], mixed[1]) = (keys[2], key);
        PackedUserOperation memory op = signedOp(address(account), ethCall(recipient, 1 ether), mixed);
        bytes32 hash = entryPoint.getUserOpHash(op);
        vm.prank(address(entryPoint));
        assertEq(account.validateUserOp(op, hash, 0), 1, "non-owner approval rejected");
    }

    // ------------------------------------------------------------------ T08 mutation after signing

    function test_T08_ChangingAnySignedFieldInvalidatesApprovals() public {
        MockERC20 otherToken = new MockERC20();
        bytes[] memory changedCalls = new bytes[](5);
        changedCalls[0] = ethCall(outsider, 1 ether); // destination
        changedCalls[1] = ethCall(recipient, 2 ether); // amount
        changedCalls[2] = tokenCall(address(token), recipient, 1e18); // asset
        changedCalls[3] = tokenCall(address(otherToken), recipient, 1 ether); // token contract
        changedCalls[4] = bytes.concat(ethCall(recipient, 1 ether), hex"00"); // raw call data
        for (uint256 i; i < changedCalls.length; ++i) {
            PackedUserOperation memory op = signedOp(address(account), ethCall(recipient, 1 ether), pick(keys, 0, 1));
            op.callData = changedCalls[i];
            assertRejected(op, "AA24 signature error");
        }
        for (uint256 field; field < 4; ++field) {
            PackedUserOperation memory op = signedOp(address(account), ethCall(recipient, 1 ether), pick(keys, 0, 1));
            if (field == 0) op.accountGasLimits = packUint128(VERIFICATION_GAS + 1, CALL_GAS);
            if (field == 1) op.accountGasLimits = packUint128(VERIFICATION_GAS, CALL_GAS + 1);
            if (field == 2) op.preVerificationGas = PRE_VERIFICATION_GAS + 1;
            if (field == 3) op.gasFees = packUint128(MAX_PRIORITY_FEE, MAX_FEE + 1);
            assertRejected(op, "AA24 signature error");
        }
        PackedUserOperation memory tip = signedOp(address(account), ethCall(recipient, 1 ether), pick(keys, 0, 1));
        tip.gasFees = packUint128(MAX_PRIORITY_FEE + 1, MAX_FEE);
        assertRejected(tip, "AA24 signature error");
    }

    function test_T08_ChangingNonceIsRejected() public {
        PackedUserOperation memory op = signedOp(address(account), ethCall(recipient, 1 ether), pick(keys, 0, 1));
        op.nonce = 1;
        // Validation fails first (hash changed); the EntryPoint then reports the nonce gap.
        assertRejected(op, "AA25 invalid account nonce");
    }

    // ------------------------------------------------------------------ T09 replay

    function test_T09_ReplayAfterExecutionIsRejected() public {
        PackedUserOperation memory op = signedOp(address(account), ethCall(recipient, 1 ether), pick(keys, 0, 1));
        submit(op);
        assertEq(recipient.balance, 1 ether);

        assertRejected(op, "AA25 invalid account nonce");
        assertEq(recipient.balance, 1 ether, "paid once only");
    }

    function test_T09_SameOperationTwiceInOneBundleExecutesOnce() public {
        PackedUserOperation memory op = signedOp(address(account), ethCall(recipient, 1 ether), pick(keys, 0, 1));
        PackedUserOperation[] memory ops = new PackedUserOperation[](2);
        (ops[0], ops[1]) = (op, op);
        vm.prank(bundler, bundler);
        vm.expectRevert(abi.encodeWithSelector(IEntryPoint.FailedOp.selector, 1, "AA25 invalid account nonce"));
        entryPoint.handleOps(ops, beneficiary);
        assertEq(recipient.balance, 0, "whole bundle reverted");
    }

    // ------------------------------------------------------------------ T10 cross-domain replay

    function test_T10_ApprovalsForAnotherWalletAreRejected() public {
        MultiSigAccount twin = fundedAccount(keys, 2); // same owners, different address
        PackedUserOperation memory forTwin = signedOp(address(twin), ethCall(recipient, 1 ether), pick(keys, 0, 1));

        PackedUserOperation memory op = buildOp(address(account), ethCall(recipient, 1 ether));
        op.signature = forTwin.signature;
        assertRejected(op, "AA24 signature error");
    }

    function test_T10_ApprovalsForAnotherChainAreRejected() public {
        PackedUserOperation memory op = buildOp(address(account), ethCall(recipient, 1 ether));
        uint256 local = block.chainid;
        vm.chainId(11155111); // Sepolia
        bytes32 foreignHash = entryPoint.getUserOpHash(op);
        vm.chainId(local);
        assertTrue(foreignHash != entryPoint.getUserOpHash(op), "chain ID is part of the hash");

        op.signature = approveSorted(pick(keys, 0, 1), foreignHash);
        assertRejected(op, "AA24 signature error");
    }

    function test_T10_ApprovalsForAnotherEntryPointAreRejected() public {
        IEntryPoint other = IEntryPoint(deployEntryPointCopy(bytes32(uint256(1))));
        PackedUserOperation memory op = buildOp(address(account), ethCall(recipient, 1 ether));
        bytes32 foreignHash = other.getUserOpHash(op);
        assertTrue(foreignHash != entryPoint.getUserOpHash(op), "EntryPoint address is part of the hash");

        op.signature = approveSorted(pick(keys, 0, 1), foreignHash);
        assertRejected(op, "AA24 signature error");

        // The account cannot be bound to the copy either.
        vm.expectRevert(IMultiSigAccount.InvalidEntryPoint.selector);
        new MultiSigAccount(addressesOf(keys), 2, address(other));
    }

    function test_T10_NonzeroNonceKeyIsRejectedEvenWhenSigned() public {
        PackedUserOperation memory op = buildOp(address(account), ethCall(recipient, 1 ether));
        op.nonce = entryPoint.getNonce(address(account), 7);
        op.signature = approveSorted(pick(keys, 0, 1), entryPoint.getUserOpHash(op));
        assertRejected(op, "AA24 signature error");
    }

    // ------------------------------------------------------------------ T12 / T17 failed execution

    function test_T12_ApprovedEthTransferAboveBalanceFailsButConsumesNonce() public {
        PackedUserOperation memory op = signedOp(address(account), ethCall(recipient, 11 ether), pick(keys, 0, 1));
        Snapshot memory before = snap();

        OpResult memory result = submitRecorded(op);

        assertFalse(result.success, "UserOperationEvent reports failure");
        assertFalse(result.executedEmitted, "no Executed event");
        assertEq(bytes4(result.revertReason), IMultiSigAccount.TransferFailed.selector, "revert reason decoded");
        assertEq(recipient.balance, before.recipientEth, "nothing transferred");
        assertEq(address(account).balance, before.accountEth, "wallet ETH intact");
        assertEq(entryPoint.getNonce(address(account), 0), before.nonce + 1, "nonce consumed anyway");
        assertEq(entryPoint.balanceOf(address(account)), before.deposit - result.actualGasCost, "gas still charged");
    }

    function test_T12_ApprovedTransferOfFalseReturningTokenIsReportedAsFailure() public {
        FalseReturnToken bad = new FalseReturnToken();
        OpResult memory result =
            submitRecorded(signedOp(address(account), tokenCall(address(bad), recipient, 1), pick(keys, 0, 2)));
        assertFalse(result.success, "false return is a failure");
        assertFalse(result.executedEmitted, "no Executed event");
        assertEq(bytes4(result.revertReason), IMultiSigAccount.TransferFailed.selector);
    }

    function test_T12_ApprovedInvalidShapeFailsInExecution() public {
        bytes memory approveCall = abi.encodeCall(
            MultiSigAccount.execute,
            (address(token), 0, abi.encodeWithSignature("approve(address,uint256)", outsider, 1))
        );
        OpResult memory result = submitRecorded(signedOp(address(account), approveCall, pick(keys, 0, 1)));
        assertFalse(result.success, "unsupported call shape fails even with M approvals");
        assertEq(bytes4(result.revertReason), IMultiSigAccount.InvalidCall.selector);
        assertEq(token.allowance(address(account), outsider), 0, "no allowance created");
    }

    // ------------------------------------------------------------------ T14 gas funding

    function test_T14_WalletWithoutDepositPaysPrefundFromItsBalance() public {
        MultiSigAccount fresh = deployAccount(keys, 2);
        vm.deal(address(fresh), 2 ether);
        account = fresh;
        uint256 required = (VERIFICATION_GAS + CALL_GAS + PRE_VERIFICATION_GAS) * MAX_FEE;

        OpResult memory result = submitRecorded(signedOp(address(fresh), ethCall(recipient, 1 ether), pick(keys, 0, 1)));

        assertTrue(result.success, "executed with prefund taken from wallet ETH");
        assertEq(address(fresh).balance, 1 ether - required, "wallet paid transfer and prefund");
        assertEq(
            entryPoint.balanceOf(address(fresh)), required - result.actualGasCost, "unused prefund kept as deposit"
        );
    }

    function test_T14_WalletWithoutAnyFundsCannotPayPrefund() public {
        MultiSigAccount empty = deployAccount(keys, 2);
        PackedUserOperation memory op = signedOp(address(empty), ethCall(recipient, 1 ether), pick(keys, 0, 1));
        expectFailedOp("AA21 didn't pay prefund");
        submit(op);
        assertEq(entryPoint.getNonce(address(empty), 0), 0, "nonce untouched");
    }

    function test_T14_InvalidOperationDoesNotPayPrefund() public {
        MultiSigAccount fresh = deployAccount(keys, 2);
        vm.deal(address(fresh), 2 ether);
        PackedUserOperation memory op = signedOp(address(fresh), ethCall(recipient, 1 ether), one(keys[0]));
        bytes32 hash = entryPoint.getUserOpHash(op);
        vm.prank(address(entryPoint));
        assertEq(fresh.validateUserOp(op, hash, 1 ether), 1);
        assertEq(address(fresh).balance, 2 ether, "no ETH left the wallet");
        assertEq(entryPoint.balanceOf(address(fresh)), 0, "no deposit created");
    }

    // ------------------------------------------------------------------ JS / Solidity vector

    /// docs/proposal.example.json, produced by the Phase 0 JS harness with ethers and MetaMask's
    /// signing utility. Recreating the probe's account address with this contract shows that
    /// Solidity derives the same hash and digest and accepts the same approval bytes.
    function test_Vector_Phase0ProposalIsAcceptedByMultiSigAccount() public {
        address sender = 0xDc64a140Aa3E981100a9becA4E685f962f0cF6C9;
        address vectorRecipient = 0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc;
        address ownerA = 0x70997970C51812dc3A010C7d01b50e0d17dc79C8; // Anvil test accounts 1-3
        address ownerB = 0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC;
        address ownerC = 0x90F79bf6EB2c4f870365E785982E1f101E93b906;
        assertEq(block.chainid, 31337, "vector chain");

        address[] memory owners = new address[](3);
        (owners[0], owners[1], owners[2]) = (ownerA, ownerB, ownerC);
        deployCodeTo("MultiSigAccount.sol:MultiSigAccount", abi.encode(owners, 2, address(entryPoint)), sender);
        vm.deal(sender, 1 ether);
        entryPoint.depositTo{value: 1 ether}(sender);

        PackedUserOperation memory op;
        op.sender = sender;
        op.nonce = 0;
        op.callData =
            hex"b61d27f60000000000000000000000009965507d1a55bcc2695c58ba16fb37d819b0a4dc000000000000000000000000000000000000000000000000002386f26fc1000000000000000000000000000000000000000000000000000000000000000000600000000000000000000000000000000000000000000000000000000000000000";
        op.accountGasLimits = packUint128(0x30d40, 0x186a0);
        op.preVerificationGas = 0x186a0;
        op.gasFees = packUint128(0x3b9aca00, 0xb2d05e00);

        assertEq(op.callData, ethCall(vectorRecipient, 0.01 ether), "call data is execute(recipient, 0.01 ETH, 0x)");
        bytes32 hash = entryPoint.getUserOpHash(op);
        assertEq(hash, 0xb3612421a4554aedf51be1dad4b01a44e35b43029991b0babbdd2a71b9c28f84, "userOpHash");
        bytes32 digest = MessageHashUtils.toEthSignedMessageHash(hash);
        assertEq(digest, 0x818d38be8f1b0c2fc5bb8c5af48aacb7016ba71ed00cbae982280a4ae8bd561d, "EIP-191 digest");

        bytes memory first =
            hex"25a63738e7efaeb91bb1362887b099786c2deca3b9272d628cc828683ade1bdb61e48f7e4865f323a2114896b68ef0d8dc9674ceaf391c17bf92e271278584731c";
        bytes memory second =
            hex"1f436851b49281cb7eb4a088cac823c2cfeb852aeb748dc2ca0c9e394e21c5766c22b5a22fb30e4c1f138eb4aaf96c8cb8bba1255e18541ae1c490d2381aa04c1b";
        assertEq(ECDSA.recover(digest, first), ownerB, "first approval recovers to its declared signer");
        assertEq(ECDSA.recover(digest, second), ownerA, "second approval recovers to its declared signer");

        op.signature = bytes.concat(first, second);
        submit(op);
        assertEq(vectorRecipient.balance, 0.01 ether, "vector executes on the product account");
        assertEq(entryPoint.getNonce(sender, 0), 1);
    }

    // ------------------------------------------------------------------ helpers

    function slice(bytes memory data, uint256 start, uint256 end) internal pure returns (bytes memory out) {
        out = new bytes(end - start);
        for (uint256 i = start; i < end; ++i) {
            out[i - start] = data[i];
        }
    }

    /// The other valid ECDSA signature for the same key and digest: s' = n - s, v flipped.
    function highS(bytes memory sig) internal pure returns (bytes memory) {
        bytes32 r;
        bytes32 s;
        assembly {
            r := mload(add(sig, 32))
            s := mload(add(sig, 64))
        }
        uint8 v = uint8(sig[64]) == 27 ? 28 : 27;
        return abi.encodePacked(r, bytes32(SECP256K1_N - uint256(s)), v);
    }

    function withV(bytes memory sig, uint8 v) internal pure returns (bytes memory out) {
        out = bytes.concat(sig);
        out[64] = bytes1(v);
    }

    /// A second, independent EntryPoint v0.8.0 at a non-canonical CREATE2 address.
    function deployEntryPointCopy(bytes32 salt) internal returns (address copy) {
        bytes memory initCode = vm.parseJsonBytes(vm.readFile(LocalEntryPoint.ARTIFACT), ".bytecode");
        copy = vm.computeCreate2Address(salt, keccak256(initCode), LocalEntryPoint.CREATE2_DEPLOYER);
        (bool ok,) = LocalEntryPoint.CREATE2_DEPLOYER.call(abi.encodePacked(salt, initCode));
        require(ok && copy.code.length != 0, "copy deployment failed");
    }
}

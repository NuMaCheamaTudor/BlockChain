// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {PackedUserOperation} from "@account-abstraction/contracts/interfaces/PackedUserOperation.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {ReentrancyGuardTransient} from "@openzeppelin/contracts/utils/ReentrancyGuardTransient.sol";
import {IMultiSigAccount} from "../src/interfaces/IMultiSigAccount.sol";
import {MultiSigAccount} from "../src/MultiSigAccount.sol";
import {AccountTestBase} from "./utils/AccountTestBase.sol";
import {MockERC20, ReentrantRecipient, ReentrantToken} from "./utils/Mocks.sol";

/// Adversarial scenarios for the security properties in docs/THREAT_MODEL.md:
/// (1) no unauthorized transfer through the account's execution paths, (2) one execution per
/// nonce, (3) each owner counted at most once. Property (4), binding to operation, wallet, chain
/// and EntryPoint, is covered by T08-T10 in MultiSigAccountEntryPoint.t.sol.
contract SecurityTest is AccountTestBase {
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

    // ------------------------------------------------------------------ T13 hostile recipient

    function test_T13_ReentrantRecipientIsPaidOnceAndGainsNothingElse() public {
        ReentrantRecipient attacker = new ReentrantRecipient(account, entryPoint);
        PackedUserOperation memory op = buildOp(address(account), ethCall(address(attacker), 1 ether));
        op.accountGasLimits = packUint128(VERIFICATION_GAS, 1_000_000); // room for every attempt
        op.signature = approveSorted(pick(keys, 0, 1), entryPoint.getUserOpHash(op));
        attacker.arm(op); // the attacker holds the fully signed operation and replays it
        uint256 walletBefore = address(account).balance;

        vm.recordLogs();
        submit(op);
        OpResult memory result = readResult(vm.getRecordedLogs(), address(account));

        assertTrue(result.success, "the approved payment itself succeeds");
        assertEq(attacker.payments(), 1, "paid exactly once");
        assertEq(address(attacker).balance, 1 ether, "received only the approved amount");
        assertEq(address(account).balance, walletBefore - 1 ether, "wallet lost only the approved amount");
        assertEq(entryPoint.getNonce(address(account), 0), 1, "one nonce consumed");
        assertEq(attacker.executeError(), abi.encodeWithSelector(IMultiSigAccount.OnlyEntryPoint.selector));
        assertEq(attacker.validateError(), abi.encodeWithSelector(IMultiSigAccount.OnlyEntryPoint.selector));
        assertEq(
            attacker.handleOpsError(),
            abi.encodeWithSelector(ReentrancyGuardTransient.ReentrancyGuardReentrantCall.selector),
            "EntryPoint refuses a nested bundle"
        );
    }

    function test_T13_ReentrantTokenCannotDrainEth() public {
        ReentrantToken hostile = new ReentrantToken();
        address thief = makeAddr("thief");
        hostile.setUp(account, thief, 500e18);
        PackedUserOperation memory op = buildOp(address(account), tokenCall(address(hostile), recipient, 100e18));
        op.accountGasLimits = packUint128(VERIFICATION_GAS, 500_000);
        op.signature = approveSorted(pick(keys, 1, 2), entryPoint.getUserOpHash(op));
        uint256 walletEth = address(account).balance;

        submit(op);

        assertEq(thief.balance, 0, "callback could not move ETH");
        assertEq(address(account).balance, walletEth, "wallet ETH intact");
        assertEq(hostile.balanceOf(recipient), 100e18, "approved token transfer still happened");
        assertEq(hostile.executeError(), abi.encodeWithSelector(IMultiSigAccount.OnlyEntryPoint.selector));
    }

    // ------------------------------------------------------------------ property (1): no bypass

    /// Demo scenario 4: one owner tries every route alone and moves nothing.
    function test_SingleOwnerHasNoBypass() public {
        address owner = vm.addr(keys[0]);
        uint256 walletEth = address(account).balance;
        uint256 walletTokens = token.balanceOf(address(account));
        vm.deal(owner, 1 ether);

        vm.startPrank(owner, owner);
        // Direct execution.
        vm.expectRevert(IMultiSigAccount.OnlyEntryPoint.selector);
        account.execute(owner, 1 ether, "");
        // Direct validation, hoping to receive a prefund.
        PackedUserOperation memory op = buildOp(address(account), ethCall(owner, 1 ether));
        vm.expectRevert(IMultiSigAccount.OnlyEntryPoint.selector);
        account.validateUserOp(op, bytes32(0), 1 ether);
        // Arbitrary calls and ETH with data hit no function.
        (bool ok,) = address(account).call(abi.encodeCall(IERC20.transfer, (owner, 1)));
        assertFalse(ok, "account has no token-like entry point");
        (ok,) = address(account).call{value: 1}(abi.encodeWithSignature("withdraw()"));
        assertFalse(ok, "no fallback");
        vm.stopPrank();

        // Through the real EntryPoint with only this owner's approval, for ETH and tokens.
        op.signature = approveSorted(one(keys[0]), entryPoint.getUserOpHash(op));
        expectFailedOp("AA24 signature error");
        submit(op);
        PackedUserOperation memory tokenOp = buildOp(address(account), tokenCall(address(token), owner, 1e18));
        tokenOp.signature = approveSorted(one(keys[0]), entryPoint.getUserOpHash(tokenOp));
        expectFailedOp("AA24 signature error");
        submit(tokenOp);
        // Signing twice does not count twice.
        bytes memory twice = bytes.concat(tokenOp.signature, tokenOp.signature);
        tokenOp.signature = twice;
        expectFailedOp("AA24 signature error");
        submit(tokenOp);

        assertEq(address(account).balance, walletEth, "no ETH moved");
        assertEq(token.balanceOf(address(account)), walletTokens, "no tokens moved");
        assertEq(token.allowance(address(account), owner), 0, "no allowance");
    }

    // ------------------------------------------------------------------ property (3): counted once

    /// Builds a 3-approval signature for a 3-of-5 wallet from any three choices among the five
    /// owners and one outsider, in the order given (possibly repeated or unsorted). The account must
    /// accept exactly when the three signers are distinct owners in strictly ascending order.
    function testFuzz_EachOwnerCountsAtMostOnce(uint8 x, uint8 y, uint8 z) public {
        uint256[] memory candidates = new uint256[](6);
        uint256[] memory five = ownerKeys(5);
        for (uint256 i; i < 5; ++i) {
            candidates[i] = five[i];
        }
        candidates[5] = outsiderKey;
        MultiSigAccount wallet = fundedAccount(five, 3);

        uint256[3] memory chosen = [candidates[x % 6], candidates[y % 6], candidates[z % 6]];
        PackedUserOperation memory op = buildOp(address(wallet), ethCall(recipient, 1 ether));
        bytes32 hash = entryPoint.getUserOpHash(op);
        op.signature = bytes.concat(approve(chosen[0], hash), approve(chosen[1], hash), approve(chosen[2], hash));

        address a = vm.addr(chosen[0]);
        address b = vm.addr(chosen[1]);
        address c = vm.addr(chosen[2]);
        bool expected = a < b && b < c && wallet.isOwner(a) && wallet.isOwner(b) && wallet.isOwner(c);

        vm.prank(address(entryPoint));
        uint256 validation = wallet.validateUserOp(op, hash, 0);
        assertEq(validation, expected ? 0 : 1, "accepts only distinct ascending owners");
    }

    // ------------------------------------------------------------------ property (2): once per nonce

    function test_NonceExecutesOnceEvenWithFreshApprovals() public {
        PackedUserOperation memory op = signedOp(address(account), ethCall(recipient, 1 ether), pick(keys, 0, 1));
        submit(op);
        // A different pair re-approves the same, now consumed, nonce.
        op.signature = approveSorted(pick(keys, 1, 2), entryPoint.getUserOpHash(op));
        expectFailedOp("AA25 invalid account nonce");
        submit(op);
        assertEq(recipient.balance, 1 ether, "executed once");
    }
}

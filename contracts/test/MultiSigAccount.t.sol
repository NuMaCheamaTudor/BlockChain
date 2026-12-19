// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {PackedUserOperation} from "@account-abstraction/contracts/interfaces/PackedUserOperation.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IMultiSigAccount} from "../src/interfaces/IMultiSigAccount.sol";
import {MultiSigAccount} from "../src/MultiSigAccount.sol";
import {AccountTestBase} from "./utils/AccountTestBase.sol";
import {
    MockERC20,
    FalseReturnToken,
    NoReturnToken,
    NonBoolReturnToken,
    LongReturnToken,
    RevertingRecipient
} from "./utils/Mocks.sol";

/// Unit tests of the account in isolation: deployment policy, deposits, access control, the
/// two supported execution shapes and the validation return values. The EntryPoint is real, but
/// is impersonated with vm.prank where a test targets one function directly. End-to-end
/// behaviour through handleOps is in MultiSigAccountEntryPoint.t.sol.
contract MultiSigAccountTest is AccountTestBase {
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

    function list(address a, address b, address c) internal pure returns (address[] memory out) {
        out = new address[](3);
        (out[0], out[1], out[2]) = (a, b, c);
    }

    /// Computes the hash first: vm.prank applies to the next external call only.
    function validateAsEntryPoint(PackedUserOperation memory op) internal returns (uint256) {
        bytes32 hash = entryPoint.getUserOpHash(op);
        vm.prank(address(entryPoint));
        return account.validateUserOp(op, hash, 0);
    }

    // ------------------------------------------------------------------ T01 creation

    function test_T01_Constructor_StoresPolicyInInputOrder() public view {
        address[] memory expected = addressesOf(keys);
        assertEq(account.getOwners(), expected, "owners kept in input order");
        assertEq(account.threshold(), 2, "threshold");
        assertEq(account.entryPoint(), address(entryPoint), "entryPoint");
        for (uint256 i; i < expected.length; ++i) {
            assertTrue(account.isOwner(expected[i]), "every owner is a member");
        }
        assertFalse(account.isOwner(outsider), "outsider is not a member");
        assertFalse(account.isOwner(address(0)), "zero address is not a member");
        assertFalse(account.isOwner(address(this)), "deployer gains no membership");
    }

    function test_T01_Constructor_AcceptsBoundaryPolicies() public {
        uint256[] memory ten = ownerKeys(10);
        assertEq(deployAccount(pick(ten, 0, 1), 2).threshold(), 2, "2-of-2");
        assertEq(deployAccount(ten, 10).getOwners().length, 10, "10-of-10 at the owner cap");
        MultiSigAccount threeOfFive = deployAccount(ownerKeys(5), 3);
        assertEq(threeOfFive.threshold(), 3, "3-of-5");
        assertEq(threeOfFive.getOwners().length, 5, "3-of-5 owners");
    }

    // ------------------------------------------------------------------ T02 invalid policy

    function test_T02_Constructor_RejectsThresholdBelowTwo() public {
        address[] memory owners = addressesOf(keys);
        vm.expectRevert(abi.encodeWithSelector(IMultiSigAccount.InvalidPolicy.selector, 0, 3));
        new MultiSigAccount(owners, 0, address(entryPoint));
        vm.expectRevert(abi.encodeWithSelector(IMultiSigAccount.InvalidPolicy.selector, 1, 3));
        new MultiSigAccount(owners, 1, address(entryPoint));
    }

    function test_T02_Constructor_RejectsThresholdAboveOwnerCount() public {
        vm.expectRevert(abi.encodeWithSelector(IMultiSigAccount.InvalidPolicy.selector, 4, 3));
        new MultiSigAccount(addressesOf(keys), 4, address(entryPoint));
    }

    function test_T02_Constructor_RejectsEmptyOwnerList() public {
        vm.expectRevert(abi.encodeWithSelector(IMultiSigAccount.InvalidPolicy.selector, 2, 0));
        new MultiSigAccount(new address[](0), 2, address(entryPoint));
    }

    function test_T02_Constructor_RejectsMoreThanTenOwners() public {
        vm.expectRevert(abi.encodeWithSelector(IMultiSigAccount.InvalidPolicy.selector, 2, 11));
        new MultiSigAccount(addressesOf(ownerKeys(11)), 2, address(entryPoint));
    }

    function test_T02_Constructor_RejectsZeroOwner() public {
        address[] memory owners = list(vm.addr(keys[0]), address(0), vm.addr(keys[2]));
        vm.expectRevert(abi.encodeWithSelector(IMultiSigAccount.InvalidOwner.selector, address(0)));
        new MultiSigAccount(owners, 2, address(entryPoint));
    }

    function test_T02_Constructor_RejectsDuplicateOwner() public {
        address a = vm.addr(keys[0]);
        address b = vm.addr(keys[1]);
        vm.expectRevert(abi.encodeWithSelector(IMultiSigAccount.InvalidOwner.selector, a));
        new MultiSigAccount(list(a, a, b), 2, address(entryPoint));
        vm.expectRevert(abi.encodeWithSelector(IMultiSigAccount.InvalidOwner.selector, a));
        new MultiSigAccount(list(a, b, a), 2, address(entryPoint));
    }

    function test_T02_Constructor_RejectsWrongEntryPoint() public {
        address[] memory owners = addressesOf(keys);
        vm.expectRevert(IMultiSigAccount.InvalidEntryPoint.selector);
        new MultiSigAccount(owners, 2, address(0));
        // Has code, but is not the canonical v0.8.0 EntryPoint.
        vm.expectRevert(IMultiSigAccount.InvalidEntryPoint.selector);
        new MultiSigAccount(owners, 2, address(token));
        // An EOA has no code.
        vm.expectRevert(IMultiSigAccount.InvalidEntryPoint.selector);
        new MultiSigAccount(owners, 2, outsider);
    }

    function test_T02_Constructor_RejectsCanonicalAddressWithoutCode() public {
        address[] memory owners = addressesOf(keys);
        vm.etch(address(entryPoint), "");
        vm.expectRevert(IMultiSigAccount.InvalidEntryPoint.selector);
        new MultiSigAccount(owners, 2, address(entryPoint));
    }

    /// Bounded property check of the policy rule over every count 0..12 and threshold 0..12.
    function testFuzz_T02_Constructor_PolicyBounds(uint8 rawCount, uint8 rawThreshold) public {
        uint256 count = bound(rawCount, 0, 12);
        uint256 threshold = bound(rawThreshold, 0, 12);
        address[] memory owners = addressesOf(ownerKeys(count));
        bool valid = threshold >= 2 && threshold <= count && count <= 10;
        if (!valid) {
            vm.expectRevert(abi.encodeWithSelector(IMultiSigAccount.InvalidPolicy.selector, threshold, count));
        }
        MultiSigAccount created = new MultiSigAccount(owners, threshold, address(entryPoint));
        if (valid) {
            assertEq(created.threshold(), threshold, "valid policy stored");
        }
    }

    // ------------------------------------------------------------------ T03 deposits

    function test_T03_Receive_AcceptsEthAndEmitsReceived() public {
        uint256 before = address(account).balance;
        vm.deal(outsider, 1 ether);
        vm.expectEmit(true, false, false, true, address(account));
        emit IMultiSigAccount.Received(outsider, 0.4 ether);
        vm.prank(outsider);
        (bool ok,) = address(account).call{value: 0.4 ether}("");
        assertTrue(ok, "plain ETH accepted");
        assertEq(address(account).balance, before + 0.4 ether, "balance credited");
    }

    function test_T03_Erc20Deposit_CreditsAccount() public {
        token.mint(outsider, 250e18);
        vm.prank(outsider);
        assertTrue(token.transfer(address(account), 250e18));
        assertEq(token.balanceOf(address(account)), 1_250e18, "token balance credited");
    }

    function test_T03_UnknownSelectorsAndEthWithDataRevert() public {
        vm.deal(outsider, 1 ether);
        vm.startPrank(outsider);
        (bool ok,) = address(account).call(abi.encodeWithSignature("addOwner(address)", outsider));
        assertFalse(ok, "no administration entry point");
        (ok,) = address(account).call{value: 1}(hex"deadbeef");
        assertFalse(ok, "no fallback for ETH with data");
        vm.stopPrank();
    }

    // ------------------------------------------------------------------ T11 access control

    function test_T11_Execute_RevertsForOwnerOutsiderAndBundler() public {
        address[3] memory callers = [vm.addr(keys[0]), outsider, bundler];
        for (uint256 i; i < callers.length; ++i) {
            vm.prank(callers[i]);
            vm.expectRevert(IMultiSigAccount.OnlyEntryPoint.selector);
            account.execute(recipient, 1 ether, "");
        }
        assertEq(recipient.balance, 0, "nothing moved");
    }

    function test_T11_ValidateUserOp_RevertsForOwnerEvenWithValidApprovals() public {
        PackedUserOperation memory op = signedOp(address(account), ethCall(recipient, 1 ether), pick(keys, 0, 1));
        bytes32 hash = entryPoint.getUserOpHash(op);
        uint256 balanceBefore = address(account).balance;
        vm.prank(vm.addr(keys[0]));
        vm.expectRevert(IMultiSigAccount.OnlyEntryPoint.selector);
        account.validateUserOp(op, hash, 1 ether);
        assertEq(address(account).balance, balanceBefore, "no prefund paid to the caller");
    }

    // ------------------------------------------------------------------ execute: ETH

    function test_Execute_SendsEthAndEmitsExecuted() public {
        vm.expectEmit(true, false, false, true, address(account));
        emit IMultiSigAccount.Executed(recipient, 1 ether, "");
        vm.prank(address(entryPoint));
        account.execute(recipient, 1 ether, "");
        assertEq(recipient.balance, 1 ether, "recipient paid");
        assertEq(address(account).balance, 9 ether, "account debited");
    }

    function test_Execute_RejectsZeroValueEth() public {
        vm.prank(address(entryPoint));
        vm.expectRevert(IMultiSigAccount.InvalidCall.selector);
        account.execute(recipient, 0, "");
    }

    function test_Execute_RejectsZeroAndSelfTarget() public {
        vm.startPrank(address(entryPoint));
        vm.expectRevert(IMultiSigAccount.InvalidCall.selector);
        account.execute(address(0), 1 ether, "");
        vm.expectRevert(IMultiSigAccount.InvalidCall.selector);
        account.execute(address(account), 1 ether, "");
        vm.expectRevert(IMultiSigAccount.InvalidCall.selector);
        account.execute(address(account), 0, abi.encodeCall(IERC20.transfer, (recipient, 1)));
        vm.stopPrank();
    }

    // ------------------------------------------------------------------ execute: ERC-20

    function test_Execute_TransfersTokenAndEmitsExecuted() public {
        bytes memory data = abi.encodeCall(IERC20.transfer, (recipient, 250e18));
        vm.expectEmit(true, true, false, true, address(token));
        emit IERC20.Transfer(address(account), recipient, 250e18);
        vm.expectEmit(true, false, false, true, address(account));
        emit IMultiSigAccount.Executed(address(token), 0, data);
        vm.prank(address(entryPoint));
        account.execute(address(token), 0, data);
        assertEq(token.balanceOf(recipient), 250e18, "recipient credited");
        assertEq(token.balanceOf(address(account)), 750e18, "account debited");
    }

    function test_Execute_RejectsMixedValueAndData() public {
        vm.prank(address(entryPoint));
        vm.expectRevert(IMultiSigAccount.InvalidCall.selector);
        account.execute(address(token), 1, abi.encodeCall(IERC20.transfer, (recipient, 1)));
    }

    function test_Execute_RejectsOtherSelectors() public {
        vm.startPrank(address(entryPoint));
        // approve would create an allowance path around the threshold.
        vm.expectRevert(IMultiSigAccount.InvalidCall.selector);
        account.execute(address(token), 0, abi.encodeCall(IERC20.approve, (recipient, 1)));
        vm.expectRevert(IMultiSigAccount.InvalidCall.selector);
        account.execute(address(token), 0, abi.encodeCall(IERC20.transferFrom, (address(account), recipient, 1)));
        vm.stopPrank();
    }

    function test_Execute_RejectsNonCanonicalTransferEncoding() public {
        bytes memory valid = abi.encodeCall(IERC20.transfer, (recipient, 1));
        bytes[] memory invalid = new bytes[](6);
        invalid[0] = bytes.concat(valid, hex"00"); // 69 bytes
        invalid[1] = abi.encodePacked(IERC20.transfer.selector, bytes32(uint256(uint160(recipient)))); // 36 bytes
        invalid[2] =
            abi.encodePacked(IERC20.transfer.selector, bytes32(uint256(1) << 160 | uint160(recipient)), uint256(1)); // dirty upper address bits
        invalid[3] = abi.encodeCall(IERC20.transfer, (address(0), 1)); // zero recipient
        invalid[4] = abi.encodeCall(IERC20.transfer, (recipient, 0)); // zero units
        invalid[5] = hex"a9059c"; // shorter than a selector
        vm.startPrank(address(entryPoint));
        for (uint256 i; i < invalid.length; ++i) {
            vm.expectRevert(IMultiSigAccount.InvalidCall.selector);
            account.execute(address(token), 0, invalid[i]);
        }
        vm.stopPrank();
        assertEq(token.balanceOf(recipient), 0, "nothing moved");
    }

    function test_Execute_RejectsTokenTargetWithoutCode() public {
        vm.prank(address(entryPoint));
        vm.expectRevert(IMultiSigAccount.InvalidCall.selector);
        account.execute(outsider, 0, abi.encodeCall(IERC20.transfer, (recipient, 1)));
    }

    // ------------------------------------------------------------------ T12 failed transfers

    function test_T12_Execute_EthAboveBalanceFails() public {
        vm.prank(address(entryPoint));
        vm.expectRevert(IMultiSigAccount.TransferFailed.selector);
        account.execute(recipient, 11 ether, "");
    }

    function test_T12_Execute_EthToRefusingRecipientFails() public {
        RevertingRecipient refuser = new RevertingRecipient();
        vm.prank(address(entryPoint));
        vm.expectRevert(IMultiSigAccount.TransferFailed.selector);
        account.execute(address(refuser), 1 ether, "");
        assertEq(address(account).balance, 10 ether, "balance unchanged");
    }

    function test_T12_Execute_TokenAboveBalanceFails() public {
        vm.prank(address(entryPoint));
        vm.expectRevert(IMultiSigAccount.TransferFailed.selector);
        account.execute(address(token), 0, abi.encodeCall(IERC20.transfer, (recipient, 1_001e18)));
    }

    function test_T12_Execute_TokenReturningFalseFails() public {
        _expectTokenFailure(address(new FalseReturnToken()));
    }

    function test_T12_Execute_TokenReturningNothingFails() public {
        _expectTokenFailure(address(new NoReturnToken()));
    }

    function test_T12_Execute_TokenReturningNonBoolFails() public {
        _expectTokenFailure(address(new NonBoolReturnToken()));
    }

    function test_T12_Execute_TokenReturningExtraDataFails() public {
        _expectTokenFailure(address(new LongReturnToken()));
    }

    function _expectTokenFailure(address badToken) internal {
        vm.recordLogs();
        vm.prank(address(entryPoint));
        vm.expectRevert(IMultiSigAccount.TransferFailed.selector);
        account.execute(badToken, 0, abi.encodeCall(IERC20.transfer, (recipient, 1)));
        assertEq(vm.getRecordedLogs().length, 0, "no Executed event on failure");
    }

    // ------------------------------------------------------------------ validation return values

    function test_ValidateUserOp_ReturnsZeroForThresholdApprovals() public {
        PackedUserOperation memory op = signedOp(address(account), ethCall(recipient, 1 ether), pick(keys, 0, 2));
        assertEq(validateAsEntryPoint(op), 0, "valid");
    }

    function test_ValidateUserOp_ReturnsOneInsteadOfReverting() public {
        PackedUserOperation memory op = signedOp(address(account), ethCall(recipient, 1 ether), one(keys[0]));
        assertEq(validateAsEntryPoint(op), 1, "invalid signals failure");
    }

    function test_ValidateUserOp_RejectsOperationForAnotherSender() public {
        MultiSigAccount twin = fundedAccount(keys, 2);
        PackedUserOperation memory op = signedOp(address(twin), ethCall(recipient, 1 ether), pick(keys, 0, 1));
        assertEq(validateAsEntryPoint(op), 1, "sender must be this account");
    }

    function test_ValidateUserOp_RejectsNonzeroNonceKey() public {
        PackedUserOperation memory op = buildOp(address(account), ethCall(recipient, 1 ether));
        op.nonce = entryPoint.getNonce(address(account), 1); // key 1, sequence 0
        op.signature = approveSorted(pick(keys, 0, 1), entryPoint.getUserOpHash(op));
        assertEq(validateAsEntryPoint(op), 1, "only nonce key 0");
    }

    function test_ValidateUserOp_RejectsCallDataOtherThanExecute() public {
        bytes[] memory calls = new bytes[](3);
        calls[0] = "";
        calls[1] = hex"b61d27";
        calls[2] = abi.encodeCall(MultiSigAccount.getOwners, ());
        for (uint256 i; i < calls.length; ++i) {
            PackedUserOperation memory op = signedOp(address(account), calls[i], pick(keys, 0, 1));
            assertEq(validateAsEntryPoint(op), 1, "only execute is approvable");
        }
    }

    // ------------------------------------------------------------------ T14 prefund

    function test_T14_ValidateUserOp_PaysMissingFundsToEntryPointOnlyWhenValid() public {
        PackedUserOperation memory op = signedOp(address(account), ethCall(recipient, 1 ether), pick(keys, 1, 2));
        bytes32 hash = entryPoint.getUserOpHash(op);
        uint256 depositBefore = entryPoint.balanceOf(address(account));

        bytes memory valid = op.signature;
        op.signature = approve(keys[1], hash); // one approval only
        vm.prank(address(entryPoint));
        assertEq(account.validateUserOp(op, hash, 0.5 ether), 1);
        assertEq(address(account).balance, 10 ether, "invalid operation pays nothing");

        op.signature = valid;
        vm.prank(address(entryPoint));
        assertEq(account.validateUserOp(op, hash, 0.5 ether), 0);
        assertEq(address(account).balance, 9.5 ether, "valid operation pays exactly the missing funds");
        assertEq(entryPoint.balanceOf(address(account)), depositBefore + 0.5 ether, "credited as deposit");
    }

    function test_T14_ValidateUserOp_NoPaymentWhenNothingMissing() public {
        PackedUserOperation memory op = signedOp(address(account), ethCall(recipient, 1 ether), pick(keys, 0, 1));
        validateAsEntryPoint(op);
        assertEq(address(account).balance, 10 ether, "balance untouched");
    }
}

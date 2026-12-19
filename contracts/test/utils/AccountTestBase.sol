// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test, Vm} from "forge-std/Test.sol";
import {IEntryPoint} from "@account-abstraction/contracts/interfaces/IEntryPoint.sol";
import {PackedUserOperation} from "@account-abstraction/contracts/interfaces/PackedUserOperation.sol";
import {MessageHashUtils} from "@openzeppelin/contracts/utils/cryptography/MessageHashUtils.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {MultiSigAccount} from "../../src/MultiSigAccount.sol";
import {IMultiSigAccount} from "../../src/interfaces/IMultiSigAccount.sol";
import {LocalEntryPoint} from "../../script/LocalEntryPoint.sol";

/// Shared fixtures for account tests. Every test runs against the real, published EntryPoint
/// v0.8.0 placed at its canonical address, never a mock. Keys are deterministic test keys
/// derived by forge-std from labels. They hold no real value.
abstract contract AccountTestBase is Test {
    // Local floors from docs/INTERFACES.md for 2-of-3. Larger M gets more verification gas.
    uint256 internal constant CALL_GAS = 100_000;
    uint256 internal constant VERIFICATION_GAS = 200_000;
    uint256 internal constant PRE_VERIFICATION_GAS = 100_000;
    uint256 internal constant MAX_FEE = 3 gwei;
    uint256 internal constant MAX_PRIORITY_FEE = 1 gwei;
    /// secp256k1 group order, used to build the malleable high-s twin of a signature.
    uint256 internal constant SECP256K1_N = 0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141;

    IEntryPoint internal entryPoint;
    address internal bundler = makeAddr("bundler");
    address payable internal beneficiary = payable(makeAddr("beneficiary"));
    address internal recipient = makeAddr("recipient");
    address internal outsider;
    uint256 internal outsiderKey;

    function setUp() public virtual {
        entryPoint = IEntryPoint(LocalEntryPoint.deploy(vm));
        (outsider, outsiderKey) = makeAddrAndKey("outsider");
    }

    // ---------------------------------------------------------------- accounts

    /// Deterministic owner keys "owner0", "owner1", ... in label order (not address order).
    function ownerKeys(uint256 count) internal returns (uint256[] memory keys) {
        keys = new uint256[](count);
        for (uint256 i; i < count; ++i) {
            (, keys[i]) = makeAddrAndKey(string.concat("owner", vm.toString(i)));
        }
    }

    function addressesOf(uint256[] memory keys) internal pure returns (address[] memory list) {
        list = new address[](keys.length);
        for (uint256 i; i < keys.length; ++i) {
            list[i] = vm.addr(keys[i]);
        }
    }

    function deployAccount(uint256[] memory keys, uint256 threshold) internal returns (MultiSigAccount) {
        return new MultiSigAccount(addressesOf(keys), threshold, address(entryPoint));
    }

    /// Wallet with ETH for transfers and an EntryPoint deposit for gas, the normal v1 path.
    function fundedAccount(uint256[] memory keys, uint256 threshold) internal returns (MultiSigAccount account) {
        account = deployAccount(keys, threshold);
        vm.deal(address(account), 10 ether);
        entryPoint.depositTo{value: 1 ether}(address(account));
    }

    // ---------------------------------------------------------------- operations

    function ethCall(address to, uint256 amount) internal pure returns (bytes memory) {
        return abi.encodeCall(MultiSigAccount.execute, (to, amount, ""));
    }

    function tokenCall(address token, address to, uint256 units) internal pure returns (bytes memory) {
        return abi.encodeCall(MultiSigAccount.execute, (token, 0, abi.encodeCall(IERC20.transfer, (to, units))));
    }

    /// Unsigned operation with the next key-0 nonce and the local gas floors.
    function buildOp(address sender, bytes memory callData) internal view returns (PackedUserOperation memory op) {
        op.sender = sender;
        op.nonce = entryPoint.getNonce(sender, 0);
        op.callData = callData;
        op.accountGasLimits = packUint128(VERIFICATION_GAS, CALL_GAS);
        op.preVerificationGas = PRE_VERIFICATION_GAS;
        op.gasFees = packUint128(MAX_PRIORITY_FEE, MAX_FEE);
    }

    /// First value in the high 128 bits, as in the v0.8 packed fields.
    function packUint128(uint256 high, uint256 low) internal pure returns (bytes32) {
        return bytes32((high << 128) | low);
    }

    // ---------------------------------------------------------------- approvals

    /// One 65-byte approval r || s || v over the EIP-191 digest, like signMessage(getBytes(hash)).
    function approve(uint256 key, bytes32 userOpHash) internal pure returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, MessageHashUtils.toEthSignedMessageHash(userOpHash));
        return abi.encodePacked(r, s, v);
    }

    /// Approvals of `keys` concatenated in strictly ascending signer address order (the v1 format).
    function approveSorted(uint256[] memory keys, bytes32 userOpHash) internal pure returns (bytes memory sig) {
        uint256[] memory sorted = sortByAddress(keys);
        for (uint256 i; i < sorted.length; ++i) {
            sig = bytes.concat(sig, approve(sorted[i], userOpHash));
        }
    }

    function sortByAddress(uint256[] memory keys) internal pure returns (uint256[] memory sorted) {
        sorted = new uint256[](keys.length);
        for (uint256 i; i < keys.length; ++i) {
            sorted[i] = keys[i];
        }
        for (uint256 i = 1; i < sorted.length; ++i) {
            uint256 key = sorted[i];
            uint256 j = i;
            while (j > 0 && vm.addr(sorted[j - 1]) > vm.addr(key)) {
                sorted[j] = sorted[j - 1];
                --j;
            }
            sorted[j] = key;
        }
    }

    function pick(uint256[] memory keys, uint256 a, uint256 b) internal pure returns (uint256[] memory out) {
        out = new uint256[](2);
        (out[0], out[1]) = (keys[a], keys[b]);
    }

    function one(uint256 key) internal pure returns (uint256[] memory out) {
        out = new uint256[](1);
        out[0] = key;
    }

    /// Builds and signs with `signers`, sorted. Signatures cover the real EntryPoint hash.
    function signedOp(address sender, bytes memory callData, uint256[] memory signers)
        internal
        view
        returns (PackedUserOperation memory op)
    {
        op = buildOp(sender, callData);
        op.signature = approveSorted(signers, entryPoint.getUserOpHash(op));
    }

    // ---------------------------------------------------------------- submission

    /// Submits one operation as an EOA bundler would, through EntryPoint.handleOps.
    function submit(PackedUserOperation memory op) internal {
        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = op;
        vm.prank(bundler, bundler);
        entryPoint.handleOps(ops, beneficiary);
    }

    function expectFailedOp(string memory reason) internal {
        vm.expectRevert(abi.encodeWithSelector(IEntryPoint.FailedOp.selector, 0, reason));
    }

    struct OpResult {
        bool found;
        bool success;
        uint256 nonce;
        uint256 actualGasCost;
        uint256 actualGasUsed;
        bool executedEmitted;
        bytes revertReason;
    }

    /// Reads the EntryPoint's per-operation outcome from recorded logs. A mined handleOps does not
    /// imply success of the inner call, so tests must check this event, as the UI must.
    function readResult(Vm.Log[] memory logs, address account) internal view returns (OpResult memory r) {
        for (uint256 i; i < logs.length; ++i) {
            Vm.Log memory log = logs[i];
            if (log.emitter == address(entryPoint) && log.topics[0] == IEntryPoint.UserOperationEvent.selector) {
                require(address(uint160(uint256(log.topics[2]))) == account, "event for another sender");
                (r.nonce, r.success, r.actualGasCost, r.actualGasUsed) =
                    abi.decode(log.data, (uint256, bool, uint256, uint256));
                r.found = true;
            } else if (
                log.emitter == address(entryPoint) && log.topics[0] == IEntryPoint.UserOperationRevertReason.selector
            ) {
                (, r.revertReason) = abi.decode(log.data, (uint256, bytes));
            } else if (log.emitter == account && log.topics[0] == IMultiSigAccount.Executed.selector) {
                r.executedEmitted = true;
            }
        }
    }
}

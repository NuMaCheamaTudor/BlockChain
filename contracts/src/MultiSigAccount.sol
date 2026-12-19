// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IMultiSigAccount} from "./interfaces/IMultiSigAccount.sol";
import {PackedUserOperation} from "@account-abstraction/contracts/interfaces/PackedUserOperation.sol";
import {SIG_VALIDATION_FAILED, SIG_VALIDATION_SUCCESS} from "@account-abstraction/contracts/core/Helpers.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {MessageHashUtils} from "@openzeppelin/contracts/utils/cryptography/MessageHashUtils.sol";

/// @title M-of-N multi-signature smart account for ERC-4337 EntryPoint v0.8.0
/// @notice Holds ETH and ERC-20 tokens. Funds move only through `execute`, which only the
/// EntryPoint may call, and the EntryPoint calls it only after `validateUserOp` accepted at
/// least `threshold` distinct owner approvals over the UserOperation hash.
/// @dev Owners and threshold are fixed at deployment (no administration path). Frozen interface:
/// docs/INTERFACES.md v1. Design notes: docs/ACCOUNT_DESIGN.md.
contract MultiSigAccount is IMultiSigAccount {
    /// Canonical CREATE2 address of the published EntryPoint v0.8.0, identical on every chain.
    address private constant ENTRY_POINT_V08 = 0x4337084D9E255Ff0702461CF8895CE9E3b5Ff108;
    /// A multisig needs at least two approvals. One would be an ordinary single-key wallet.
    uint256 private constant MIN_THRESHOLD = 2;
    /// Team cap that bounds the validation loop and the proposal file size.
    uint256 private constant MAX_OWNERS = 10;
    /// One approval is r (32 bytes) || s (32 bytes) || v (1 byte).
    uint256 private constant SIGNATURE_LENGTH = 65;
    /// transfer(address,uint256) call data: 4-byte selector and two 32-byte ABI words.
    uint256 private constant TRANSFER_CALL_LENGTH = 68;

    /// The only contract allowed to call `validateUserOp` and `execute`.
    address public immutable entryPoint;
    /// Number of distinct owner approvals required by every UserOperation.
    uint256 public immutable threshold;

    /// Owners in deployment input order, for enumeration (SC-01: address array).
    address[] private owners;
    /// O(1) membership check used during signature validation (SC-01: mapping).
    mapping(address owner => bool) private ownerSet;

    /// SC-03: the single access-control rule of the account.
    modifier onlyEntryPoint() {
        if (msg.sender != entryPoint) revert OnlyEntryPoint();
        _;
    }

    /// @param owners_ Unique, nonzero signer addresses. Their order is preserved.
    /// @param threshold_ Required approvals, 2 <= threshold_ <= owners_.length <= 10.
    /// @param entryPoint_ Must be the deployed EntryPoint v0.8.0 at its canonical address.
    constructor(address[] memory owners_, uint256 threshold_, address entryPoint_) {
        if (entryPoint_ != ENTRY_POINT_V08 || entryPoint_.code.length == 0) revert InvalidEntryPoint();
        uint256 count = owners_.length;
        // Checked before the loop so its length is bounded by MAX_OWNERS.
        if (threshold_ < MIN_THRESHOLD || threshold_ > count || count > MAX_OWNERS) {
            revert InvalidPolicy(threshold_, count);
        }
        for (uint256 i; i < count; ++i) {
            address owner = owners_[i];
            if (owner == address(0) || ownerSet[owner]) revert InvalidOwner(owner);
            ownerSet[owner] = true;
        }
        owners = owners_;
        threshold = threshold_;
        entryPoint = entryPoint_;
    }

    /// SC-05: plain ETH deposits. Calls with data match no function and revert (no fallback).
    receive() external payable {
        emit Received(msg.sender, msg.value);
    }

    /// @inheritdoc IMultiSigAccount
    function getOwners() external view returns (address[] memory) {
        return owners;
    }

    /// @notice ERC-4337 validation. Returns 0 if the operation carries `threshold` valid, distinct
    /// owner approvals in strictly increasing signer order, and 1 otherwise. Never reverts on a bad
    /// signature, as ERC-4337 requires for simulation.
    /// @dev `userOpHash` comes from the EntryPoint (getUserOpHash), which binds chain ID, EntryPoint,
    /// sender, nonce, call data and gas fields. It is trusted only because the modifier checked the
    /// caller first. Prefund is paid for valid operations only. The EntryPoint verifies it (AA21).
    function validateUserOp(PackedUserOperation calldata userOp, bytes32 userOpHash, uint256 missingAccountFunds)
        external
        onlyEntryPoint
        returns (uint256 validationData)
    {
        if (!_isAuthorized(userOp, userOpHash)) return SIG_VALIDATION_FAILED;
        _payPrefund(missingAccountFunds);
        return SIG_VALIDATION_SUCCESS;
    }

    /// @notice Executes one approved transfer. Supports exactly two shapes:
    /// ETH: execute(recipient, wei > 0, "")
    /// ERC-20: execute(token, 0, abi.encodeCall(IERC20.transfer, (recipient, units > 0)))
    /// @dev Writes no storage, so a reentrant callback finds no intermediate state; any call back
    /// into the account fails `onlyEntryPoint`. Executed is emitted only after the transfer succeeded.
    function execute(address target, uint256 value, bytes calldata data) external onlyEntryPoint {
        if (target == address(0) || target == address(this)) revert InvalidCall();
        if (data.length == 0) {
            if (value == 0) revert InvalidCall();
            _sendEth(target, value);
        } else {
            if (value != 0) revert InvalidCall();
            _transferToken(target, data);
        }
        emit Executed(target, value, data);
    }

    /// @inheritdoc IMultiSigAccount
    /// @dev Public rather than external because validation also calls it internally.
    function isOwner(address owner) public view returns (bool) {
        return ownerSet[owner];
    }

    /// Binds the operation to this account, nonce key 0 and the execute entry point, then
    /// checks the approvals.
    function _isAuthorized(PackedUserOperation calldata userOp, bytes32 userOpHash) internal view returns (bool) {
        if (userOp.sender != address(this)) return false;
        // ERC-4337 nonce = key (upper 192 bits) || sequence (lower 64 bits). v1 uses key 0 only.
        if (userOp.nonce >> 64 != 0) return false;
        if (userOp.callData.length < 4 || bytes4(userOp.callData[:4]) != IMultiSigAccount.execute.selector) {
            return false;
        }
        return _hasThresholdApprovals(userOpHash, userOp.signature);
    }

    /// Accepts exactly `threshold` concatenated 65-byte approvals. Each must recover without error
    /// (OpenZeppelin rejects high-s and v other than 27/28) to an owner strictly greater than the
    /// previous signer. Strict ordering makes a repeated signer impossible without a mapping write.
    function _hasThresholdApprovals(bytes32 userOpHash, bytes calldata signatures) internal view returns (bool) {
        uint256 required = threshold;
        if (signatures.length != required * SIGNATURE_LENGTH) return false;
        bytes32 digest = _approvalDigest(userOpHash);
        address previous; // address(0), below every possible owner
        for (uint256 i; i < required; ++i) {
            uint256 offset = i * SIGNATURE_LENGTH;
            (address signer, ECDSA.RecoverError err,) =
                ECDSA.tryRecover(digest, signatures[offset:offset + SIGNATURE_LENGTH]);
            if (err != ECDSA.RecoverError.NoError || signer <= previous || !isOwner(signer)) return false;
            previous = signer;
        }
        return true;
    }

    /// Reference prefund pattern: pay only the amount the EntryPoint reports missing, only to the
    /// trusted EntryPoint. Failure is ignored because the EntryPoint itself checks the deposit.
    function _payPrefund(uint256 missingAccountFunds) private {
        if (missingAccountFunds != 0) {
            (bool paid,) = payable(entryPoint).call{value: missingAccountFunds}("");
            (paid);
        }
    }

    function _sendEth(address recipient, uint256 amount) private {
        (bool success,) = recipient.call{value: amount}("");
        if (!success) revert TransferFailed();
    }

    /// Requires the canonical transfer shape and a token with code, then accepts only an ABI
    /// encoded `true`: exactly 32 bytes equal to 1. False, empty or malformed results revert.
    function _transferToken(address token, bytes calldata data) private {
        if (!_isCanonicalTransfer(data) || token.code.length == 0) revert InvalidCall();
        (bool success, bytes memory result) = token.call(data);
        // casting to 'bytes32' is safe because the length is checked to be exactly 32 first
        // forge-lint: disable-next-line(unsafe-typecast)
        if (!success || result.length != 32 || uint256(bytes32(result)) != 1) revert TransferFailed();
    }

    /// EIP-191 personal-message digest of the 32 hash bytes, as signed by
    /// ethers `signer.signMessage(getBytes(userOpHash))` and MetaMask personal_sign.
    function _approvalDigest(bytes32 userOpHash) private pure returns (bytes32) {
        return MessageHashUtils.toEthSignedMessageHash(userOpHash);
    }

    /// transfer(recipient, units) with a clean 20-byte nonzero recipient word and positive units.
    function _isCanonicalTransfer(bytes calldata data) private pure returns (bool) {
        if (data.length != TRANSFER_CALL_LENGTH || bytes4(data[:4]) != IERC20.transfer.selector) return false;
        uint256 recipientWord = uint256(bytes32(data[4:36]));
        uint256 units = uint256(bytes32(data[36:68]));
        return recipientWord != 0 && recipientWord <= type(uint160).max && units != 0;
    }
}

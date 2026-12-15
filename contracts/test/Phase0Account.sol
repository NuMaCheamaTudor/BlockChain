// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IMultiSigAccount} from "../src/interfaces/IMultiSigAccount.sol";
import {PackedUserOperation} from "@account-abstraction/contracts/interfaces/PackedUserOperation.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {MessageHashUtils} from "@openzeppelin/contracts/utils/cryptography/MessageHashUtils.sol";

/// Disposable compatibility probe. Only the 2-of-3, prefunded, ETH path.
contract Phase0Account is IMultiSigAccount {
    address public immutable entryPoint;
    uint256 public constant threshold = 2;
    mapping(address => bool) public isOwner;
    address[] private owners;

    constructor(address[] memory initialOwners, uint256 required, address ep) {
        if (ep.code.length == 0) revert InvalidEntryPoint();
        if (initialOwners.length != 3 || required != threshold) revert InvalidPolicy(required, initialOwners.length);
        entryPoint = ep;
        for (uint256 i; i < 3; ++i) {
            address owner = initialOwners[i];
            if (owner == address(0) || isOwner[owner]) revert InvalidOwner(owner);
            isOwner[owner] = true;
        }
        owners = initialOwners;
    }

    modifier onlyEntryPoint() {
        if (msg.sender != entryPoint) revert OnlyEntryPoint();
        _;
    }

    receive() external payable {
        emit Received(msg.sender, msg.value);
    }

    function getOwners() external view returns (address[] memory) {
        return owners;
    }

    function validateUserOp(PackedUserOperation calldata op, bytes32 opHash, uint256)
        external
        view
        onlyEntryPoint
        returns (uint256)
    {
        bytes calldata sig = op.signature;
        if (
            sig.length != 130 || op.sender != address(this) || op.callData.length < 4
                || bytes4(op.callData[:4]) != this.execute.selector
        ) return 1;
        bytes32 digest = MessageHashUtils.toEthSignedMessageHash(opHash);
        address previous;
        for (uint256 i; i < 130; i += 65) {
            (address signer, ECDSA.RecoverError err,) = ECDSA.tryRecover(digest, sig[i:i + 65]);
            if (err != ECDSA.RecoverError.NoError || signer <= previous || !isOwner[signer]) return 1;
            previous = signer;
        }
        return 0;
    }

    function execute(address target, uint256 value, bytes calldata data) external onlyEntryPoint {
        if (data.length != 0 || target == address(0) || value == 0) revert InvalidCall();
        (bool ok,) = target.call{value: value}("");
        if (!ok) revert TransferFailed();
        emit Executed(target, value, data);
    }
}

// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IWalletFactory} from "./interfaces/IWalletFactory.sol";
import {IMultiSigAccount} from "./interfaces/IMultiSigAccount.sol";

/// Factory logic for multisig smart accounts. A concrete factory only supplies the
/// account deployment. Owner and threshold policy belongs to the account constructor,
/// whose custom errors bubble unchanged. The creator gains no privilege, and anyone may
/// list any address as an owner, so discovery is not endorsement.
abstract contract WalletFactoryBase is IWalletFactory {
    /// ERC-4337 EntryPoint v0.8.0, deployed by CREATE2 at the same address on every chain.
    address internal constant ENTRY_POINT_V08 = 0x4337084D9E255Ff0702461CF8895CE9E3b5Ff108;

    address public immutable entryPoint;
    mapping(address owner => address[] accounts) private accountsByOwner;

    constructor(address entryPoint_) {
        if (entryPoint_ != ENTRY_POINT_V08 || entryPoint_.code.length == 0) revert InvalidEntryPoint();
        entryPoint = entryPoint_;
    }

    function createAccount(address[] calldata owners, uint256 threshold) external returns (address account) {
        account = _deployAccount(owners, threshold);
        if (IMultiSigAccount(payable(account)).entryPoint() != entryPoint) revert InvalidEntryPoint();
        for (uint256 i; i < owners.length; ++i) {
            accountsByOwner[owners[i]].push(account);
        }
        emit AccountCreated(account, msg.sender, threshold);
    }

    function getAccountsByOwner(address owner) external view returns (address[] memory) {
        return accountsByOwner[owner];
    }

    /// Deploys a new account with `owners`, `threshold` and this factory's `entryPoint`.
    /// Must revert, with the account's own error, when the account rejects the policy.
    function _deployAccount(address[] calldata owners, uint256 threshold) internal virtual returns (address);
}

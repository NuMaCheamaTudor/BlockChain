// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {WalletFactoryBase} from "../../src/WalletFactoryBase.sol";
import {Phase0Account} from "../Phase0Account.sol";

/// Test-only factory binding the disposable Phase 0 probe until M1 delivers MultiSigAccount.
/// The probe accepts only 2-of-3 owners and ETH transfers. Never part of a product deployment.
contract Phase0WalletFactory is WalletFactoryBase {
    constructor(address entryPoint_) WalletFactoryBase(entryPoint_) {}

    function _deployAccount(address[] calldata owners, uint256 threshold) internal override returns (address) {
        return address(new Phase0Account(owners, threshold, entryPoint));
    }
}

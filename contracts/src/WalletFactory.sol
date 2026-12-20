// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {MultiSigAccount} from "./MultiSigAccount.sol";
import {WalletFactoryBase} from "./WalletFactoryBase.sol";

contract WalletFactory is WalletFactoryBase {
    constructor(address entryPoint_) WalletFactoryBase(entryPoint_) {}

    function _deployAccount(address[] calldata owners, uint256 threshold) internal override returns (address) {
        return address(new MultiSigAccount(owners, threshold, entryPoint));
    }
}

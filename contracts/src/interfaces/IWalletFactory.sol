// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

interface IWalletFactory {
    error InvalidEntryPoint();

    event AccountCreated(address indexed account, address indexed creator, uint256 threshold);

    function entryPoint() external view returns (address);
    function createAccount(address[] calldata owners, uint256 threshold) external returns (address account);
    function getAccountsByOwner(address owner) external view returns (address[] memory);
}

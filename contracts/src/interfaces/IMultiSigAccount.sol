// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IAccount} from "@account-abstraction/contracts/interfaces/IAccount.sol";

interface IMultiSigAccount is IAccount {
    error OnlyEntryPoint();
    error InvalidEntryPoint();
    error InvalidOwner(address owner);
    error InvalidPolicy(uint256 threshold, uint256 count);
    error InvalidCall();
    error TransferFailed();

    event Received(address indexed sender, uint256 amount);
    event Executed(address indexed target, uint256 value, bytes data);

    receive() external payable;
    function entryPoint() external view returns (address);
    function threshold() external view returns (uint256);
    function getOwners() external view returns (address[] memory);
    function isOwner(address owner) external view returns (bool);
    function execute(address target, uint256 value, bytes calldata data) external;
}

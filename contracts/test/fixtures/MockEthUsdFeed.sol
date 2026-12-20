// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IPriceFeed} from "../../src/EthUsdOracle.sol";

/// Anvil demo fixture. A fresh deployment starts at a simulated $2,000 per ETH.
contract MockEthUsdFeed is IPriceFeed {
    address private immutable operator = msg.sender;
    uint8 public constant decimals = 8;
    int256 private answer = 2_000e8;
    uint256 private updatedAt = block.timestamp;

    function setRound(int256 answer_, uint256 updatedAt_) external {
        require(msg.sender == operator);
        answer = answer_;
        updatedAt = updatedAt_;
    }

    function latestRoundData() external view returns (uint80, int256, uint256, uint256, uint80) {
        return (1, answer, updatedAt, updatedAt, 1);
    }
}

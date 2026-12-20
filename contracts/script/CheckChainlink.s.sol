// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script} from "forge-std/Script.sol";
import {EthUsdOracle} from "../src/EthUsdOracle.sol";

/// Read-only fork simulation against Chainlink's published Sepolia ETH/USD proxy.
contract CheckChainlink is Script {
    address private constant ETH_USD = 0x694AA1769357215DE4FAC081bf1f309aDC325306;

    function run() external returns (uint256 price, uint8 decimals, uint256 updatedAt) {
        require(block.chainid == 11155111, "Expected Sepolia");
        return new EthUsdOracle(ETH_USD, 1 days).readPrice();
    }
}

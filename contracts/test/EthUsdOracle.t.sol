// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {EthUsdOracle, IPriceFeed} from "../src/EthUsdOracle.sol";
import {MockEthUsdFeed} from "./fixtures/MockEthUsdFeed.sol";

contract EthUsdOracleTest is Test {
    MockEthUsdFeed private feed;
    EthUsdOracle private oracle;

    function setUp() public {
        vm.warp(2 days);
        feed = new MockEthUsdFeed();
        oracle = new EthUsdOracle(address(feed), 1 hours);
    }

    function testReadsPriceAndRejectsStaleRound() external {
        (uint256 price, uint8 decimals, uint256 updatedAt) = oracle.readPrice();
        assertEq(price, 2_000e8);
        assertEq(decimals, 8);
        assertEq(updatedAt, block.timestamp);
        vm.warp(updatedAt + 1 hours + 1);
        vm.expectRevert(EthUsdOracle.StalePrice.selector);
        oracle.readPrice();
    }

    function testRejectsInvalidAndUnavailablePrice() external {
        feed.setRound(-1, block.timestamp);
        vm.expectRevert(EthUsdOracle.InvalidPrice.selector);
        oracle.readPrice();
        feed.setRound(2_000e8, block.timestamp + 1);
        vm.expectRevert(EthUsdOracle.InvalidPrice.selector);
        oracle.readPrice();
        feed.setRound(2_000e8, 0);
        vm.expectRevert(EthUsdOracle.InvalidPrice.selector);
        oracle.readPrice();
        vm.mockCallRevert(address(feed), abi.encodeCall(IPriceFeed.latestRoundData, ()), "unavailable");
        vm.expectRevert(bytes("unavailable"));
        oracle.readPrice();
    }
}

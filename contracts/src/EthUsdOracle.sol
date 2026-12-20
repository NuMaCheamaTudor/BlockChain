// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// Read-only subset of Chainlink's AggregatorV3Interface.
interface IPriceFeed {
    function decimals() external view returns (uint8);
    function latestRoundData() external view returns (uint80, int256, uint256, uint256, uint80);
}

/// An indicative ETH/USD quote. Wallet contracts never call this reader.
contract EthUsdOracle {
    error InvalidFeed();
    error InvalidPrice();
    error StalePrice();

    IPriceFeed public immutable feed;
    uint256 public immutable maxAge;

    constructor(address feed_, uint256 maxAge_) {
        if (feed_.code.length == 0 || maxAge_ == 0) revert InvalidFeed();
        feed = IPriceFeed(feed_);
        maxAge = maxAge_;
    }

    function readPrice() external view returns (uint256 price, uint8 decimals, uint256 updatedAt) {
        (uint80 roundId, int256 answer,, uint256 timestamp,) = feed.latestRoundData();
        if (roundId == 0 || answer <= 0 || timestamp == 0 || timestamp > block.timestamp) revert InvalidPrice();
        if (block.timestamp - timestamp > maxAge) revert StalePrice();
        decimals = feed.decimals();
        if (decimals > 18) revert InvalidPrice();
        return (uint256(answer), decimals, timestamp);
    }
}

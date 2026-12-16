// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script} from "forge-std/Script.sol";
import {DemoToken} from "../src/DemoToken.sol";
import {IWalletFactory} from "../src/interfaces/IWalletFactory.sol";
import {LocalEntryPoint} from "./LocalEntryPoint.sol";

/// Local deployment in dependency order: EntryPoint v0.8.0, WalletFactory, DemoToken.
/// Run through scripts/deploy.mjs, which attests the mined result and writes the manifest.
/// FACTORY_ARTIFACT selects the factory build (product WalletFactory by default).
/// SEED_ACCOUNTS receives 10,000 TKN each from the deployer, who holds the rest.
contract Deploy is Script {
    uint256 internal constant SEED_AMOUNT = 10_000 * 10 ** 18;

    function run() external returns (address entryPoint, address factory, address token) {
        require(block.chainid == 31337, "Local chain 31337 only");
        string memory factoryArtifact = vm.envOr("FACTORY_ARTIFACT", string("WalletFactory.sol:WalletFactory"));
        address[] memory seeds = vm.envOr("SEED_ACCOUNTS", ",", new address[](0));

        vm.startBroadcast();
        entryPoint = LocalEntryPoint.deploy(vm);
        // Deployed from its build artifact so this script compiles before M1's account exists.
        factory = vm.deployCode(factoryArtifact, abi.encode(entryPoint));
        token = address(new DemoToken(msg.sender));
        for (uint256 i; i < seeds.length; ++i) {
            require(DemoToken(token).transfer(seeds[i], SEED_AMOUNT), "Seed transfer failed");
        }
        vm.stopBroadcast();

        require(IWalletFactory(factory).entryPoint() == entryPoint, "Factory EntryPoint mismatch");
    }
}

// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Vm} from "forge-std/Vm.sol";
import {IERC5267} from "@openzeppelin/contracts/interfaces/IERC5267.sol";

/// Places the pinned, published EntryPoint v0.8.0 creation code at its canonical address,
/// exactly as scripts/local.mjs does. Shared by the deployment script and the Forge tests.
library LocalEntryPoint {
    address internal constant ADDRESS = 0x4337084D9E255Ff0702461CF8895CE9E3b5Ff108;
    // Deterministic deployment proxy, present on Anvil and in Forge tests.
    address internal constant CREATE2_DEPLOYER = 0x4e59b44847b379578588920cA78FbF26c0B4956C;
    // eth-infinitism/account-abstraction v0.8.0, hardhat.config.ts
    bytes32 internal constant SALT = 0x0a59dbff790c23c976a548690c27297883cc66b4c67024f9117b0238995e35e9;
    string internal constant ARTIFACT = "../node_modules/@account-abstraction/contracts/artifacts/EntryPoint.json";

    /// Deploys unless already present, then checks the EIP-712 domain the UserOperation hash binds.
    function deploy(Vm vm) internal returns (address) {
        bytes memory initCode = vm.parseJsonBytes(vm.readFile(ARTIFACT), ".bytecode");
        require(
            vm.computeCreate2Address(SALT, keccak256(initCode), CREATE2_DEPLOYER) == ADDRESS,
            "EntryPoint artifact drift"
        );
        if (ADDRESS.code.length == 0) {
            (bool ok,) = CREATE2_DEPLOYER.call(abi.encodePacked(SALT, initCode));
            require(ok && ADDRESS.code.length != 0, "EntryPoint deployment failed");
        }
        (, string memory name, string memory version, uint256 chainId, address verifyingContract,,) =
            IERC5267(ADDRESS).eip712Domain();
        require(
            keccak256(bytes(name)) == keccak256("ERC4337") && keccak256(bytes(version)) == keccak256("1")
                && chainId == block.chainid && verifyingContract == ADDRESS,
            "EntryPoint domain mismatch"
        );
        return ADDRESS;
    }
}

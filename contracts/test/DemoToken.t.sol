// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {DemoToken} from "../src/DemoToken.sol";

contract DemoTokenTest is Test {
    uint256 constant SUPPLY = 1_000_000e18;
    address holder = makeAddr("holder");
    address recipient = makeAddr("recipient");
    DemoToken token;

    function setUp() public {
        token = new DemoToken(holder);
    }

    function test_MintsFrozenSupplyOnceToRecipient() public {
        vm.expectEmit(true, true, false, true);
        emit IERC20.Transfer(address(0), recipient, SUPPLY);
        DemoToken fresh = new DemoToken(recipient);

        assertEq(fresh.name(), "Demo Token");
        assertEq(fresh.symbol(), "TKN");
        assertEq(fresh.decimals(), 18);
        assertEq(fresh.totalSupply(), SUPPLY);
        assertEq(fresh.balanceOf(recipient), SUPPLY);
    }

    /// The multisig account accepts a token transfer only when it returns exactly ABI-encoded true.
    function test_TransferMovesBalanceAndReturnsCanonicalTrue() public {
        uint256 amount = 250e18;
        vm.expectEmit(true, true, false, true);
        emit IERC20.Transfer(holder, recipient, amount);
        vm.prank(holder);
        (bool ok, bytes memory result) = address(token).call(abi.encodeCall(IERC20.transfer, (recipient, amount)));

        assertTrue(ok);
        assertEq(result, abi.encode(true));
        assertEq(token.balanceOf(holder), SUPPLY - amount);
        assertEq(token.balanceOf(recipient), amount);
        assertEq(token.totalSupply(), SUPPLY);
    }
}

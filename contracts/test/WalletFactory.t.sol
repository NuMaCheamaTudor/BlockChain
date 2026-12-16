// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {IWalletFactory} from "../src/interfaces/IWalletFactory.sol";
import {IMultiSigAccount} from "../src/interfaces/IMultiSigAccount.sol";
import {WalletFactoryBase} from "../src/WalletFactoryBase.sol";
import {LocalEntryPoint} from "../script/LocalEntryPoint.sol";
import {Phase0Account} from "./Phase0Account.sol";
import {Phase0WalletFactory} from "./fixtures/Phase0WalletFactory.sol";

/// Deploys an account that reports a different EntryPoint than its factory.
contract MisboundWalletFactory is WalletFactoryBase {
    constructor(address entryPoint_) WalletFactoryBase(entryPoint_) {}

    function _deployAccount(address[] calldata owners, uint256 threshold) internal override returns (address) {
        return address(new Phase0Account(owners, threshold, address(this)));
    }
}

/// Factory behaviour against the real pinned EntryPoint. Accounts come from the Phase 0
/// probe, which accepts 2-of-3 only. General M-of-N bounds are re-run with M1's account.
contract WalletFactoryTest is Test {
    address a = makeAddr("ownerA");
    address b = makeAddr("ownerB");
    address c = makeAddr("ownerC");
    address d = makeAddr("ownerD");
    address creator = makeAddr("creator");
    address entryPoint;
    Phase0WalletFactory factory;

    function setUp() public {
        entryPoint = LocalEntryPoint.deploy(vm);
        factory = new Phase0WalletFactory(entryPoint);
    }

    function owners(address x, address y, address z) internal pure returns (address[] memory list) {
        list = new address[](3);
        (list[0], list[1], list[2]) = (x, y, z);
    }

    function test_BindsOnlyCanonicalEntryPoint() public {
        assertEq(factory.entryPoint(), LocalEntryPoint.ADDRESS);

        vm.expectRevert(IWalletFactory.InvalidEntryPoint.selector);
        new Phase0WalletFactory(address(0));
        // Code alone is insufficient: any other contract is rejected.
        vm.expectRevert(IWalletFactory.InvalidEntryPoint.selector);
        new Phase0WalletFactory(address(factory));
    }

    function test_CreatesAccountWithPolicyEntryPointAndEvent() public {
        address expected = vm.computeCreateAddress(address(factory), vm.getNonce(address(factory)));
        vm.expectEmit(true, true, false, true, address(factory));
        emit IWalletFactory.AccountCreated(expected, creator, 2);
        vm.prank(creator);
        address account = factory.createAccount(owners(c, a, b), 2);

        assertEq(account, expected);
        IMultiSigAccount wallet = IMultiSigAccount(payable(account));
        assertEq(wallet.getOwners(), owners(c, a, b), "input order preserved");
        assertEq(wallet.threshold(), 2);
        assertEq(wallet.entryPoint(), entryPoint);
        assertTrue(wallet.isOwner(a) && wallet.isOwner(b) && wallet.isOwner(c));
        assertFalse(wallet.isOwner(creator), "creator gains no authority");
        assertEq(factory.getAccountsByOwner(creator).length, 0);
    }

    function test_IndexesEveryOwnerInCreationOrder() public {
        address first = factory.createAccount(owners(a, b, c), 2);
        address second = factory.createAccount(owners(d, c, b), 2);

        assertTrue(first != second, "new account per call");
        address[] memory both = new address[](2);
        (both[0], both[1]) = (first, second);
        assertEq(factory.getAccountsByOwner(b), both);
        assertEq(factory.getAccountsByOwner(c), both);
        assertEq(factory.getAccountsByOwner(a).length, 1);
        assertEq(factory.getAccountsByOwner(a)[0], first);
        assertEq(factory.getAccountsByOwner(d).length, 1);
        assertEq(factory.getAccountsByOwner(d)[0], second);
    }

    function test_BubblesAccountPolicyErrors() public {
        vm.expectRevert(abi.encodeWithSelector(IMultiSigAccount.InvalidOwner.selector, address(0)));
        factory.createAccount(owners(a, address(0), c), 2);

        vm.expectRevert(abi.encodeWithSelector(IMultiSigAccount.InvalidOwner.selector, a));
        factory.createAccount(owners(a, b, a), 2);

        vm.expectRevert(abi.encodeWithSelector(IMultiSigAccount.InvalidPolicy.selector, 1, 3));
        factory.createAccount(owners(a, b, c), 1);

        assertEq(factory.getAccountsByOwner(a).length, 0, "nothing indexed");
    }

    function test_RejectsAccountBoundToAnotherEntryPoint() public {
        MisboundWalletFactory misbound = new MisboundWalletFactory(entryPoint);
        vm.expectRevert(IWalletFactory.InvalidEntryPoint.selector);
        misbound.createAccount(owners(a, b, c), 2);
    }
}

// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {PackedUserOperation} from "@account-abstraction/contracts/interfaces/PackedUserOperation.sol";
import {IEntryPoint} from "@account-abstraction/contracts/interfaces/IEntryPoint.sol";
import {MultiSigAccount} from "../../src/MultiSigAccount.sol";

// Test-only contracts. None of these is part of a deployment. M2 owns the product DemoToken.

/// Standard OpenZeppelin ERC-20 with open minting for test setup.
contract MockERC20 is ERC20 {
    constructor() ERC20("Mock Token", "MOCK") {}

    function mint(address to, uint256 units) external {
        _mint(to, units);
    }
}

/// Reports failure by returning false instead of reverting, which ERC-20 allows.
contract FalseReturnToken {
    function transfer(address, uint256) external pure returns (bool) {
        return false;
    }
}

/// Non-standard token whose transfer returns no data at all.
contract NoReturnToken {
    function transfer(address, uint256) external {}
}

/// Returns 32 bytes that are not a canonical ABI bool.
contract NonBoolReturnToken {
    function transfer(address, uint256) external pure returns (uint256) {
        return 2;
    }
}

/// Returns `true` followed by extra data, 64 bytes in total.
contract LongReturnToken {
    function transfer(address, uint256) external pure returns (bool, bool) {
        return (true, true);
    }
}

/// Refuses every ETH payment.
contract RevertingRecipient {
    receive() external payable {
        revert("no ETH");
    }
}

/// Recipient that, while being paid, tries every route back into the wallet: a direct execute,
/// a direct validateUserOp and a nested EntryPoint.handleOps replay of the operation being paid.
/// Each attempt is caught so that the payment itself completes and the outcome can be inspected.
contract ReentrantRecipient {
    MultiSigAccount public immutable account;
    IEntryPoint public immutable entryPoint;
    PackedUserOperation internal replay;
    bool internal armed;

    bytes public executeError;
    bytes public validateError;
    bytes public handleOpsError;
    uint256 public payments;

    constructor(MultiSigAccount account_, IEntryPoint entryPoint_) {
        account = account_;
        entryPoint = entryPoint_;
    }

    function arm(PackedUserOperation calldata op) external {
        replay = op;
        armed = true;
    }

    receive() external payable {
        ++payments;
        if (!armed) return;
        armed = false;

        try account.execute(address(this), address(account).balance, "") {}
        catch (bytes memory reason) {
            executeError = reason;
        }
        try account.validateUserOp(replay, bytes32(0), 0) {}
        catch (bytes memory reason) {
            validateError = reason;
        }
        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = replay;
        try entryPoint.handleOps(ops, payable(address(this))) {}
        catch (bytes memory reason) {
            handleOpsError = reason;
        }
    }
}

/// ERC-20 that calls back into the wallet during transfer, trying to drain its ETH, then
/// completes the token transfer honestly so the outer call succeeds.
contract ReentrantToken is ERC20 {
    MultiSigAccount public account;
    address public thief;
    bytes public executeError;

    constructor() ERC20("Hostile Token", "HOST") {}

    function setUp(MultiSigAccount account_, address thief_, uint256 units) external {
        account = account_;
        thief = thief_;
        _mint(address(account_), units);
    }

    function transfer(address to, uint256 units) public override returns (bool) {
        try account.execute(thief, address(account).balance, "") {}
        catch (bytes memory reason) {
            executeError = reason;
        }
        return super.transfer(to, units);
    }
}

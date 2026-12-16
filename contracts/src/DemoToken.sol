// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IDemoToken} from "./interfaces/IDemoToken.sol";

/// Fixed-supply ERC-20 moved by the multisig wallet in the demo.
/// The whole supply is minted once, at deployment, to `recipient`.
/// There is no mint function, owner, admin, fee or pause.
contract DemoToken is ERC20, IDemoToken {
    uint256 internal constant INITIAL_SUPPLY = 1_000_000 * 10 ** 18;

    constructor(address recipient) ERC20("Demo Token", "TKN") {
        _mint(recipient, INITIAL_SUPPLY);
    }
}

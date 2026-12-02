// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {AgentPocket} from "../../src/AgentPocket.sol";

/// @notice Runs AgentPocket against the REAL tUSD8 on a local fork of Aevum testnet.
///         Run with: make test-fork
contract AgentPocketForkTest is Test {
    IERC20 constant TUSD8 = IERC20(0x456569838f1d43009A91ebA4263147Afd7233483);

    function test_realTusd8_pocketLifecycle() public {
        address owner = makeAddr("owner");
        address agent = makeAddr("agent");
        address merchant = makeAddr("merchant");
        AgentPocket pocket = new AgentPocket(TUSD8);
        deal(address(TUSD8), owner, 100e6);

        vm.startPrank(owner);
        uint256 id = pocket.createPocket(agent, 10e6, 25e6, uint64(block.timestamp + 7 days));
        TUSD8.approve(address(pocket), 100e6);
        pocket.fund(id, 100e6);
        vm.stopPrank();
        assertEq(TUSD8.balanceOf(address(pocket)), 100e6);

        // In-cap payment goes through.
        vm.prank(agent);
        pocket.pay(id, merchant, 6e6, keccak256("fork-pocket-order"));
        assertEq(TUSD8.balanceOf(merchant), 6e6);

        // Over the per-payment cap reverts.
        vm.prank(agent);
        vm.expectRevert(abi.encodeWithSelector(AgentPocket.ExceedsPerPaymentCap.selector, 11e6, 10e6));
        pocket.pay(id, merchant, 11e6, keccak256("fork-pocket-order-2"));

        // Owner claws the rest back.
        vm.prank(owner);
        pocket.withdrawAll(id);
        assertEq(TUSD8.balanceOf(owner), 94e6);
        assertEq(TUSD8.balanceOf(address(pocket)), 0);
    }
}

// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {AgentPocket} from "../src/AgentPocket.sol";
import {MockUSD8} from "../src/mocks/MockUSD8.sol";

contract AgentPocketTest is Test {
    MockUSD8 token;
    AgentPocket pocket;
    address owner = makeAddr("owner");
    address agent;
    uint256 agentKey;
    address merchant = makeAddr("merchant");
    address stranger = makeAddr("stranger");
    address relayer = makeAddr("relayer");

    uint256 constant PER_PAYMENT = 10e6; // 10 tUSD8
    uint256 constant DAILY = 25e6; // 25 tUSD8
    uint256 constant FUNDED = 100e6; // 100 tUSD8
    bytes32 constant ORDER = keccak256("order-1");

    uint256 id;

    function setUp() public {
        (agent, agentKey) = makeAddrAndKey("agent");
        token = new MockUSD8();
        pocket = new AgentPocket(IERC20(address(token)));
        token.mint(owner, 1_000e6);

        vm.prank(owner);
        id = pocket.createPocket(agent, PER_PAYMENT, DAILY, uint64(block.timestamp + 7 days));
        _fund(FUNDED);
    }

    function _fund(uint256 amount) internal {
        vm.startPrank(owner);
        token.approve(address(pocket), amount);
        pocket.fund(id, amount);
        vm.stopPrank();
    }

    function _payAsAgent(uint256 amount, bytes32 orderId) internal {
        vm.prank(agent);
        pocket.pay(id, merchant, amount, orderId);
    }

    // ---------- create + fund ----------

    function test_create_setsGuardrails() public view {
        AgentPocket.Pocket memory p = pocket.pocketOf(id);
        assertEq(p.owner, owner);
        assertEq(p.agent, agent);
        assertEq(p.perPaymentCap, PER_PAYMENT);
        assertEq(p.dailyCap, DAILY);
        assertEq(p.balance, FUNDED);
        assertFalse(p.paused);
        assertFalse(p.revoked);
        assertEq(pocket.pocketCount(), 1);
    }

    function test_create_revertsOnBadArgs() public {
        vm.startPrank(owner);
        vm.expectRevert(AgentPocket.ZeroAddress.selector);
        pocket.createPocket(address(0), PER_PAYMENT, DAILY, uint64(block.timestamp + 1 days));
        vm.expectRevert(AgentPocket.InvalidCaps.selector);
        pocket.createPocket(agent, 0, DAILY, uint64(block.timestamp + 1 days));
        vm.expectRevert(AgentPocket.InvalidCaps.selector);
        pocket.createPocket(agent, DAILY + 1, DAILY, uint64(block.timestamp + 1 days));
        vm.expectRevert(abi.encodeWithSelector(AgentPocket.PocketExpired.selector, 0));
        pocket.createPocket(agent, PER_PAYMENT, DAILY, uint64(block.timestamp));
        vm.stopPrank();
    }

    function test_fund_onlyOwner() public {
        token.mint(stranger, 10e6);
        vm.startPrank(stranger);
        token.approve(address(pocket), 10e6);
        vm.expectRevert(abi.encodeWithSelector(AgentPocket.OnlyOwner.selector, id));
        pocket.fund(id, 10e6);
        vm.stopPrank();
    }

    // ---------- pay: happy path + accounting ----------

    function test_pay_withinCaps() public {
        vm.expectEmit(true, true, true, true, address(pocket));
        emit AgentPocket.PocketPaid(id, agent, merchant, ORDER, 6e6);
        _payAsAgent(6e6, ORDER);

        assertEq(token.balanceOf(merchant), 6e6);
        assertEq(pocket.pocketOf(id).balance, FUNDED - 6e6);
        assertEq(pocket.spentTodayOf(id), 6e6);
        assertTrue(pocket.isPaid(id, ORDER));
        AgentPocket.Payment memory payment = pocket.paymentOf(id, ORDER);
        assertEq(payment.merchant, merchant);
        assertEq(payment.amount, 6e6);
        assertEq(payment.paidAt, block.timestamp);
    }

    function test_pay_atExactlyPerPaymentCap() public {
        _payAsAgent(PER_PAYMENT, ORDER);
        assertEq(token.balanceOf(merchant), PER_PAYMENT);
    }

    // ---------- caps ----------

    function test_pay_revertsOverPerPaymentCap() public {
        vm.prank(agent);
        vm.expectRevert(abi.encodeWithSelector(AgentPocket.ExceedsPerPaymentCap.selector, PER_PAYMENT + 1, PER_PAYMENT));
        pocket.pay(id, merchant, PER_PAYMENT + 1, ORDER);
        assertEq(token.balanceOf(merchant), 0);
    }

    function test_pay_revertsOverDailyCap() public {
        _payAsAgent(10e6, keccak256("o1"));
        _payAsAgent(10e6, keccak256("o2"));
        // 20 of the 25 daily cap is spent; 6 more is within the per-payment cap but over the day.
        vm.prank(agent);
        vm.expectRevert(abi.encodeWithSelector(AgentPocket.ExceedsDailyCap.selector, 6e6, 5e6));
        pocket.pay(id, merchant, 6e6, keccak256("o3"));
        // The remaining 5 still fits.
        _payAsAgent(5e6, keccak256("o3"));
        assertEq(pocket.spentTodayOf(id), DAILY);
    }

    function test_dailyCap_resetsNextDay() public {
        _payAsAgent(10e6, keccak256("o1"));
        _payAsAgent(10e6, keccak256("o2"));
        _payAsAgent(5e6, keccak256("o3"));
        assertEq(pocket.spentTodayOf(id), DAILY);

        vm.warp(block.timestamp + 1 days);
        assertEq(pocket.spentTodayOf(id), 0);
        _payAsAgent(10e6, keccak256("o4"));
        assertEq(pocket.spentTodayOf(id), 10e6);
    }

    function test_pay_revertsOverBalance() public {
        // A second pocket whose caps allow more than it holds.
        vm.prank(owner);
        uint256 small = pocket.createPocket(agent, 500e6, 500e6, uint64(block.timestamp + 7 days));
        vm.startPrank(owner);
        token.approve(address(pocket), 40e6);
        pocket.fund(small, 40e6);
        vm.stopPrank();

        vm.prank(agent);
        vm.expectRevert(abi.encodeWithSelector(AgentPocket.InsufficientBalance.selector, 50e6, 40e6));
        pocket.pay(small, merchant, 50e6, ORDER);
    }

    function test_pay_revertsOnOrderReplay() public {
        _payAsAgent(1e6, ORDER);
        vm.prank(agent);
        vm.expectRevert(abi.encodeWithSelector(AgentPocket.OrderAlreadyPaid.selector, id, ORDER));
        pocket.pay(id, merchant, 1e6, ORDER);
    }

    function test_pay_onlyAgent() public {
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(AgentPocket.OnlyAgent.selector, id));
        pocket.pay(id, merchant, 1e6, ORDER);
        vm.prank(owner); // not even the owner may pay — only the agent
        vm.expectRevert(abi.encodeWithSelector(AgentPocket.OnlyAgent.selector, id));
        pocket.pay(id, merchant, 1e6, ORDER);
    }

    function test_pay_revertsOnZeroAmountAndZeroMerchant() public {
        vm.startPrank(agent);
        vm.expectRevert(AgentPocket.ZeroAmount.selector);
        pocket.pay(id, merchant, 0, ORDER);
        vm.expectRevert(AgentPocket.ZeroAddress.selector);
        pocket.pay(id, address(0), 1e6, ORDER);
        vm.stopPrank();
    }

    // ---------- expiry, pause, revoke ----------

    function test_pay_revertsAfterExpiry() public {
        vm.warp(block.timestamp + 7 days);
        vm.prank(agent);
        vm.expectRevert(abi.encodeWithSelector(AgentPocket.PocketExpired.selector, id));
        pocket.pay(id, merchant, 1e6, ORDER);
    }

    function test_pause_blocksAndUnpauseRestores() public {
        vm.prank(owner);
        pocket.setPaused(id, true);
        vm.prank(agent);
        vm.expectRevert(abi.encodeWithSelector(AgentPocket.PocketIsPaused.selector, id));
        pocket.pay(id, merchant, 1e6, ORDER);

        vm.prank(owner);
        pocket.setPaused(id, false);
        _payAsAgent(1e6, ORDER);
        assertEq(token.balanceOf(merchant), 1e6);
    }

    function test_revoke_blocksForever() public {
        vm.prank(owner);
        pocket.revoke(id);
        vm.prank(agent);
        vm.expectRevert(abi.encodeWithSelector(AgentPocket.PocketIsRevoked.selector, id));
        pocket.pay(id, merchant, 1e6, ORDER);
        // Unpausing cannot undo a revoke.
        vm.prank(owner);
        pocket.setPaused(id, false);
        vm.prank(agent);
        vm.expectRevert(abi.encodeWithSelector(AgentPocket.PocketIsRevoked.selector, id));
        pocket.pay(id, merchant, 1e6, ORDER);
    }

    function test_ownerActions_onlyOwner() public {
        vm.startPrank(stranger);
        vm.expectRevert(abi.encodeWithSelector(AgentPocket.OnlyOwner.selector, id));
        pocket.setPaused(id, true);
        vm.expectRevert(abi.encodeWithSelector(AgentPocket.OnlyOwner.selector, id));
        pocket.revoke(id);
        vm.expectRevert(abi.encodeWithSelector(AgentPocket.OnlyOwner.selector, id));
        pocket.updateCaps(id, 1e6, 2e6);
        vm.expectRevert(abi.encodeWithSelector(AgentPocket.OnlyOwner.selector, id));
        pocket.withdraw(id, 1e6);
        vm.stopPrank();
    }

    // ---------- caps update ----------

    function test_updateCaps_tighteningAppliesAtOnce() public {
        vm.prank(owner);
        pocket.updateCaps(id, 2e6, 3e6);
        vm.prank(agent);
        vm.expectRevert(abi.encodeWithSelector(AgentPocket.ExceedsPerPaymentCap.selector, 5e6, 2e6));
        pocket.pay(id, merchant, 5e6, ORDER);
        _payAsAgent(2e6, ORDER);
    }

    // ---------- withdraw ----------

    function test_withdraw_remainderAfterPayments() public {
        _payAsAgent(10e6, keccak256("o1"));
        _payAsAgent(10e6, keccak256("o2"));
        uint256 ownerBefore = token.balanceOf(owner);

        vm.prank(owner);
        pocket.withdraw(id, 30e6);
        assertEq(token.balanceOf(owner), ownerBefore + 30e6);
        assertEq(pocket.pocketOf(id).balance, FUNDED - 20e6 - 30e6);

        vm.prank(owner);
        pocket.withdrawAll(id);
        assertEq(pocket.pocketOf(id).balance, 0);
        assertEq(token.balanceOf(owner), ownerBefore + (FUNDED - 20e6));
        // The contract holds nothing for this pocket any more.
        assertEq(token.balanceOf(address(pocket)), 0);
    }

    function test_withdraw_worksAfterRevokeAndExpiry() public {
        vm.prank(owner);
        pocket.revoke(id);
        vm.warp(block.timestamp + 30 days);
        uint256 ownerBefore = token.balanceOf(owner);
        vm.prank(owner);
        pocket.withdrawAll(id);
        assertEq(token.balanceOf(owner), ownerBefore + FUNDED);
    }

    function test_withdraw_revertsOverBalance() public {
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(AgentPocket.InsufficientBalance.selector, FUNDED + 1, FUNDED));
        pocket.withdraw(id, FUNDED + 1);
    }

    // ---------- payWithIntent (EIP-712, relayer-submitted) ----------

    function _signIntent(uint256 pocketId, address to, uint256 amount, bytes32 orderId, uint256 deadline, uint256 key)
        internal
        view
        returns (uint8 v, bytes32 r, bytes32 s)
    {
        bytes32 structHash = keccak256(abi.encode(pocket.PAY_INTENT_TYPEHASH(), pocketId, to, amount, orderId, deadline));
        bytes32 digest = keccak256(abi.encodePacked("\x19\x01", pocket.DOMAIN_SEPARATOR(), structHash));
        return vm.sign(key, digest);
    }

    function test_payWithIntent_relayerSubmits() public {
        uint256 deadline = block.timestamp + 1 hours;
        (uint8 v, bytes32 r, bytes32 s) = _signIntent(id, merchant, 7e6, ORDER, deadline, agentKey);

        vm.prank(relayer); // the agent never sends a transaction
        pocket.payWithIntent(id, merchant, 7e6, ORDER, deadline, v, r, s);

        assertEq(token.balanceOf(merchant), 7e6);
        assertEq(pocket.spentTodayOf(id), 7e6);
        assertTrue(pocket.isPaid(id, ORDER));
    }

    function test_payWithIntent_revertsOnTamperedAmount() public {
        uint256 deadline = block.timestamp + 1 hours;
        (uint8 v, bytes32 r, bytes32 s) = _signIntent(id, merchant, 7e6, ORDER, deadline, agentKey);
        vm.prank(relayer);
        vm.expectRevert(AgentPocket.InvalidSignature.selector);
        pocket.payWithIntent(id, merchant, 8e6, ORDER, deadline, v, r, s);
    }

    function test_payWithIntent_revertsOnWrongSigner() public {
        (, uint256 strangerKey) = makeAddrAndKey("stranger2");
        uint256 deadline = block.timestamp + 1 hours;
        (uint8 v, bytes32 r, bytes32 s) = _signIntent(id, merchant, 7e6, ORDER, deadline, strangerKey);
        vm.prank(relayer);
        vm.expectRevert(AgentPocket.InvalidSignature.selector);
        pocket.payWithIntent(id, merchant, 7e6, ORDER, deadline, v, r, s);
    }

    function test_payWithIntent_revertsAfterDeadline() public {
        uint256 deadline = block.timestamp + 1 hours;
        (uint8 v, bytes32 r, bytes32 s) = _signIntent(id, merchant, 7e6, ORDER, deadline, agentKey);
        vm.warp(deadline + 1);
        vm.prank(relayer);
        vm.expectRevert(abi.encodeWithSelector(AgentPocket.IntentExpired.selector, deadline));
        pocket.payWithIntent(id, merchant, 7e6, ORDER, deadline, v, r, s);
    }

    function test_payWithIntent_stillEnforcesCaps() public {
        uint256 deadline = block.timestamp + 1 hours;
        (uint8 v, bytes32 r, bytes32 s) = _signIntent(id, merchant, PER_PAYMENT + 1, ORDER, deadline, agentKey);
        vm.prank(relayer);
        vm.expectRevert(
            abi.encodeWithSelector(AgentPocket.ExceedsPerPaymentCap.selector, PER_PAYMENT + 1, PER_PAYMENT)
        );
        pocket.payWithIntent(id, merchant, PER_PAYMENT + 1, ORDER, deadline, v, r, s);
    }

    // ---------- misc ----------

    function test_unknownPocket_reverts() public {
        vm.prank(agent);
        vm.expectRevert(abi.encodeWithSelector(AgentPocket.PocketNotFound.selector, 99));
        pocket.pay(99, merchant, 1e6, ORDER);
        vm.expectRevert(abi.encodeWithSelector(AgentPocket.PocketNotFound.selector, 99));
        pocket.pocketOf(99);
    }

    function test_constructor_rejectsZeroToken() public {
        vm.expectRevert(AgentPocket.ZeroAddress.selector);
        new AgentPocket(IERC20(address(0)));
    }

    function testFuzz_payAccounting(uint256 amount) public {
        amount = bound(amount, 1, PER_PAYMENT);
        _payAsAgent(amount, ORDER);
        AgentPocket.Pocket memory p = pocket.pocketOf(id);
        assertEq(p.balance, FUNDED - amount);
        assertEq(p.spentToday, amount);
        assertEq(token.balanceOf(merchant), amount);
        assertEq(token.balanceOf(address(pocket)), FUNDED - amount);
    }
}

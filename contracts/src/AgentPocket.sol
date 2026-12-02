// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";

/// @title AgentPocket
/// @notice A spending-capped payment pocket for AI agents, built on the Aevum starter kit.
///
///         An owner creates a pocket for one agent address and sets three guardrails:
///         a per-payment cap, a daily cap and an expiry. The owner funds the pocket with
///         tUSD8. The agent can pay merchants out of the pocket, but only inside those
///         guardrails — the contract enforces them, not the agent's good behaviour.
///         The owner can pause the pocket instantly, revoke it permanently, change the
///         caps, and withdraw whatever is left at any time.
///
///         Every payment is recorded and emitted as an event: the on-chain audit trail.
///
/// @dev Deliberate differences from the kit's example `Checkout`:
///      - Funds sit in this contract (a pocket balance per pocket), they do not pass
///        straight through, so caps can be enforced against a real balance.
///      - The amount is never trusted from the caller alone: `pay` enforces the caps,
///        and an order id can only ever be paid once per pocket (no "pay any amount
///        to mark an order paid" flaw — an under-cap payment is the payment, recorded
///        with its exact amount).
///      - Two ways for the agent to pay:
///        1. `pay`: the agent calls it directly and pays gas.
///        2. `payWithIntent`: the agent signs an EIP-712 PayIntent off-chain and anyone
///           (a relayer, the merchant, the owner) submits it. The signature binds the
///           pocket, merchant, amount, order id and a deadline, and the same caps are
///           enforced on chain. The agent needs no native gas for the payment itself.
contract AgentPocket is EIP712 {
    using SafeERC20 for IERC20;

    struct Pocket {
        address owner;
        address agent;
        uint256 perPaymentCap;
        uint256 dailyCap;
        uint64 expiresAt;
        bool paused;
        bool revoked;
        uint256 balance;
        uint256 spentToday;
        uint64 dayIndex;
    }

    struct Payment {
        address merchant;
        uint256 amount;
        uint64 paidAt;
    }

    bytes32 public constant PAY_INTENT_TYPEHASH = keccak256(
        "PayIntent(uint256 pocketId,address merchant,uint256 amount,bytes32 orderId,uint256 deadline)"
    );

    IERC20 public immutable token;

    Pocket[] private _pockets;
    mapping(uint256 pocketId => mapping(bytes32 orderId => Payment)) private _payments;

    event PocketCreated(
        uint256 indexed pocketId,
        address indexed owner,
        address indexed agent,
        uint256 perPaymentCap,
        uint256 dailyCap,
        uint64 expiresAt
    );
    event PocketFunded(uint256 indexed pocketId, address indexed from, uint256 amount);
    event PocketPaid(
        uint256 indexed pocketId, address indexed agent, address indexed merchant, bytes32 orderId, uint256 amount
    );
    event PocketCapsUpdated(uint256 indexed pocketId, uint256 perPaymentCap, uint256 dailyCap);
    event PocketPaused(uint256 indexed pocketId, bool paused);
    event PocketRevoked(uint256 indexed pocketId);
    event PocketWithdrawn(uint256 indexed pocketId, address indexed owner, uint256 amount);

    error PocketNotFound(uint256 pocketId);
    error OnlyOwner(uint256 pocketId);
    error OnlyAgent(uint256 pocketId);
    error PocketIsRevoked(uint256 pocketId);
    error PocketIsPaused(uint256 pocketId);
    error PocketExpired(uint256 pocketId);
    error InvalidCaps();
    error ExceedsPerPaymentCap(uint256 amount, uint256 cap);
    error ExceedsDailyCap(uint256 amount, uint256 remainingToday);
    error InsufficientBalance(uint256 amount, uint256 balance);
    error OrderAlreadyPaid(uint256 pocketId, bytes32 orderId);
    error IntentExpired(uint256 deadline);
    error InvalidSignature();
    error ZeroAmount();
    error ZeroAddress();

    constructor(IERC20 token_) EIP712("AgentPocket", "1") {
        if (address(token_) == address(0)) revert ZeroAddress();
        token = token_;
    }

    // ---------- owner actions ----------

    /// @notice Create a pocket for `agent` with the given guardrails. Returns the pocket id.
    /// @param expiresAt Unix time after which the agent can no longer pay. Must be in the future.
    function createPocket(address agent, uint256 perPaymentCap, uint256 dailyCap, uint64 expiresAt)
        external
        returns (uint256 pocketId)
    {
        if (agent == address(0)) revert ZeroAddress();
        _validateCaps(perPaymentCap, dailyCap);
        if (expiresAt <= block.timestamp) revert PocketExpired(0);

        pocketId = _pockets.length;
        _pockets.push(
            Pocket({
                owner: msg.sender,
                agent: agent,
                perPaymentCap: perPaymentCap,
                dailyCap: dailyCap,
                expiresAt: expiresAt,
                paused: false,
                revoked: false,
                balance: 0,
                spentToday: 0,
                dayIndex: _today()
            })
        );
        emit PocketCreated(pocketId, msg.sender, agent, perPaymentCap, dailyCap, expiresAt);
    }

    /// @notice Fund a pocket you own. The tokens move from you into this contract and are
    ///         accounted to the pocket; the agent can only spend them within the caps.
    function fund(uint256 pocketId, uint256 amount) external {
        Pocket storage p = _get(pocketId);
        if (msg.sender != p.owner) revert OnlyOwner(pocketId);
        if (amount == 0) revert ZeroAmount();
        p.balance += amount;
        emit PocketFunded(pocketId, msg.sender, amount);
        token.safeTransferFrom(msg.sender, address(this), amount);
    }

    /// @notice Change the caps of a pocket you own. Tightening them takes effect at once.
    function updateCaps(uint256 pocketId, uint256 perPaymentCap, uint256 dailyCap) external {
        Pocket storage p = _get(pocketId);
        if (msg.sender != p.owner) revert OnlyOwner(pocketId);
        _validateCaps(perPaymentCap, dailyCap);
        p.perPaymentCap = perPaymentCap;
        p.dailyCap = dailyCap;
        emit PocketCapsUpdated(pocketId, perPaymentCap, dailyCap);
    }

    /// @notice Pause or unpause a pocket you own. A paused pocket cannot pay out.
    function setPaused(uint256 pocketId, bool paused) external {
        Pocket storage p = _get(pocketId);
        if (msg.sender != p.owner) revert OnlyOwner(pocketId);
        p.paused = paused;
        emit PocketPaused(pocketId, paused);
    }

    /// @notice Revoke a pocket you own, permanently. The agent can never pay from it again.
    ///         Withdrawing the remainder still works after revoking.
    function revoke(uint256 pocketId) external {
        Pocket storage p = _get(pocketId);
        if (msg.sender != p.owner) revert OnlyOwner(pocketId);
        p.revoked = true;
        emit PocketRevoked(pocketId);
    }

    /// @notice Withdraw `amount` of the pocket's remaining balance back to you, the owner.
    ///         Always available — even while the pocket is paused, revoked or expired.
    function withdraw(uint256 pocketId, uint256 amount) external {
        Pocket storage p = _get(pocketId);
        if (msg.sender != p.owner) revert OnlyOwner(pocketId);
        if (amount == 0) revert ZeroAmount();
        if (amount > p.balance) revert InsufficientBalance(amount, p.balance);
        p.balance -= amount;
        emit PocketWithdrawn(pocketId, msg.sender, amount);
        token.safeTransfer(msg.sender, amount);
    }

    /// @notice Withdraw the pocket's whole remaining balance back to you, the owner.
    function withdrawAll(uint256 pocketId) external {
        Pocket storage p = _get(pocketId);
        if (msg.sender != p.owner) revert OnlyOwner(pocketId);
        uint256 amount = p.balance;
        if (amount == 0) revert ZeroAmount();
        p.balance = 0;
        emit PocketWithdrawn(pocketId, msg.sender, amount);
        token.safeTransfer(msg.sender, amount);
    }

    // ---------- agent payments ----------

    /// @notice Pay `amount` to `merchant` for `orderId` out of pocket `pocketId`.
    ///         Only the pocket's agent can call this. All guardrails are enforced here.
    function pay(uint256 pocketId, address merchant, uint256 amount, bytes32 orderId) external {
        Pocket storage p = _get(pocketId);
        if (msg.sender != p.agent) revert OnlyAgent(pocketId);
        _pay(p, pocketId, merchant, amount, orderId);
    }

    /// @notice Pay with an EIP-712 PayIntent signed by the pocket's agent. Anyone may submit
    ///         it (relayer, merchant, owner); the agent needs no gas and the signature fixes
    ///         the pocket, merchant, amount and order, so a relayer cannot alter any of them.
    function payWithIntent(
        uint256 pocketId,
        address merchant,
        uint256 amount,
        bytes32 orderId,
        uint256 deadline,
        uint8 v,
        bytes32 r,
        bytes32 s
    ) external {
        Pocket storage p = _get(pocketId);
        if (block.timestamp > deadline) revert IntentExpired(deadline);
        bytes32 structHash = keccak256(abi.encode(PAY_INTENT_TYPEHASH, pocketId, merchant, amount, orderId, deadline));
        bytes32 digest = _hashTypedDataV4(structHash);
        if (ECDSA.recover(digest, v, r, s) != p.agent) revert InvalidSignature();
        _pay(p, pocketId, merchant, amount, orderId);
    }

    // ---------- views ----------

    function pocketCount() external view returns (uint256) {
        return _pockets.length;
    }

    function pocketOf(uint256 pocketId) external view returns (Pocket memory) {
        return _get(pocketId);
    }

    /// @notice What the agent has spent in the current UTC day (0 once the day has rolled over).
    function spentTodayOf(uint256 pocketId) external view returns (uint256) {
        Pocket storage p = _get(pocketId);
        return p.dayIndex == _today() ? p.spentToday : 0;
    }

    /// @notice The recorded payment for an order, if any. `paidAt` is 0 for unpaid orders.
    function paymentOf(uint256 pocketId, bytes32 orderId) external view returns (Payment memory) {
        _get(pocketId);
        return _payments[pocketId][orderId];
    }

    function isPaid(uint256 pocketId, bytes32 orderId) external view returns (bool) {
        _get(pocketId);
        return _payments[pocketId][orderId].paidAt != 0;
    }

    /// @notice The EIP-712 domain separator for PayIntent signatures on this contract.
    // solhint-disable-next-line func-name-mixedcase
    function DOMAIN_SEPARATOR() external view returns (bytes32) {
        return _domainSeparatorV4();
    }

    // ---------- internals ----------

    function _pay(Pocket storage p, uint256 pocketId, address merchant, uint256 amount, bytes32 orderId) private {
        if (merchant == address(0)) revert ZeroAddress();
        if (amount == 0) revert ZeroAmount();
        if (p.revoked) revert PocketIsRevoked(pocketId);
        if (p.paused) revert PocketIsPaused(pocketId);
        if (block.timestamp >= p.expiresAt) revert PocketExpired(pocketId);
        if (amount > p.perPaymentCap) revert ExceedsPerPaymentCap(amount, p.perPaymentCap);

        uint64 today = _today();
        if (p.dayIndex != today) {
            p.dayIndex = today;
            p.spentToday = 0;
        }
        uint256 remainingToday = p.dailyCap - p.spentToday;
        if (amount > remainingToday) revert ExceedsDailyCap(amount, remainingToday);
        if (amount > p.balance) revert InsufficientBalance(amount, p.balance);
        if (_payments[pocketId][orderId].paidAt != 0) revert OrderAlreadyPaid(pocketId, orderId);

        p.spentToday += amount;
        p.balance -= amount;
        _payments[pocketId][orderId] = Payment({merchant: merchant, amount: amount, paidAt: uint64(block.timestamp)});
        emit PocketPaid(pocketId, p.agent, merchant, orderId, amount);
        token.safeTransfer(merchant, amount);
    }

    function _get(uint256 pocketId) private view returns (Pocket storage) {
        if (pocketId >= _pockets.length) revert PocketNotFound(pocketId);
        return _pockets[pocketId];
    }

    function _validateCaps(uint256 perPaymentCap, uint256 dailyCap) private pure {
        if (perPaymentCap == 0 || dailyCap == 0 || perPaymentCap > dailyCap) revert InvalidCaps();
    }

    function _today() private view returns (uint64) {
        return uint64(block.timestamp / 1 days);
    }
}

import { parseAbi, type Address } from "viem";

/** tUSD8 on Aevum testnet: a USDC-style token (FiatTokenV2) with 6 decimals, EIP-2612 and EIP-3009. */
export const TUSD8_ADDRESS: Address = "0x456569838f1d43009A91ebA4263147Afd7233483";
export const TUSD8_DECIMALS = 6;

/** EIP-712 domain of tUSD8. MockUSD8 (local) uses the same name and version. */
export function tusd8Domain(chainId: number, verifyingContract: Address) {
  return { name: "tUSD8", version: "2", chainId, verifyingContract } as const;
}

export const erc20Abi = parseAbi([
  "function name() view returns (string)",
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
  "function balanceOf(address) view returns (uint256)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 amount) returns (bool)",
  "function transfer(address to, uint256 amount) returns (bool)",
  "event Transfer(address indexed from, address indexed to, uint256 value)",
]);

export const eip3009Abi = parseAbi([
  "function authorizationState(address authorizer, bytes32 nonce) view returns (bool)",
  "function transferWithAuthorization(address from, address to, uint256 value, uint256 validAfter, uint256 validBefore, bytes32 nonce, uint8 v, bytes32 r, bytes32 s)",
  "function receiveWithAuthorization(address from, address to, uint256 value, uint256 validAfter, uint256 validBefore, bytes32 nonce, uint8 v, bytes32 r, bytes32 s)",
]);

/** ABI of contracts/src/Checkout.sol. */
export const checkoutAbi = parseAbi([
  "function token() view returns (address)",
  "function merchant() view returns (address)",
  "function pay(bytes32 orderId, uint256 amount)",
  "function payWithAuthorization(bytes32 orderId, address from, uint256 amount, uint256 validAfter, uint256 validBefore, uint8 v, bytes32 r, bytes32 s)",
  "function authorizationNonce(bytes32 orderId) view returns (bytes32)",
  "function isPaid(bytes32 orderId) view returns (bool)",
  "function paymentOf(bytes32 orderId) view returns ((address payer, uint64 paidAt, uint256 amount))",
  "event Paid(bytes32 indexed orderId, address indexed payer, uint256 amount)",
  "error AlreadyPaid(bytes32 orderId)",
  "error ZeroAmount()",
  "error ZeroAddress()",
]);

/** ABI of contracts/src/AgentPocket.sol: spending-capped payment pockets for AI agents. */
export const agentPocketAbi = parseAbi([
  "function token() view returns (address)",
  "function createPocket(address agent, uint256 perPaymentCap, uint256 dailyCap, uint64 expiresAt) returns (uint256 pocketId)",
  "function fund(uint256 pocketId, uint256 amount)",
  "function pay(uint256 pocketId, address merchant, uint256 amount, bytes32 orderId)",
  "function payWithIntent(uint256 pocketId, address merchant, uint256 amount, bytes32 orderId, uint256 deadline, uint8 v, bytes32 r, bytes32 s)",
  "function updateCaps(uint256 pocketId, uint256 perPaymentCap, uint256 dailyCap)",
  "function setPaused(uint256 pocketId, bool paused)",
  "function revoke(uint256 pocketId)",
  "function withdraw(uint256 pocketId, uint256 amount)",
  "function withdrawAll(uint256 pocketId)",
  "function pocketCount() view returns (uint256)",
  "function pocketOf(uint256 pocketId) view returns ((address owner, address agent, uint256 perPaymentCap, uint256 dailyCap, uint64 expiresAt, bool paused, bool revoked, uint256 balance, uint256 spentToday, uint64 dayIndex))",
  "function spentTodayOf(uint256 pocketId) view returns (uint256)",
  "function isPaid(uint256 pocketId, bytes32 orderId) view returns (bool)",
  "function paymentOf(uint256 pocketId, bytes32 orderId) view returns ((address merchant, uint256 amount, uint64 paidAt))",
  "event PocketCreated(uint256 indexed pocketId, address indexed owner, address indexed agent, uint256 perPaymentCap, uint256 dailyCap, uint64 expiresAt)",
  "event PocketFunded(uint256 indexed pocketId, address indexed from, uint256 amount)",
  "event PocketPaid(uint256 indexed pocketId, address indexed agent, address indexed merchant, bytes32 orderId, uint256 amount)",
  "event PocketCapsUpdated(uint256 indexed pocketId, uint256 perPaymentCap, uint256 dailyCap)",
  "event PocketPaused(uint256 indexed pocketId, bool paused)",
  "event PocketRevoked(uint256 indexed pocketId)",
  "event PocketWithdrawn(uint256 indexed pocketId, address indexed owner, uint256 amount)",
  "error PocketNotFound(uint256 pocketId)",
  "error OnlyOwner(uint256 pocketId)",
  "error OnlyAgent(uint256 pocketId)",
  "error PocketIsRevoked(uint256 pocketId)",
  "error PocketIsPaused(uint256 pocketId)",
  "error PocketExpired(uint256 pocketId)",
  "error InvalidCaps()",
  "error ExceedsPerPaymentCap(uint256 amount, uint256 cap)",
  "error ExceedsDailyCap(uint256 amount, uint256 remainingToday)",
  "error InsufficientBalance(uint256 amount, uint256 balance)",
  "error OrderAlreadyPaid(uint256 pocketId, bytes32 orderId)",
  "error IntentExpired(uint256 deadline)",
  "error InvalidSignature()",
  "error ZeroAmount()",
  "error ZeroAddress()",
]);

/** One AgentPocket pocket, as returned by `pocketOf`. */
export interface Pocket {
  owner: Address;
  agent: Address;
  perPaymentCap: bigint;
  dailyCap: bigint;
  expiresAt: bigint;
  paused: boolean;
  revoked: boolean;
  balance: bigint;
  spentToday: bigint;
  dayIndex: bigint;
}

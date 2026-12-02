import type { Address, Hex } from "viem";

/** EIP-712 types for the PayIntent an agent signs to pay out of an AgentPocket. */
export const payIntentTypes = {
  PayIntent: [
    { name: "pocketId", type: "uint256" },
    { name: "merchant", type: "address" },
    { name: "amount", type: "uint256" },
    { name: "orderId", type: "bytes32" },
    { name: "deadline", type: "uint256" },
  ],
} as const;

export interface PayIntent {
  pocketId: bigint;
  merchant: Address;
  amount: bigint;
  orderId: Hex;
  /** Unix seconds. The intent cannot be submitted after this time. */
  deadline: bigint;
}

/**
 * Typed data for `signTypedData` (viem / wagmi). The domain is the AgentPocket contract
 * itself (EIP712 name "AgentPocket", version "1"), so a signature is only ever valid for
 * one deployment on one chain.
 *
 *   const sig = await walletClient.signTypedData({ account, ...agentPocketTypedData(chainId, pocket, intent) })
 */
export function agentPocketTypedData(chainId: number, pocket: Address, message: PayIntent) {
  return {
    domain: { name: "AgentPocket", version: "1", chainId, verifyingContract: pocket },
    types: payIntentTypes,
    primaryType: "PayIntent" as const,
    message,
  };
}

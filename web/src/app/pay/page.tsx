"use client";

import { agentPocketAbi, type Pocket } from "@aevum-kit/aevum";
import { useEffect, useState } from "react";
import { formatUnits, isAddress, parseUnits, type Address, type Hash, type Hex } from "viem";
import { useAccount, useConfig, useReadContract } from "wagmi";
import { simulateContract, waitForTransactionReceipt, writeContract } from "wagmi/actions";
import { useToken } from "@/components/useToken";
import { useNetwork } from "@/lib/network";
import { explain } from "@/lib/errors";
import { newOrderId, orderLabel, short } from "@/lib/order";

type Phase = "idle" | "working" | "done" | "error";

export default function PayPage() {
  const { net } = useNetwork();
  const appChain = net.chain;
  const pocketAddress = net.pocket;
  const config = useConfig();
  const { address, isConnected, chainId } = useAccount();
  const onChain = isConnected && chainId === appChain.id;
  const token = useToken();

  const [idStr, setIdStr] = useState("0");
  const [merchant, setMerchant] = useState("");
  const [amountStr, setAmountStr] = useState("1.00");
  const [orderId, setOrderId] = useState<Hex | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<string | null>(null);
  const [txHash, setTxHash] = useState<Hash | null>(null);

  useEffect(() => setOrderId(newOrderId()), []);

  const idValid = /^\d+$/.test(idStr.trim());
  const pocketQuery = useReadContract({
    address: pocketAddress,
    abi: agentPocketAbi,
    functionName: "pocketOf",
    args: idValid ? [BigInt(idStr.trim())] : undefined,
    chainId: appChain.id,
    query: { enabled: Boolean(pocketAddress) && idValid },
  });
  const spentQuery = useReadContract({
    address: pocketAddress,
    abi: agentPocketAbi,
    functionName: "spentTodayOf",
    args: idValid ? [BigInt(idStr.trim())] : undefined,
    chainId: appChain.id,
    query: { enabled: Boolean(pocketAddress) && idValid },
  });

  const p = pocketQuery.data as Pocket | undefined;
  const spent = (spentQuery.data as bigint | undefined) ?? 0n;
  const isAgent = Boolean(address && p && address.toLowerCase() === p.agent.toLowerCase());
  const nowSec = BigInt(Math.floor(Date.now() / 1000));
  const expired = p ? nowSec >= p.expiresAt : false;
  const remainingToday = p ? p.dailyCap - spent : 0n;
  const maxPayable = p ? [p.perPaymentCap, remainingToday, p.balance].reduce((a, b) => (b < a ? b : a)) : 0n;

  let amount: bigint | null = null;
  try {
    amount = amountStr.trim() ? parseUnits(amountStr.trim(), token.decimals) : null;
  } catch {
    amount = null;
  }
  const amountOk = amount !== null && amount > 0n && amount <= maxPayable;
  const canPay =
    onChain && Boolean(pocketAddress) && Boolean(p) && isAgent && !p!.paused && !p!.revoked && !expired && isAddress(merchant.trim()) && amountOk && phase !== "working";

  async function onPay() {
    if (!address || !pocketAddress || !p || !orderId || amount === null) return;
    setPhase("working");
    setError(null);
    setTxHash(null);
    try {
      // Simulate first: a cap violation shows up here with its reason, before the wallet asks for gas.
      const { request } = await simulateContract(config, {
        account: address,
        address: pocketAddress,
        abi: agentPocketAbi,
        functionName: "pay",
        args: [BigInt(idStr.trim()), merchant.trim() as Address, amount, orderId],
        chainId: appChain.id,
      });
      const hash = await writeContract(config, request);
      setTxHash(hash);
      const receipt = await waitForTransactionReceipt(config, { hash, chainId: appChain.id });
      if (receipt.status !== "success") throw new Error("The transaction reverted on chain. Nothing was charged.");
      setPhase("done");
      setOrderId(newOrderId());
      await Promise.all([pocketQuery.refetch(), spentQuery.refetch()]);
    } catch (e) {
      setError(explain(e));
      setPhase("error");
    }
  }

  return (
    <main className="shell">
      <div className="page-head">
        <div>
          <p className="eyebrow">Agent · AgentPocket</p>
          <h1>Pay from a pocket</h1>
          <p className="lede">
            The connected wallet must be the pocket&apos;s agent. Payments only go through inside the owner&apos;s caps — try to pay more
            than the cap and the contract itself says no.
          </p>
        </div>
      </div>

      {!pocketAddress ? (
        <div className="card empty">
          No AgentPocket configured for {net.label}. Set <code>NEXT_PUBLIC_POCKET_{net.key.toUpperCase()}</code> in{" "}
          <code>web/.env.local</code>.
        </div>
      ) : (
        <div className="row">
          <section className="card stack" aria-label="Pocket" style={{ flex: "1 1 340px" }}>
            <label className="stack" style={{ gap: 6 }}>
              <span className="fine">Pocket ID</span>
              <input className="field" inputMode="numeric" value={idStr} onChange={(e) => setIdStr(e.target.value)} />
            </label>
            {pocketQuery.isError && (
              <div className="notice bad" role="alert">
                <strong>No such pocket</strong>
                <span>That pocket ID doesn&apos;t exist on this contract.</span>
              </div>
            )}
            {p && (
              <>
                <dl className="kv" style={{ fontSize: 13 }}>
                  <dt>Agent</dt>
                  <dd>
                    {short(p.agent)} {isAgent ? "(you)" : ""}
                  </dd>
                  <dt>Owner</dt>
                  <dd>{short(p.owner)}</dd>
                  <dt>Balance</dt>
                  <dd>
                    {formatUnits(p.balance, token.decimals)} {token.symbol}
                  </dd>
                  <dt>Per-payment cap</dt>
                  <dd>
                    {formatUnits(p.perPaymentCap, token.decimals)} {token.symbol}
                  </dd>
                  <dt>Left today</dt>
                  <dd>
                    {formatUnits(remainingToday, token.decimals)} {token.symbol}
                  </dd>
                  <dt>Max this payment</dt>
                  <dd>
                    {formatUnits(maxPayable, token.decimals)} {token.symbol}
                  </dd>
                  <dt>Expires</dt>
                  <dd>{new Date(Number(p.expiresAt) * 1000).toLocaleString()}</dd>
                </dl>
                {p.revoked && (
                  <div className="notice bad" role="status">
                    <strong>Revoked</strong>
                    <span>The owner revoked this pocket. It can never pay again.</span>
                  </div>
                )}
                {p.paused && !p.revoked && (
                  <div className="notice warn" role="status">
                    <strong>Paused</strong>
                    <span>The owner paused this pocket. Payments are blocked until it is unpaused.</span>
                  </div>
                )}
                {expired && !p.revoked && (
                  <div className="notice warn" role="status">
                    <strong>Expired</strong>
                    <span>This pocket&apos;s expiry has passed.</span>
                  </div>
                )}
                {address && !isAgent && (
                  <div className="notice warn" role="status">
                    <strong>Not the agent</strong>
                    <span>Only the pocket&apos;s agent can pay from it. Connect {short(p.agent)} to pay.</span>
                  </div>
                )}
              </>
            )}
          </section>

          <section className="card stack" aria-label="Payment" style={{ flex: "1.3 1 420px" }}>
            <label className="stack" style={{ gap: 6 }}>
              <span className="fine">Merchant address</span>
              <input className="field" placeholder="0x…" value={merchant} onChange={(e) => setMerchant(e.target.value)} />
            </label>
            <label className="stack" style={{ gap: 6 }}>
              <span className="fine">Amount ({token.symbol})</span>
              <input className="field" inputMode="decimal" value={amountStr} onChange={(e) => setAmountStr(e.target.value)} />
            </label>
            <div className="row-between">
              <span className="fine">
                Order <span className="mono">{orderId ? orderLabel(orderId) : "…"}</span> — paid once, never twice.
              </span>
              <button type="button" className="btn small secondary" onClick={() => setOrderId(newOrderId())}>
                New order
              </button>
            </div>

            {error && (
              <div className="notice bad" role="alert">
                <strong>Payment didn&apos;t go through</strong>
                <span>{error}</span>
              </div>
            )}
            {phase === "done" && txHash && (
              <div className="notice good" role="status">
                <strong>
                  Paid {amountStr} {token.symbol} from pocket #{idStr.trim()}.
                </strong>
                <span>It is in the audit trail on the Pocket page.</span>
              </div>
            )}

            <button type="button" className="btn big block" disabled={!canPay} onClick={() => void onPay()}>
              {phase === "working" ? "Check your wallet…" : `Pay ${amountStr || "…"} ${token.symbol}`}
            </button>
            <p className="fine">
              Agents that run without a wallet UI can instead sign an EIP-712 PayIntent and let anyone relay it — the contract verifies the
              signature and enforces the same caps (<code>payWithIntent</code>).
            </p>
          </section>
        </div>
      )}
    </main>
  );
}

"use client";

import { agentPocketAbi, erc20Abi, getLogsChunked, type Pocket } from "@aevum-kit/aevum";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { formatUnits, getAbiItem, isAddress, parseUnits, type Address, type PublicClient } from "viem";
import { useAccount, useConfig, usePublicClient, useReadContract } from "wagmi";
import { readContract, waitForTransactionReceipt, writeContract } from "wagmi/actions";
import { useToken } from "@/components/useToken";
import { useNetwork } from "@/lib/network";
import { explain } from "@/lib/errors";
import { short } from "@/lib/order";

type Phase = "idle" | "working" | "error";

function statusOf(p: Pocket): { label: string; bad?: boolean } {
  if (p.revoked) return { label: "Revoked", bad: true };
  if (p.paused) return { label: "Paused", bad: true };
  if (BigInt(Math.floor(Date.now() / 1000)) >= p.expiresAt) return { label: "Expired", bad: true };
  return { label: "Active" };
}

function fmt(v: bigint, decimals: number): string {
  return formatUnits(v, decimals);
}

export default function PocketPage() {
  const { net } = useNetwork();
  const appChain = net.chain;
  const pocketAddress = net.pocket;
  const { address, isConnected, chainId } = useAccount();
  const onChain = isConnected && chainId === appChain.id;
  const token = useToken();

  const count = useReadContract({
    address: pocketAddress,
    abi: agentPocketAbi,
    functionName: "pocketCount",
    chainId: appChain.id,
    query: { enabled: Boolean(pocketAddress) },
  });
  const total = Number(count.data ?? 0n);
  const ids = Array.from({ length: Math.min(total, 50) }, (_, i) => total - 1 - i);

  return (
    <main className="shell">
      <div className="page-head">
        <div>
          <p className="eyebrow">Owner · AgentPocket</p>
          <h1>Your agents&apos; pockets</h1>
          <p className="lede">
            Create a pocket for an agent, fund it, and set the guardrails: a per-payment cap, a daily cap and an expiry. The contract
            enforces them. Pause or revoke at any time, and withdraw whatever is left.
          </p>
        </div>
        {pocketAddress && (
          <div className="score">
            <span className="score-num">{total}</span>
            <span className="fine">pockets created</span>
          </div>
        )}
      </div>

      {!pocketAddress ? (
        <div className="card empty">
          No AgentPocket configured for {net.label}. Set <code>NEXT_PUBLIC_POCKET_{net.key.toUpperCase()}</code> in{" "}
          <code>web/.env.local</code> (printed by the deploy commands).
        </div>
      ) : (
        <div className="stack">
          <CreatePocket pocketAddress={pocketAddress} onChain={onChain} onCreated={() => void count.refetch()} />
          {!isConnected && (
            <div className="notice warn" role="status">
              <strong>Connect the owner wallet</strong>
              <span>Your pockets appear below once the wallet that created them is connected.</span>
            </div>
          )}
          {ids.map((id) => (
            <PocketCard key={id} id={id} pocketAddress={pocketAddress} onChain={onChain} />
          ))}
          {total === 0 && <div className="card empty">No pockets yet. Create the first one above.</div>}
          <PocketActivity pocketAddress={pocketAddress} />
        </div>
      )}
    </main>
  );
}

function CreatePocket({
  pocketAddress,
  onChain,
  onCreated,
}: {
  pocketAddress: Address;
  onChain: boolean;
  onCreated: () => void;
}) {
  const { net } = useNetwork();
  const config = useConfig();
  const { address } = useAccount();
  const token = useToken();
  const [agent, setAgent] = useState("");
  const [perPayment, setPerPayment] = useState("10");
  const [daily, setDaily] = useState("25");
  const [days, setDays] = useState("7");
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<string | null>(null);
  const [createdId, setCreatedId] = useState<bigint | null>(null);

  const valid =
    isAddress(agent.trim()) &&
    Number(perPayment) > 0 &&
    Number(daily) >= Number(perPayment) &&
    Number.isInteger(Number(days)) &&
    Number(days) > 0;

  async function onCreate() {
    if (!address || !valid) return;
    setPhase("working");
    setError(null);
    setCreatedId(null);
    try {
      const before = await readContract(config, {
        address: pocketAddress,
        abi: agentPocketAbi,
        functionName: "pocketCount",
        chainId: net.chain.id,
      });
      const expiresAt = BigInt(Math.floor(Date.now() / 1000) + Number(days) * 86_400);
      const hash = await writeContract(config, {
        address: pocketAddress,
        abi: agentPocketAbi,
        functionName: "createPocket",
        args: [agent.trim() as Address, parseUnits(perPayment, token.decimals), parseUnits(daily, token.decimals), expiresAt],
        chainId: net.chain.id,
      });
      const receipt = await waitForTransactionReceipt(config, { hash, chainId: net.chain.id });
      if (receipt.status !== "success") throw new Error("The transaction reverted on chain.");
      setCreatedId(before);
      setPhase("idle");
      onCreated();
    } catch (e) {
      setError(explain(e));
      setPhase("error");
    }
  }

  return (
    <section className="card stack" aria-label="Create a pocket">
      <div>
        <h2>Create a pocket</h2>
        <p className="sub">The agent can pay merchants from this pocket, but never beyond these limits.</p>
      </div>
      <div className="row">
        <label className="stack" style={{ gap: 6, flex: "2 1 320px" }}>
          <span className="fine">Agent address</span>
          <input className="field" placeholder="0x…" value={agent} onChange={(e) => setAgent(e.target.value)} />
        </label>
        <label className="stack" style={{ gap: 6, flex: "1 1 120px" }}>
          <span className="fine">Per-payment cap ({token.symbol})</span>
          <input className="field" inputMode="decimal" value={perPayment} onChange={(e) => setPerPayment(e.target.value)} />
        </label>
        <label className="stack" style={{ gap: 6, flex: "1 1 120px" }}>
          <span className="fine">Daily cap ({token.symbol})</span>
          <input className="field" inputMode="decimal" value={daily} onChange={(e) => setDaily(e.target.value)} />
        </label>
        <label className="stack" style={{ gap: 6, flex: "1 1 100px" }}>
          <span className="fine">Expires in (days)</span>
          <input className="field" inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value)} />
        </label>
      </div>
      {error && (
        <div className="notice bad" role="alert">
          <strong>Couldn&apos;t create the pocket</strong>
          <span>{error}</span>
        </div>
      )}
      {createdId !== null && (
        <div className="notice good" role="status">
          <strong>Pocket #{createdId.toString()} created.</strong>
          <span>Fund it from its card below so the agent can start paying.</span>
        </div>
      )}
      <div>
        <button type="button" className="btn" disabled={!onChain || !valid || phase === "working"} onClick={() => void onCreate()}>
          {phase === "working" ? "Check your wallet…" : "Create pocket"}
        </button>
      </div>
    </section>
  );
}

function PocketCard({ id, pocketAddress, onChain }: { id: number; pocketAddress: Address; onChain: boolean }) {
  const { net } = useNetwork();
  const config = useConfig();
  const { address } = useAccount();
  const token = useToken();
  const [fundAmount, setFundAmount] = useState("50");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [armRevoke, setArmRevoke] = useState(false);

  const pocketQuery = useReadContract({
    address: pocketAddress,
    abi: agentPocketAbi,
    functionName: "pocketOf",
    args: [BigInt(id)],
    chainId: net.chain.id,
  });
  const spentQuery = useReadContract({
    address: pocketAddress,
    abi: agentPocketAbi,
    functionName: "spentTodayOf",
    args: [BigInt(id)],
    chainId: net.chain.id,
  });
  const p = pocketQuery.data as Pocket | undefined;
  if (!p) return null;
  if (!address || p.owner.toLowerCase() !== address.toLowerCase()) return null;

  const spent = (spentQuery.data as bigint | undefined) ?? 0n;
  const status = statusOf(p);

  async function run(label: string, fn: () => Promise<void>) {
    setBusy(label);
    setError(null);
    try {
      await fn();
      await Promise.all([pocketQuery.refetch(), spentQuery.refetch()]);
    } catch (e) {
      setError(explain(e));
    } finally {
      setBusy(null);
    }
  }

  async function onFund() {
    if (!address || !token.address) return;
    const amount = parseUnits(fundAmount || "0", token.decimals);
    if (amount <= 0n) return;
    await run("fund", async () => {
      const allowance = await readContract(config, {
        address: token.address!,
        abi: erc20Abi,
        functionName: "allowance",
        args: [address, pocketAddress],
        chainId: net.chain.id,
      });
      if (allowance < amount) {
        const approveHash = await writeContract(config, {
          address: token.address!,
          abi: erc20Abi,
          functionName: "approve",
          args: [pocketAddress, amount],
          chainId: net.chain.id,
        });
        await waitForTransactionReceipt(config, { hash: approveHash, chainId: net.chain.id });
      }
      const hash = await writeContract(config, {
        address: pocketAddress,
        abi: agentPocketAbi,
        functionName: "fund",
        args: [BigInt(id), amount],
        chainId: net.chain.id,
      });
      await waitForTransactionReceipt(config, { hash, chainId: net.chain.id });
    });
  }

  const onTogglePause = () =>
    run("pause", async () => {
      const hash = await writeContract(config, {
        address: pocketAddress,
        abi: agentPocketAbi,
        functionName: "setPaused",
        args: [BigInt(id), !p.paused],
        chainId: net.chain.id,
      });
      await waitForTransactionReceipt(config, { hash, chainId: net.chain.id });
    });

  const onRevoke = () =>
    run("revoke", async () => {
      const hash = await writeContract(config, {
        address: pocketAddress,
        abi: agentPocketAbi,
        functionName: "revoke",
        args: [BigInt(id)],
        chainId: net.chain.id,
      });
      await waitForTransactionReceipt(config, { hash, chainId: net.chain.id });
      setArmRevoke(false);
    });

  const onWithdrawAll = () =>
    run("withdraw", async () => {
      const hash = await writeContract(config, {
        address: pocketAddress,
        abi: agentPocketAbi,
        functionName: "withdrawAll",
        args: [BigInt(id)],
        chainId: net.chain.id,
      });
      await waitForTransactionReceipt(config, { hash, chainId: net.chain.id });
    });

  return (
    <section className="card stack" aria-label={`Pocket ${id}`}>
      <div className="row-between">
        <h2>Pocket #{id}</h2>
        <span className="pill">
          <span className={`dot ${status.bad ? "bad" : ""}`} aria-hidden="true" />
          {status.label}
        </span>
      </div>
      <dl className="kv">
        <dt>Agent</dt>
        <dd>{short(p.agent)}</dd>
        <dt>Balance</dt>
        <dd>
          {fmt(p.balance, token.decimals)} {token.symbol}
        </dd>
        <dt>Spent today</dt>
        <dd>
          {fmt(spent, token.decimals)} / {fmt(p.dailyCap, token.decimals)} {token.symbol}
        </dd>
        <dt>Per-payment cap</dt>
        <dd>
          {fmt(p.perPaymentCap, token.decimals)} {token.symbol}
        </dd>
        <dt>Expires</dt>
        <dd>{new Date(Number(p.expiresAt) * 1000).toLocaleString()}</dd>
      </dl>

      {error && (
        <div className="notice bad" role="alert">
          <strong>That didn&apos;t go through</strong>
          <span>{error}</span>
        </div>
      )}

      <div className="row" style={{ alignItems: "flex-end" }}>
        <label className="stack" style={{ gap: 6, flex: "1 1 160px" }}>
          <span className="fine">Fund ({token.symbol})</span>
          <input className="field" inputMode="decimal" value={fundAmount} onChange={(e) => setFundAmount(e.target.value)} />
        </label>
        <button type="button" className="btn" disabled={!onChain || busy !== null} onClick={() => void onFund()}>
          {busy === "fund" ? "Check your wallet…" : "Fund"}
        </button>
        <button type="button" className="btn secondary" disabled={!onChain || busy !== null} onClick={() => void onTogglePause()}>
          {busy === "pause" ? "Working…" : p.paused ? "Unpause" : "Pause"}
        </button>
        <button
          type="button"
          className="btn secondary"
          disabled={!onChain || busy !== null || p.balance === 0n}
          onClick={() => void onWithdrawAll()}
        >
          {busy === "withdraw" ? "Working…" : "Withdraw all"}
        </button>
        {!p.revoked &&
          (armRevoke ? (
            <button type="button" className="btn warn" disabled={!onChain || busy !== null} onClick={() => void onRevoke()}>
              {busy === "revoke" ? "Working…" : "Confirm revoke"}
            </button>
          ) : (
            <button type="button" className="btn ghost" disabled={busy !== null} onClick={() => setArmRevoke(true)}>
              Revoke
            </button>
          ))}
      </div>
      <p className="fine">Revoking is permanent: the agent can never pay from this pocket again. You can still withdraw what is left.</p>
    </section>
  );
}

function PocketActivity({ pocketAddress }: { pocketAddress: Address }) {
  const { net } = useNetwork();
  const appChain = net.chain;
  const deployBlock = net.deployBlock;
  const client = usePublicClient({ chainId: appChain.id }) as PublicClient | undefined;
  const { address } = useAccount();
  const token = useToken();
  const [onlyMine, setOnlyMine] = useState(false);
  const [progress, setProgress] = useState(0);

  const logs = useQuery({
    queryKey: ["pocket-paid-logs", appChain.id, pocketAddress, onlyMine ? address : null],
    enabled: Boolean(client && pocketAddress),
    queryFn: async () => {
      const head = await client!.getBlockNumber();
      let from = head > 5_000n ? head - 5_000n + 1n : 0n;
      if (deployBlock !== undefined && deployBlock > from) from = deployBlock;
      setProgress(0);
      const result = await getLogsChunked(client!, {
        address: pocketAddress,
        event: getAbiItem({ abi: agentPocketAbi, name: "PocketPaid" }),
        args: onlyMine && address ? { agent: address } : undefined,
        fromBlock: from,
        toBlock: head,
        onProgress: (done, total) => setProgress(total ? Number((done * 100n) / total) : 100),
      });
      return { from, head, items: [...result].reverse() };
    },
  });

  return (
    <section className="card flush" aria-label="Pocket payments">
      <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center", padding: "16px 20px", borderBottom: "1px solid var(--line)" }}>
        <h2 style={{ fontSize: 16 }}>Payment audit trail</h2>
        <label style={{ display: "inline-flex", gap: 8, alignItems: "center", marginLeft: "auto", fontSize: 14, color: "var(--text-muted)" }}>
          <input type="checkbox" checked={onlyMine} disabled={!address} onChange={(e) => setOnlyMine(e.target.checked)} />
          Only payments by my agent address
        </label>
      </div>
      {logs.isFetching && (
        <div style={{ padding: "16px 20px" }} aria-live="polite">
          <div className="progress" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}>
            <span style={{ width: `${progress}%` }} />
          </div>
          <p className="fine" style={{ marginTop: 8 }}>Scanning blocks, 1,000 at a time… {progress}%</p>
        </div>
      )}
      {logs.error && <p className="empty">Couldn&apos;t read events: {(logs.error as Error).message}</p>}
      {logs.data && logs.data.items.length === 0 && !logs.isFetching && (
        <p className="empty">No pocket payments in the scanned blocks yet. Payments appear here the moment an agent pays.</p>
      )}
      {logs.data && logs.data.items.length > 0 && (
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Pocket</th>
                <th>Agent</th>
                <th>Merchant</th>
                <th className="right">Amount</th>
                <th className="right">Block</th>
              </tr>
            </thead>
            <tbody>
              {logs.data.items.map((l) => (
                <tr key={`${l.transactionHash}-${l.logIndex}`}>
                  <td className="mono">#{l.args.pocketId?.toString()}</td>
                  <td className="mono">{short(l.args.agent ?? "")}</td>
                  <td className="mono">{short(l.args.merchant ?? "")}</td>
                  <td className="right num">
                    {formatUnits(l.args.amount ?? 0n, token.decimals)} {token.symbol}
                  </td>
                  <td className="right num">{l.blockNumber?.toString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

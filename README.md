# Aevum Starter Kit

Everything you need to build and demo a stablecoin app on **QDay Aevum testnet** (chain `44005`):

- **Contracts (Foundry):** `Checkout.sol`, a minimal pay-per-order contract with two payment modes, plus tests that run against the real tUSD8 on a local fork.
- **Web app (Next.js):** a setup checker, a checkout with standard and gasless payments, on-chain receipts and an activity feed. Connect with MetaMask, Rabby, any browser wallet, or WalletConnect.
- **TypeScript examples:** sign and relay a gasless payment, read events past the 1,000-block log limit, and check a wallet's setup.
- **`@aevum-kit/aevum`:** chain config, ABIs and helpers shared by all of the above. Import it in your own code.

Fork it, rename `Checkout` into whatever you're building (an invoice, a ticket, payroll, a pledge), and keep the plumbing.

> **Judging counts activity on Aevum.** Contracts, payments and transfers must happen on Aevum testnet. Settling only on another chain (for example x402 on Base) doesn't count.

---

## AgentPocket — our Builder Challenge entry

**A spending-capped payment pocket for AI agents.** Instead of handing an agent a wallet, an owner creates a
pocket for the agent's address and sets three guardrails: a **per-payment cap**, a **daily cap**, and an
**expiry**. The owner funds the pocket with tUSD8; the agent pays merchants from it, and the contract — not the
agent's good behaviour — enforces the limits. The owner can tighten the caps, pause the pocket instantly,
revoke it permanently, and withdraw whatever is left at any time. Every payment is recorded and emitted as an
event: a public, on-chain audit trail.

- Contract: [`contracts/src/AgentPocket.sol`](contracts/src/AgentPocket.sol) — pockets, funding, capped payments,
  pause/revoke/withdraw, plus `payWithIntent`: the agent signs an EIP-712 payment intent off-chain and anyone can
  relay it, so the agent needs no gas and a relayer cannot alter the merchant, amount or order.
- Tests: [`contracts/test/AgentPocket.t.sol`](contracts/test/AgentPocket.t.sol) (28 tests: caps, daily reset,
  expiry, revoke, roles, signed intents, accounting fuzz) and a lifecycle test against the real tUSD8 in
  [`contracts/test/fork/AgentPocketFork.t.sol`](contracts/test/fork/AgentPocketFork.t.sol). Run `make check`.
- Web: the **Pocket** page (owner: create, fund, set caps, pause/revoke, withdraw, audit trail) and the **Pay**
  page (agent: pay a merchant within the caps), alongside the kit's original Checkout demo.
- Local demo: `make fork` → `make deploy-fork` (prints `AgentPocket` next to `Checkout`) → `make deal TO=<owner>`
  → create and fund a pocket from the Pocket page or with `cast`.

AgentPocket is built on this starter kit (MIT, see `NOTICE.md`); the kit's Checkout remains as the reference demo.

---

## Live deployment — Aevum testnet (chain 44005)

Deployed 2026-12-03 from the deployer wallet `0x93B000f05c85451f066cfe8ed4bC05fc7e9CB93F` with
`make deploy-aevum`. Explorer contract verification is not available on the testnet explorer yet;
the addresses below link to the explorer, and the full source is this repository at the commit that
produced the deployment (bytecode is Shanghai-targeted, `contracts/foundry.toml`).

| Contract | Address | Deploy tx |
| --- | --- | --- |
| AgentPocket | [`0x837a153F2f8496bb87b1de649677bF7c582a0Ab2`](https://explorer-test.qday.info/address/0x837a153F2f8496bb87b1de649677bF7c582a0Ab2) | [`0xd15fae6d…`](https://explorer-test.qday.info/tx/0xd15fae6d33be1d43d294b867ff04c243bd6f90d947303672b6d604556aa4a09a) |
| Checkout (kit demo) | [`0x7025453879817a40fa1E6d4a8cecbE31EaF32499`](https://explorer-test.qday.info/address/0x7025453879817a40fa1E6d4a8cecbE31EaF32499) | [`0x0ca0aa3e…`](https://explorer-test.qday.info/tx/0x0ca0aa3e214a2e0d158bf64b52d5249013056560231eb27dc950bbb2f5e31e29) |
| tUSD8 (QDay test token) | [`0x456569838f1d43009A91ebA4263147Afd7233483`](https://explorer-test.qday.info/address/0x456569838f1d43009A91ebA4263147Afd7233483) | — |

### On-chain evidence: one full pocket lifecycle

Pocket **#0** — owner `0x93B0…93F`, agent `0x0cA0aD60fA351e0A0e66d31E68238ed13DA5bed5`,
merchant `0xFd15d2E82a17dad9A6EcdAb5bD32903595B974B7`, caps **2 tUSD8 per payment / 4 tUSD8 per day**,
expiry 2026-12-09 22:15 UTC. Every step below is a real Aevum testnet transaction:

| Step | Tx | Result |
| --- | --- | --- |
| Create pocket | [`0xbaf041ad…`](https://explorer-test.qday.info/tx/0xbaf041ad7e7ee8c01d001b7c50909a6a2dfc1252485c4e347737ca8825924f64) | Pocket #0 created |
| Fund pocket (4 tUSD8) | [`0xee410146…`](https://explorer-test.qday.info/tx/0xee410146a23c9b69c459ead82439b1f0495ddb3880d560b56b9a0a8bfb17ee7e) | Balance 4 tUSD8 |
| Agent pays 1.5 tUSD8 (in cap) | [`0xc903c07c…`](https://explorer-test.qday.info/tx/0xc903c07c0e032ed5917c4ab221ed5607412c9200765cd1504c17b79d66df82c7) | Paid; merchant +1.5 tUSD8 |
| Agent tries 2.5 tUSD8 (over cap) | — (rejected at gas estimation, nothing broadcast) | Reverts `ExceedsPerPaymentCap(2500000, 2000000)` |
| Relayed `payWithIntent` (1 tUSD8) | [`0x7ade5f4b…`](https://explorer-test.qday.info/tx/0x7ade5f4b1c25b885a9fb28e4ad666ff9759bdc9f1d288045bce60bb89f8c9264) | Agent signed off-chain, owner relayed; merchant +1 tUSD8 |
| Owner revokes the pocket | [`0x8ffd4a3f…`](https://explorer-test.qday.info/tx/0x8ffd4a3f0893bd3e0f6551640310495459f46f6c1d458b24a85324445b734bcc) | Pocket revoked permanently |
| Agent tries to pay after revoke | — (rejected at estimation) | Reverts `PocketIsRevoked(0)` |
| Owner withdraws the rest | [`0x5e2006ab…`](https://explorer-test.qday.info/tx/0x5e2006ab4573a400212b535f2ff3de9c5111d5b30496f22e0fd6e4aa9dbde98f) | Remaining 1.5 tUSD8 back to the owner |

Final state: merchant received exactly 2.5 tUSD8, the owner recovered 1.5 tUSD8, the pocket holds 0.
No payment ever exceeded a cap, and revocation stopped the agent immediately — the contract enforced
every rule, not the agent.

### Safety model (summary)

- **Custody with a ledger:** pocket funds sit in the contract, accounted per pocket, so caps bind a
  real balance; one pocket can never spend another pocket's money.
- **Caps are hard limits:** per-payment cap, daily cap with automatic UTC-day rollover, and expiry are
  checked on every payment — including relayed `payWithIntent` payments.
- **Owner stays in control:** only the owner funds, retunes, pauses, revokes and withdraws; withdrawal
  works even after pause/revoke/expiry, so funds are never trapped.
- **Agents are constrained, not trusted:** only the pocket's agent can pay; each order id pays once;
  a signed intent fixes pocket, merchant, amount, order and deadline, so a relayer cannot alter any of
  them. State updates happen before token transfers (CEI) and transfers use SafeERC20.
- **Auditability:** every creation, funding, payment, cap change, pause, revoke and withdrawal emits
  an event; the web app's Pocket page renders the `PocketPaid` trail straight from chain logs.

### Live demo (web)

The web app builds as a fully static site pointed at the deployment above
(`NEXT_PUBLIC_POCKET_AEVUM=0x837a…`, `NEXT_PUBLIC_CHECKOUT_AEVUM=0x7025…`,
`NEXT_PUBLIC_DEPLOY_BLOCK_AEVUM=4719986`). To reproduce the static demo build:

```bash
cd web
mv src/app/api /tmp/api-aside && mv src/app/receipts /tmp/receipts-aside   # server-only routes aside
NEXT_STATIC_EXPORT=1 pnpm build    # writes web/out/ (basePath /agentpocket)
mv /tmp/api-aside src/app/api && mv /tmp/receipts-aside src/app/receipts
```

The static build keeps every standard (non-gasless) flow — setup check, Pocket, Pay, Activity,
Checkout — and drops only the server-side gasless relayer and the dynamic receipt pages.
For a hosted demo, deploy `web/` to Vercel as described in
[Deploy the web app to Vercel](#deploy-the-web-app-to-vercel) with the env values above, or serve
`web/out/` from any static host under the `/agentpocket` path.

---

## Contents

- [Live deployment — Aevum testnet](#live-deployment--aevum-testnet-chain-44005)
- [Quickstart (5 minutes, no funds needed)](#quickstart-5-minutes-no-funds-needed)
- [Network details](#network-details)
- [Get test tokens](#get-test-tokens)
- [Deploy to Aevum testnet](#deploy-to-aevum-testnet)
- [Deploy the web app to Vercel](#deploy-the-web-app-to-vercel)
- [How the checkout works](#how-the-checkout-works)
- [Things that differ from Ethereum](#things-that-differ-from-ethereum)
- [Project layout](#project-layout)
- [Commands](#commands)
- [Submitting your project](#submitting-your-project)
- [FAQ](#faq)

---

## Quickstart (5 minutes, no funds needed)

You need [Node 22+](https://nodejs.org), [pnpm](https://pnpm.io/installation) and [Foundry](https://book.getfoundry.sh/getting-started/installation) (`foundryup`).

```bash
git clone --recursive https://github.com/qday-io/aevum-starter-kit.git
cd aevum-starter-kit
make install          # Solidity libs + JS packages
make check            # build, Shanghai opcode check, unit tests, fork tests
```

Run the whole app against a **local copy of Aevum**, with the real tUSD8 and free test balances:

```bash
# terminal 1: local copy of Aevum testnet on 127.0.0.1:8555 (chain 440050)
make fork

# terminal 2: deploy Checkout and give yourself test money
make deploy-fork                      # prints the Checkout address
make deal TO=<your wallet address>    # 100 tUSD8 + 10 tQDAY, on the fork only

cp web/.env.example web/.env.local
#   NEXT_PUBLIC_NETWORKS=fork,aevum
#   NEXT_PUBLIC_CHECKOUT_FORK=<address from deploy-fork>
#   RELAYER_PRIVATE_KEY=<a test key, see below>   (optional: enables gasless mode)
make dev                              # http://localhost:3000
```

Use the **Local fork / Aevum testnet** switcher in the app's header. The first time you pick the fork, your wallet offers to add "Aevum fork (local)" as a new network; after that, switching is one click and your real testnet network stays untouched.

**Why the fork has its own chain ID (440050):** it copies Aevum's state (accounts, balances, tUSD8) but anything you sign there, such as an EIP-3009 authorization or a permit, can't be replayed on the real testnet, and wallets never mix the two up. `make deploy-fork` also deploys from a random address nobody has the key to, so its contract addresses can't be claimed on the real testnet.

For a local relayer, any of anvil's [default test accounts](https://book.getfoundry.sh/anvil/#getting-started) works. Those keys are public, so the relayer refuses them on any chain but `make fork` and `make anvil`. When you add `aevum`, put a fresh test wallet's key in `RELAYER_PRIVATE_KEY` instead.

Want an empty chain instead of a fork? `make anvil` + `make deploy-local` deploys a `MockUSD8` (same decimals, EIP-712 domain and EIP-3009 functions as tUSD8) that anyone can mint with `make mint`.

---

## Network details

| | |
|---|---|
| Network | QDay Aevum Testnet |
| Chain ID | `44005` |
| RPC | `https://rpc-test.qday.info` (HTTPS only, no WebSocket) |
| Explorer | https://explorer-test.qday.info |
| Gas token | tQDAY (18 decimals) |
| Gas price | about 1 gwei. 1 tQDAY covers hundreds of contract calls. |
| EVM version | **Shanghai** |
| tUSD8 | [`0x456569838f1d43009A91ebA4263147Afd7233483`](https://explorer-test.qday.info/address/0x456569838f1d43009A91ebA4263147Afd7233483), 6 decimals, USDC-style (EIP-2612 `permit`, EIP-3009 signed transfers), EIP-712 domain `name: "tUSD8"`, `version: "2"` |
| Multicall3 | `0xcA11bde05977b3631167028862bE2a173976CA11` |

All of this is in [`packages/aevum/src/chain.ts`](packages/aevum/src/chain.ts) and [`contracts.ts`](packages/aevum/src/contracts.ts).

---

## Get test tokens

- **Discord faucet (for Builder Challenge participants):** join the [QDay Discord](https://discord.gg/bYPhjmrSfK), react ✅ in `#verify`, then run `/faucet <your address>`. You get **1 tQDAY + 5 tUSD8**, once per Discord account and once per address. No Ethereum mainnet balance needed.
- **Web faucet:** https://faucet.qday.info. Check the page for its rules.
- **Local fork:** `make deal TO=<address>` for unlimited test balances. Nothing leaves your machine.

1 tQDAY is plenty for development: deploying `Checkout` costs well under 0.01 tQDAY.

---

## Deploy to Aevum testnet

Keep your deployer key out of files and shell history. Foundry's encrypted keystore asks for the key once and a password each time:

```bash
cast wallet import aevum-deployer --interactive   # paste the key of a TEST wallet
cast wallet address --account aevum-deployer      # fund this address from the faucet

make deploy-aevum ACCOUNT=aevum-deployer          # uses real tUSD8; MERCHANT defaults to the deployer
# MERCHANT=0x... make deploy-aevum ACCOUNT=aevum-deployer   to send payments elsewhere
```

Then set `NEXT_PUBLIC_CHECKOUT_AEVUM` in `web/.env.local` and add `aevum` to `NEXT_PUBLIC_NETWORKS`.

**Putting the web app online:** see [Deploy the web app to Vercel](#deploy-the-web-app-to-vercel). The same settings apply to any other host.

> Use a wallet made only for testing. Never paste a private key into chat, an issue, or a committed file.

**Contract verification:** the explorer's verifier isn't working yet, so `forge verify-contract` will fail for now. Put your contract addresses and a link to the source (the exact commit) in your README and submission instead. The command, for when it's back:

```bash
forge verify-contract <address> src/Checkout.sol:Checkout --chain-id 44005 \
  --verifier blockscout --verifier-url https://explorer-test.qday.info/api/
```

---

## Deploy the web app to Vercel

Deploy your contract first ([above](#deploy-to-aevum-testnet)), then:

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fqday-io%2Faevum-starter-kit&root-directory=web&project-name=aevum-starter-kit&repository-name=aevum-starter-kit&env=NEXT_PUBLIC_NETWORKS%2CNEXT_PUBLIC_CHECKOUT_AEVUM%2CTRUSTED_IP_HEADER&envDefaults=%7B%22NEXT_PUBLIC_NETWORKS%22%3A%22aevum%22%2C%22TRUSTED_IP_HEADER%22%3A%22x-vercel-forwarded-for%22%7D&envDescription=Your%20Checkout%20address%20from%20%60make%20deploy-aevum%60.%20Add%20RELAYER_PRIVATE_KEY%20later%20in%20Project%20Settings%20to%20turn%20on%20gasless%20checkout.&envLink=https%3A%2F%2Fgithub.com%2Fqday-io%2Faevum-starter-kit%23deploy-the-web-app-to-vercel)

The button copies this repo into your GitHub account and creates a Vercel project with **Root Directory** `web`. It asks for:

| Variable | Value |
|---|---|
| `NEXT_PUBLIC_NETWORKS` | `aevum` (prefilled). Keep it to `aevum` online: with `fork` or `local`, visitors get a "Local fork" option that points at *their own* 127.0.0.1. |
| `NEXT_PUBLIC_CHECKOUT_AEVUM` | Your Checkout address from `make deploy-aevum`. |
| `TRUSTED_IP_HEADER` | `x-vercel-forwarded-for` (prefilled). The relayer rate-limits on this header, which Vercel sets and visitors can't fake. |

Optional, in **Project Settings → Environment Variables** (then redeploy):

| Variable | Value |
|---|---|
| `RELAYER_PRIVATE_KEY` | Turns on gasless checkout. A **fresh** wallet with a little tQDAY, never one that holds anything else, and never an anvil key (the relayer refuses those on Aevum). Mark it Sensitive. |
| `NEXT_PUBLIC_DEPLOY_BLOCK_AEVUM` | Your deploy block. The Activity page starts scanning there. |
| `NEXT_PUBLIC_WC_PROJECT_ID` | Enables WalletConnect (mobile wallets). Free at [cloud.reown.com](https://cloud.reown.com). |
| `NEXT_PUBLIC_REPO_URL` | Your repo, for the Docs page's Source link. |

Doing it by hand instead: **Add New → Project**, import your repo, set **Root Directory** to `web`, add the variables above, and deploy. Keep the whole repo connected (not just `web/`): the app imports `packages/aevum` through the pnpm workspace, and Vercel reads `pnpm-lock.yaml` at the repo root.

> **The relayer's limits live in memory.** On Vercel each function instance has its own copy, so they slow down an attacker but don't stop one. Keep only a little tQDAY in the relayer, and move the limits to a shared store (for example Upstash Redis) if your app gets real traffic.

---

## How the checkout works

`Checkout` takes one token and one merchant address. Each `orderId` (any `bytes32`) can be paid once; the money goes straight to the merchant and the `Paid(orderId, payer, amount)` event is the receipt.

**Standard** (two transactions, buyer pays gas):

```
buyer ── approve(Checkout, amount) ──▶ tUSD8
buyer ── pay(orderId, amount) ───────▶ Checkout ── transferFrom ──▶ merchant
```

**Gasless** (one signature, the buyer needs no tQDAY):

```
buyer  ── signs ReceiveWithAuthorization(from, to=Checkout, value, validAfter, validBefore, nonce) ── off-chain
relayer ── payWithAuthorization(orderId, from, amount, …, v, r, s) ──▶ Checkout
           Checkout ── receiveWithAuthorization ──▶ tUSD8 ──▶ Checkout ──▶ merchant
```

Design choices you can reuse:

- The signed `nonce` must equal `Checkout.authorizationNonce(orderId)`. That binds the signature to one order, so a relayer can't reuse it to mark a different order as paid.
- `receiveWithAuthorization` (not `transferWithAuthorization`) means only the Checkout can pull the funds, so nobody can front-run the signature into a plain transfer.
- The contract doesn't know prices. Your app decides what an order costs (`priceOf` in [`web/src/lib/order.ts`](web/src/lib/order.ts)) and checks `paymentOf(orderId)` **and its amount** before delivering.

The web relayer ([`web/src/app/api/relay/route.ts`](web/src/app/api/relay/route.ts)) pays gas for anyone who calls it, so it has rails. Keep them if you build on it:

- It only calls `payWithAuthorization` on your Checkout, never anything else.
- It only relays the price your app set for that order. Otherwise anyone could burn your gas with 0.000001 tUSD8 payments.
- It skips orders that are already paid or already being submitted, and simulates before sending.
- It refuses anvil's public keys on a real network, caps the signature window at 1 hour, and rate-limits per IP and per payer with a daily cap.
- **The limits live in memory.** That works for `next start` on one server. On serverless hosts each instance has its own copy, so move them to a shared store (Redis, your database) before going live. Set `TRUSTED_IP_HEADER` to your host's client-IP header (`x-vercel-forwarded-for` on Vercel, `cf-connecting-ip` behind Cloudflare).

Known limits of this example contract, worth fixing in yours:

- **Anyone can pay any order, with any amount.** `pay(orderId, 1)` marks an order as paid for 0.000001 tUSD8, and can front-run the real buyer (whose transaction then reverts with `AlreadyPaid`). Never ship on `isPaid` alone: compare the amount (and the payer, if it matters). For production, key payments by `keccak256(payer, orderId)` or have the merchant sign each quote.
- Use unguessable order ids (the app uses random 32 bytes). Sequential invoice numbers can be claimed in advance.
- The merchant is fixed at deploy time, and tokens sent straight to the contract are stuck.

Code to read, in order:

1. [`contracts/src/Checkout.sol`](contracts/src/Checkout.sol)
2. [`contracts/test/Checkout.t.sol`](contracts/test/Checkout.t.sol): every rule above as a test
3. [`contracts/test/fork/AevumFork.t.sol`](contracts/test/fork/AevumFork.t.sol): the same flows against the real tUSD8
4. [`examples/src/pay-gasless.ts`](examples/src/pay-gasless.ts): sign + relay in about 40 lines
5. [`web/src/app/checkout/page.tsx`](web/src/app/checkout/page.tsx): both modes in the UI

---

## Things that differ from Ethereum

| | What happens | What to do |
|---|---|---|
| **Shanghai EVM** | Cancun opcodes (`MCOPY`, `TSTORE`/`TLOAD`, blob ops) don't exist. Code compiled for Cancun deploys fine, then reverts with `invalid opcode`. | Keep `evm_version = "shanghai"` in `foundry.toml` (already set). `make build` runs [`tools/check-shanghai.mjs`](tools/check-shanghai.mjs) to catch it. Don't use OpenZeppelin's `*Transient` contracts. |
| **anvil hides it** | A plain `anvil --fork-url` runs Cancun, so bad bytecode passes local tests. | Always add `--hardfork shanghai` (the Makefile does). |
| **1,000-block log limit** | `eth_getLogs` over more than 1,000 blocks fails. | Use `getLogsChunked` from `@aevum-kit/aevum`. Store your deploy block and start from there. |
| **No WebSocket RPC** | `watchContractEvent` over WS won't connect. | Poll over HTTPS (viem's default for `http()` transports). |
| **Explorer verification** | Not working yet. | See [Deploy](#deploy-to-aevum-testnet). |
| **Legacy transactions** | The kit's scripts and relayer send legacy (type 0) transactions, the same as QDay's own faucet. | `--legacy` in `forge script`, `type: "legacy"` in viem. |

---

## Project layout

```
contracts/            Foundry project
  src/Checkout.sol      the example contract
  src/mocks/MockUSD8.sol  local tUSD8 stand-in (anyone can mint)
  test/                 unit tests + test/fork (real tUSD8 on a fork)
  script/Deploy.s.sol   deploys to anvil, a fork or Aevum
packages/aevum/       chain config, ABIs, EIP-3009 typed data, getLogsChunked
web/                  Next.js app (wagmi + RainbowKit)
  src/app/page.tsx        Setup check
  src/app/checkout/       standard + gasless checkout
  src/app/receipts/       receipt read from the chain
  src/app/activity/       Paid events, read in 1,000-block chunks
  src/app/api/relay/      gasless relayer (server-side)
  src/app/globals.css     every color and font; edit to rebrand
examples/             runnable TypeScript scripts
tools/check-shanghai.mjs  fails the build on Cancun-only opcodes
LICENSE, NOTICE.md     MIT license and third-party licenses
```

---

## Commands

```
make install        Fetch Solidity libs and JS packages
make build          Compile contracts and check they are Shanghai-safe
make test           Unit tests (local, no network)
make test-fork      Tests against the real tUSD8 on a local fork of Aevum
make check          Build, tests and typecheck (CI also runs pnpm build)
make anvil          Empty local chain (31337) with Aevum's EVM rules
make fork           Local copy of Aevum testnet on 127.0.0.1:8555 (chain 440050)
make deploy-local   Deploy MockUSD8 + Checkout to `make anvil`
make deploy-fork    Deploy Checkout (real tUSD8) to `make fork`
make deploy-aevum   Deploy Checkout to Aevum testnet (ACCOUNT=<keystore>)
make mint           `make anvil` only: mint MockUSD8 (TO=, CHECKOUT=, AMOUNT=)
make deal           `make fork` only: give TO tUSD8 and tQDAY
make dev            Start the web app on http://localhost:3000
```

Examples (copy `examples/.env.example` to `examples/.env` first):

```bash
pnpm example check-setup      # chain, block, gas price and balances of ADDRESS
pnpm example pay-gasless      # BUYER_KEY signs, RELAYER_KEY submits
pnpm example read-payments    # every Paid event, 1,000 blocks at a time
```

---

## Submitting your project

Make it easy for judges to check your on-chain activity:

- Contract addresses on Aevum testnet (`44005`), with explorer links.
- A link to the exact commit you deployed.
- A few transaction hashes that show your app working (the receipt page and the activity page show them).
- A short demo video or a live URL.

Read the official rules on the DoraHacks challenge page. They win over anything here.

### Licenses and credit

The organizers confirmed that boilerplate, scaffolding and templates are allowed, as long as their license permits the use. This kit is MIT licensed, so you can build on it.

- Put a permissive open-source license on your repo, usually MIT or Apache 2.0.
- If you start from this kit, keep its `LICENSE` file (or its copyright notice) and say so in your README, for example: "Based on Aevum Starter Kit (MIT, PQA Labs)".
- Keep the original copyright and license headers in any file you copy from another project.
- Put a short comment above any code snippet you borrow, naming the source repo, author and license.
- List your third-party dependencies and their licenses in your README or a `NOTICE` file. [NOTICE.md](NOTICE.md) shows one way to do it.
- If you copy a whole directory or library, keep its original `LICENSE` file in that folder.

---

## FAQ

**Do I have to use `Checkout`?** No. It's an example. Keep the parts you need (`packages/aevum`, the chunked log reader, the setup checker) and replace the rest.

**Can I use account abstraction?** It isn't required for this challenge, and there's no officially supported bundler or paymaster. A normal wallet plus tUSD8 payments is enough. To spare users gas, use the gasless checkout in this kit (EIP-3009 with a relayer). For budgets, limits, expiry and revoke, write them into your own contract. You can deploy your own ERC-4337 setup if you want to, but the team won't support or debug it.

**Can I use Hardhat?** Yes. Set `evmVersion: "shanghai"` in the Solidity settings, and `hardfork: "shanghai"` for the Hardhat network.

**My transaction fails with `invalid opcode`.** You compiled for Cancun. See [Things that differ from Ethereum](#things-that-differ-from-ethereum).

**`eth_getLogs` errors on a big range.** Split it into 1,000-block chunks with `getLogsChunked`.

**Where do I ask for help?** In the [QDay Discord](https://discord.gg/bYPhjmrSfK)'s Builder Challenge channels (verify first to see them), Monday to Friday, 10:00 to 18:00 HKT.

**`pnpm audit` reports high advisories in `zod` and `decode-uri-component`.** Both come in through WalletConnect (`@reown/appkit-wallet` pins `zod` 3.22.4; `@walletconnect/utils` 2.21 uses `query-string`). They run only in the browser, are only reached when you set `NEXT_PUBLIC_WC_PROJECT_ID`, and at worst slow down the user's own tab. The relay route doesn't load them. The fix is upstream: RainbowKit moving to wagmi 3 brings WalletConnect 2.26, which drops `query-string`. Forcing newer versions with `pnpm.overrides` swaps in major versions WalletConnect wasn't tested with, so the kit doesn't.

---

MIT licensed, © 2026 PQA Labs. See [LICENSE](LICENSE). Third-party licenses are listed in [NOTICE.md](NOTICE.md).

<p align="center"><img src="public/assets/logo.svg" width="72" alt="Exitable logo"></p>

<h1 align="center">Exitable</h1>
<p align="center"><b>Your Solana portfolio, priced at the exit.</b><br>
Liquidity-adjusted portfolio analysis, issuer-risk flags and one-click SOL rent recovery for any Solana wallet.</p>

<p align="center">
<b>Live app:</b> https://exitable.pages.dev &nbsp;·&nbsp; <b>Track:</b> Long Tail · Trading &amp; Financial Markets &nbsp;·&nbsp; <b>Demo video:</b> https://youtu.be/dsnD6oSKnsU &nbsp;·&nbsp; <b>Code:</b> https://github.com/solking-crpto02/exitable
</p>

---

## The problem

Every wallet and portfolio tracker on Solana shows **paper value**: balance × last traded price. For the long tail of tokens most people actually hold (memecoins, launchpad tokens, small-cap DeFi), that number is fiction. A $40,000 position in a token with an $18,000 pool can't be sold for $40,000. Nobody tells you that until you try to sell.

Holders, traders and small treasuries need to know three things before they act:

1. **What would I actually walk away with if I sold?**
2. **Which positions are trapped, and how long would a patient exit take?**
3. **Which issuers can still mint, freeze, tax or claw back my tokens?**

## What Exitable does

Paste any wallet address (read-only) or connect Phantom, Solflare, Backpack or Jupiter Wallet. Exitable returns an **exit report**:

| | |
|---|---|
| **Paper vs. exit value** | Portfolio value at last price next to the estimated proceeds of selling every position into real on-chain liquidity. |
| **Liquidity haircut & exit grade (A–F)** | How much value disappears to slippage and dead markets. |
| **Per-token exit metrics** | Sell-all price impact, the largest sale under 1% impact, and a patient-exit plan (tranches ≤ 1% impact and ≤ 10% of 24h volume, and the days it would take). |
| **Status buckets** | Liquid / Thin / Trapped / Dead, plus a value mix showing where the portfolio's value actually sits. |
| **Exit simulator** | Drag to size a sale and see proceeds and price impact on the token's exit curve. |
| **Issuer & holder risk** | Mint authority, freeze authority, Token-2022 permanent delegate, transfer fees and transfer hooks (read from the mint account on-chain), plus honeypot status, top-10 holder concentration and trust score (Coingecko). |
| **30-day price & drawdown** | From the token's top pool OHLCV. |
| **Rent recovery** | Closes empty token accounts, and optionally burns sub-$1 dust and closes those accounts, returning ~0.002 SOL each. Batched transactions are signed in the user's own wallet. |
| **Share & export** | A 1200×630 PNG report card, a "Post on X" intent and a shareable `?w=` link, plus CSV export. |

## How Coingecko API is used

Coingecko's on-chain data drives every number in the report. All calls go through a server-side proxy (`functions/api/cg/[[path]].js`) that keeps the API key secret, allows only these routes, and caches responses at the Cloudflare edge.

| Endpoint | Used for |
|---|---|
| `GET /onchain/networks/solana/tokens/multi/{addresses}?include=top_pools` | Batch pricing of up to 30 tokens per call: `price_usd`, **`total_reserve_in_usd`** (aggregated liquidity across all pools, the core input to the exit model), 24h volume, FDV and market cap, plus the top pools included. |
| `GET /onchain/networks/solana/tokens/{address}/info` | Security and holder data: `is_honeypot`, `holders.count`, `holders.distribution_percentage.top_10`, `gt_score`, logo. |
| `GET /onchain/networks/solana/tokens/{address}/pools` | Pool list per token (DEX, reserve, volume, age) in the token drawer. |
| `GET /onchain/networks/solana/pools/{pool}/ohlcv/day` | 30-day price chart and max drawdown. |

With a Pro or Analyst key (`COINGECKO_API_PLAN=pro`) requests go to `pro-api.coingecko.com`. With a Demo key they go to `api.coingecko.com`. With no key the app falls back to Coingecko's public on-chain API (`api.geckoterminal.com`, same schema, lower rate limit). The source in use is shown in the nav bar. Attribution ("Powered by Coingecko API" / "Data provided by Coingecko") appears in the footer, under the holdings table, in the token drawer, on the share card and in the CSV.

### The exit model

For each token, half of `total_reserve_in_usd` is treated as the depth `L` on the side you sell into, modelled as one constant-product pool. Selling a position worth `V` at mid price returns

```
proceeds ≈ V · L / (L + V) · (1 − 0.25% swap fee) · (1 − Token-2022 transfer fee)
impact   = V / (L + V)
max sale at 1% impact = L · 0.01 / 0.99
```

Honeypots, frozen accounts and non-transferable tokens have an exit value of 0. Concentrated-liquidity pools (Orca Whirlpools, Raydium CLMM, Meteora DLMM) can be deeper near the current price, so the estimate is a conservative floor for a single market sell. The app says so wherever the figure appears, and links to a live Jupiter quote for each token.

## How Solana is used

- **On-chain reads (Solana JSON-RPC):** `getBalance` and `getTokenAccountsByOwner` for both the SPL Token and **Token-2022** programs (jsonParsed) to build holdings. `getMultipleAccounts` reads every **mint account** to get mint authority, freeze authority, and the Token-2022 extensions `permanentDelegate`, `transferFeeConfig`, `transferHook`, `nonTransferable` and `tokenMetadata`.
- **Wallet connection:** Phantom, Solflare, Backpack and Jupiter Wallet via their injected providers, with mobile deep links into Phantom and Solflare's in-app browsers.
- **Transactions:** Exitable builds SPL Token `CloseAccount` and `BurnChecked` instructions (for either token program) with compute-budget instructions, batches them (18 closes or 9 burn+close pairs per transaction), and asks the wallet to `signAndSendTransaction`. It then confirms with `getSignatureStatuses`. Rent always returns to the owner. Exitable never takes custody, never asks for keys, and only offers burns for tokens worth under $1 at the exit, behind an explicit confirmation.

## Architecture

```
public/                 static app (no build step, no framework)
  index.html            landing + report shell
  assets/app.js         wallet reads, Coingecko pipeline, exit model, UI, charts, transactions
  assets/styles.css     design system
  assets/logo.svg       logo
functions/              Cloudflare Pages Functions
  api/cg/[[path]].js    allow-listed, edge-cached Coingecko proxy (key stays server-side)
  api/rpc.js            allow-listed Solana RPC proxy (private RPC URL stays server-side)
  api/health.js         reports which data source is active
```

## Run it locally

Requirements: Node 18+ and Wrangler (`npm i -g wrangler`).

```bash
git clone <this repo> && cd exitable
cp .env.example .dev.vars        # then fill in the values below
wrangler pages dev public        # http://localhost:8788
```

| Variable | Required | Notes |
|---|---|---|
| `SOLANA_RPC_URL` | **yes** | A private mainnet RPC URL, for example a free Helius key: `https://mainnet.helius-rpc.com/?api-key=…`. The public `api.mainnet-beta.solana.com` endpoint refuses browser and server traffic. |
| `COINGECKO_API_KEY` | recommended | Without it the public on-chain API is used, with a lower rate limit. |
| `COINGECKO_API_PLAN` | no | `pro` (default; Analyst, Lite and Pro keys) or `demo`. |

## Deploy (Cloudflare Pages)

```bash
wrangler pages project create exitable --production-branch main
wrangler pages secret put SOLANA_RPC_URL --project-name exitable
wrangler pages secret put COINGECKO_API_KEY --project-name exitable
wrangler pages deploy public --project-name exitable --branch main
```

## Screenshots

Exit report for a real public wallet (389 tokens): paper value vs. exit value, haircut, grade and reclaimable rent.

![Exit report](docs/report.png)

Token drawer: exit simulator, liquidity, patient-exit plan and issuer risk.

![Token drawer](docs/token-drawer.png)

Rent recovery: empty accounts and dead dust, closed in batches the user signs.

![Reclaim SOL](docs/reclaim.png)

Landing page.

![Landing](docs/landing.png)

## Built during the hackathon

Exitable is new work, built from scratch for Long Tail (1–15 Dec 2026). No existing project or template was used.

## Disclaimer

Exitable gives estimates for information only. It is not financial advice. Always check a live quote before trading.

Price, liquidity and on-chain market data provided by [Coingecko](https://www.coingecko.com/?utm_source=exitable&utm_medium=referral).

## License

MIT

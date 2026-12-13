# Exitable: submission kit

Track: **Long Tail · Trading & Financial Markets**. Deadline **15 Dec 2026, 23:59:59 UTC**.
Submit at https://superteam.fun/earn/listing/long-tail-trading-and-financial-markets-with-coingecko-data

## Form answers (draft)

- **Project name:** Exitable
- **Live app:** https://exitable.pages.dev
- **Repo:** https://codeberg.org/nwabu001/exitable (public. The GitHub account is suspended, so the code is hosted on Codeberg.)
- **Demo video:** https://youtu.be/dsnD6oSKnsU (2:09, unlisted)
- **Superteam Earn profile:** _(user supplies: https://superteam.fun/earn/t/<username>)_

**One-liner:** Your Solana portfolio, priced at the exit. Exitable shows what a wallet would actually walk away with after selling every token into real on-chain liquidity, not balance × last price.

**Description:**
Wallets and trackers show paper value. For the long tail of Solana tokens that number is fiction: a $40k position in an $18k pool can't be sold for $40k. Exitable takes any wallet (pasted address or connected Phantom, Solflare, Backpack or Jupiter) and returns an exit report:
- Paper value vs. estimated exit value, the liquidity haircut and an A–F exit grade
- Per token: sell-all price impact, the largest sale under 1% impact, and a patient-exit plan (days to exit at ≤1% impact and ≤10% of 24h volume)
- Spam and fake-price tokens kept out of totals
- Issuer risk: mint/freeze authority, Token-2022 permanent delegate, transfer fees and hooks (read on-chain), plus honeypot status, top-10 holder share and trust score
- An exit simulator, a 30-day chart and top pools per token
- Reclaim SOL: close empty token accounts (and optionally burn sub-$1 dust) in batched transactions the user signs. ~0.002 SOL back per account, non-custodial.
- Share card for X, a shareable link and CSV export

**How Coingecko API is used:** the on-chain endpoints drive every number: `tokens/multi` (price, `total_reserve_in_usd` liquidity, volume, FDV, top pools), `tokens/{addr}/info` (honeypot, holders, top-10 share, GT score), `tokens/{addr}/pools`, and `pools/{pool}/ohlcv/day`. All calls go through an allow-listed, edge-cached server proxy, so the key never reaches the browser. Attribution appears in the UI, share card and CSV.

**How Solana is used:** JSON-RPC reads (`getTokenAccountsByOwner` for SPL and Token-2022, `getMultipleAccounts` on every mint for authorities and extensions), wallet connection, and `CloseAccount`/`BurnChecked` transactions signed in the user's wallet to recover rent.

**Risk handling / are the numbers right:** the exit model is a conservative constant-product floor (proceeds = V·L/(L+V), minus fees). Honeypots, frozen and non-transferable tokens exit at 0. Each token links to a live Jupiter quote for checking. The formula and its limits are in the README.

## 3-minute demo script

| Time | Show | Say |
|---|---|---|
| 0:00–0:20 | Landing page | "Every Solana wallet shows paper value. For long-tail tokens that number lies. Exitable prices your portfolio at the exit." |
| 0:20–0:50 | Paste a busy public wallet, run the analysis | "Holdings come from Solana RPC, SPL and Token-2022. Prices and real pool liquidity come from Coingecko's on-chain API." |
| 0:50–1:30 | Summary: paper vs. exit, haircut, grade, status buckets, spam filtered out | "Paper value says X. Sold into real liquidity, you'd get Y. That's a Z% haircut. Spam tokens with fake prices are excluded." |
| 1:30–2:10 | Open one thin token: simulator, curve, chart, pools, issuer risk | "Drag to size a sale. The largest sale under 1% impact is shown. A patient exit takes N days. This issuer can still mint and freeze." |
| 2:10–2:40 | Connect a wallet, Reclaim SOL, sign | "Empty token accounts lock 0.002 SOL each. Exitable closes them in batches you sign yourself. It's non-custodial." |
| 2:40–3:00 | Share card / CSV, footer attribution | "Share the report or export it. Built on Coingecko API and Solana." |

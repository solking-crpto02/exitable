// Exitable — liquidity-adjusted portfolio analysis for Solana.
// Balances & mint authorities: Solana RPC. Prices, liquidity, pools, OHLCV, security: Coingecko API.

const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const TOKEN_2022 = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
const WSOL = "So11111111111111111111111111111111111111112";
const STABLES = new Set([
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", // USDC
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", // USDT
  "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo", // PYUSD
  "USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA", // USDS
]);
const SWAP_FEE = 0.0025;
const WEB3_URL = "https://esm.sh/@solana/web3.js@1.98.4?bundle";
const SITE = location.origin;
const health = fetch("/api/health").then((r) => r.json()).catch(() => ({}));

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const isAddr = (s) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const short = (a, n = 4) => (a ? `${a.slice(0, n)}…${a.slice(-n)}` : "");
const safeImg = (u) => (typeof u === "string" && /^https:\/\//.test(u) && !/missing/.test(u) ? u : "");

const state = {
  source: "coingecko-public",
  address: null,
  owner: null, // connected wallet { name, provider, address }
  report: null,
  filter: "all",
  query: "",
  sort: { key: "exit", dir: -1 },
};

/* ---------------- formatting ---------------- */
function usd(v, opts = {}) {
  if (v == null || !isFinite(v)) return "—";
  const a = Math.abs(v);
  if (opts.compact && a >= 1e12) return "$" + (v / 1e12).toFixed(2) + "T";
  if (opts.compact && a >= 1e9) return "$" + (v / 1e9).toFixed(2) + "B";
  if (opts.compact && a >= 1e6) return "$" + (v / 1e6).toFixed(a >= 1e8 ? 0 : 2) + "M";
  if (opts.compact && a >= 1e4) return "$" + (v / 1e3).toFixed(1) + "K";
  if (a >= 1) return "$" + v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (a === 0) return "$0.00";
  if (a >= 0.01) return "$" + v.toFixed(4);
  return "$" + v.toPrecision(3);
}
function price(v) {
  if (v == null || !isFinite(v) || v === 0) return "—";
  if (v >= 1) return "$" + v.toLocaleString("en-US", { maximumFractionDigits: 4 });
  const s = v.toFixed(20);
  const m = s.match(/^0\.(0+)/);
  const zeros = m ? m[1].length : 0;
  if (zeros >= 4) return `$0.0<sub>${zeros}</sub>${s.slice(2 + zeros, 2 + zeros + 4)}`;
  return "$" + v.toPrecision(4);
}
function amt(v) {
  if (!isFinite(v)) return "—";
  const a = Math.abs(v);
  if (a >= 1e9) return (v / 1e9).toFixed(2) + "B";
  if (a >= 1e6) return (v / 1e6).toFixed(2) + "M";
  if (a >= 1e3) return v.toLocaleString("en-US", { maximumFractionDigits: 0 });
  if (a >= 1) return v.toLocaleString("en-US", { maximumFractionDigits: 3 });
  return v.toPrecision(3);
}
const pct = (v, d = 1) => (v == null || !isFinite(v) ? "—" : (v * 100).toFixed(d) + "%");
function days(v) {
  if (!isFinite(v)) return "Never";
  if (v < 1 / 24) return "< 1 hr";
  if (v < 1) return Math.round(v * 24) + " hr";
  if (v < 365) return Math.round(v) + (Math.round(v) === 1 ? " day" : " days");
  return "> 1 yr";
}
function ago(iso) {
  if (!iso) return "—";
  const d = (Date.now() - new Date(iso).getTime()) / 864e5;
  if (d < 1) return Math.max(1, Math.round(d * 24)) + "h";
  if (d < 60) return Math.round(d) + "d";
  if (d < 730) return Math.round(d / 30) + "mo";
  return (d / 365).toFixed(1) + "y";
}
function toast(msg, err = false) {
  const t = $("#toast");
  t.textContent = msg;
  t.className = "toast show" + (err ? " err" : "");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => (t.className = "toast"), 3800);
}

/* ---------------- network ---------------- */
async function rpc(calls) {
  const body = JSON.stringify(calls);
  const tryOnce = async (url) => {
    const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body });
    if (!r.ok) throw new Error("RPC " + r.status);
    return r.json();
  };
  // All RPC goes through /api/rpc, which holds the private RPC URL server-side.
  let out;
  try {
    out = await tryOnce("/api/rpc");
  } catch (e) {
    throw new Error("The Solana RPC is busy or unreachable. Please try again in a moment.");
  }
  const arr = Array.isArray(out) ? out : [out];
  for (const o of arr) if (o.error) throw new Error(o.error.message || "RPC error");
  return Array.isArray(calls) ? arr.sort((a, b) => a.id - b.id).map((o) => o.result) : arr[0].result;
}
const call = (id, method, params) => ({ jsonrpc: "2.0", id, method, params });

let cgChain = Promise.resolve();
function cg(path) {
  // Serialise Coingecko calls lightly so keyless mode stays under its rate limit.
  const run = async () => {
    for (let i = 0; i < 5; i++) {
      const r = await fetch("/api/cg/" + path);
      const src = r.headers.get("x-data-source");
      if (src) setSource(src);
      if (r.status === 429) {
        const ra = Number(r.headers.get("retry-after"));
        await sleep(ra > 0 ? ra * 1000 : 4000 * (i + 1));
        continue;
      }
      if (r.status === 404) return null;
      if (!r.ok) throw new Error("Coingecko " + r.status);
      return r.json();
    }
    throw new Error("Coingecko rate limit, try again in a minute");
  };
  const p = cgChain.then(run, run);
  cgChain = p.catch(() => {}).then(() => sleep(state.source === "coingecko-public" ? 250 : 30));
  return p;
}
function setSource(src) {
  state.source = src;
  const b = $("#srcBadge");
  b.classList.add("live");
  const label = { "coingecko-pro": "Coingecko API · Pro", "coingecko-demo": "Coingecko API · Demo", "coingecko-public": "Coingecko API · Public" }[src] || "Coingecko API";
  b.querySelector("span").textContent = label;
}

/* ---------------- wallet reading ---------------- */
async function readWallet(owner) {
  const [bal, t1, t2] = await rpc([
    call(1, "getBalance", [owner, { commitment: "confirmed" }]),
    call(2, "getTokenAccountsByOwner", [owner, { programId: TOKEN_PROGRAM }, { encoding: "jsonParsed", commitment: "confirmed" }]),
    call(3, "getTokenAccountsByOwner", [owner, { programId: TOKEN_2022 }, { encoding: "jsonParsed", commitment: "confirmed" }]),
  ]);
  const accounts = [];
  for (const [list, prog] of [[t1.value, TOKEN_PROGRAM], [t2.value, TOKEN_2022]]) {
    for (const a of list) {
      const info = a.account?.data?.parsed?.info;
      if (!info) continue;
      accounts.push({
        pubkey: a.pubkey,
        program: prog,
        lamports: a.account.lamports,
        mint: info.mint,
        state: info.state,
        raw: BigInt(info.tokenAmount.amount),
        decimals: info.tokenAmount.decimals,
        ui: Number(info.tokenAmount.uiAmountString),
        isNative: !!info.isNative,
      });
    }
  }
  return { lamports: bal.value, accounts };
}

async function readMints(mints) {
  const out = new Map();
  for (let i = 0; i < mints.length; i += 100) {
    const chunk = mints.slice(i, i + 100);
    const res = await rpc(call(1, "getMultipleAccounts", [chunk, { encoding: "jsonParsed", commitment: "confirmed" }]));
    res.value.forEach((acc, j) => {
      const info = acc?.data?.parsed?.info;
      if (!info) return;
      const ext = {};
      for (const e of info.extensions || []) ext[e.extension] = e.state || true;
      let feeBps = 0;
      if (ext.transferFeeConfig) {
        const f = ext.transferFeeConfig.newerTransferFee || ext.transferFeeConfig.olderTransferFee;
        feeBps = Number(f?.transferFeeBasisPoints || 0);
      }
      out.set(chunk[j], {
        mintAuthority: info.mintAuthority || null,
        freezeAuthority: info.freezeAuthority || null,
        supply: info.supply,
        decimals: info.decimals,
        permanentDelegate: ext.permanentDelegate?.delegate || null,
        transferHook: !!(ext.transferHook && ext.transferHook.programId),
        feeBps,
        nonTransferable: !!ext.nonTransferable,
        tokenName: ext.tokenMetadata?.name || null,
        tokenSymbol: ext.tokenMetadata?.symbol || null,
      });
    });
  }
  return out;
}

async function priceMints(mints, onProgress) {
  const out = new Map();
  for (let i = 0; i < mints.length; i += 30) {
    const chunk = mints.slice(i, i + 30);
    let j;
    try {
      j = await cg(`networks/solana/tokens/multi/${chunk.join(",")}?include=top_pools`);
    } catch {
      out.partial = (out.partial || 0) + chunk.length; // keep going; the report says what's missing
      continue;
    }
    const pools = new Map((j?.included || []).filter((x) => x.type === "pool").map((p) => [p.id, p]));
    for (const t of j?.data || []) {
      const a = t.attributes;
      const topIds = (t.relationships?.top_pools?.data || []).map((p) => p.id);
      out.set(a.address, {
        name: a.name,
        symbol: a.symbol,
        image: safeImg(a.image_url),
        price: a.price_usd != null ? Number(a.price_usd) : null,
        reserve: a.total_reserve_in_usd != null ? Number(a.total_reserve_in_usd) : 0,
        vol24: Number(a.volume_usd?.h24 || 0),
        fdv: Number(a.fdv_usd || 0),
        mcap: Number(a.market_cap_usd || 0),
        cgId: a.coingecko_coin_id || null,
        topPools: topIds.map((id) => pools.get(id)).filter(Boolean).map(poolLite),
      });
    }
    onProgress?.(Math.min(1, (i + 30) / mints.length));
  }
  return out;
}
function poolLite(p) {
  const a = p.attributes;
  return {
    address: a.address,
    name: a.name,
    created: a.pool_created_at,
    reserve: Number(a.reserve_in_usd || 0),
    vol24: Number(a.volume_usd?.h24 || 0),
    dex: p.relationships?.dex?.data?.id || "",
    chg24: Number(a.price_change_percentage?.h24 || 0),
  };
}

/* ---------------- the model ---------------- */
// Treat half the aggregated reserve as the depth on the sell side of one x·y=k pool.
const depthOf = (t) => Math.max(0, (t.reserve || 0) / 2);
function exitProceeds(value, depth, feeBps = 0) {
  if (!(value > 0) || !(depth > 0)) return 0;
  return value * (depth / (depth + value)) * (1 - SWAP_FEE) * (1 - feeBps / 1e4);
}
const impactOf = (value, depth) => (depth > 0 ? value / (depth + value) : 1);
const maxAtImpact = (p, depth) => (depth * p) / (1 - p);

function analyse(t) {
  const m = t.market;
  const paper = m?.price ? t.amount * m.price : 0;
  const depth = m ? depthOf(m) : 0;
  const feeBps = t.mint?.feeBps || 0;
  let exit = exitProceeds(paper, depth, feeBps);
  const flags = [];

  if (t.isSol) {
    exit = paper * (1 - 0.0005);
  }
  const frozen = t.accounts.some((a) => a.state === "frozen");
  if (frozen) flags.push({ c: "bad", t: "Frozen by issuer", d: "Your token account is frozen. You cannot transfer or sell this token." });
  if (t.mint?.nonTransferable) flags.push({ c: "bad", t: "Non-transferable", d: "This token cannot be moved or sold." });
  if (t.security?.is_honeypot === "yes") flags.push({ c: "bad", t: "Honeypot", d: "Coingecko flags this token as a honeypot: buys work, sells fail." });
  if (frozen || t.mint?.nonTransferable || t.security?.is_honeypot === "yes") exit = 0;

  if (!t.isSol && !t.isStable) {
    if (t.mint?.permanentDelegate) flags.push({ c: "bad", t: "Permanent delegate", d: "The issuer can move or burn tokens from any wallet, including yours." });
    if (t.mint?.freezeAuthority) flags.push({ c: "warn", t: "Freezable", d: "The issuer still holds freeze authority and can freeze your account." });
    if (t.mint?.mintAuthority) flags.push({ c: "warn", t: "Mintable", d: "The issuer can still mint new supply and dilute holders." });
    if (feeBps > 0) flags.push({ c: "warn", t: `${(feeBps / 100).toFixed(2)}% transfer fee`, d: "A Token-2022 transfer fee is charged on every transfer, including your sale." });
    if (t.mint?.transferHook) flags.push({ c: "warn", t: "Transfer hook", d: "A custom program runs on every transfer and could block or tax sales." });
    const top10 = Number(t.security?.holders?.distribution_percentage?.top_10 || 0);
    if (top10 >= 50) flags.push({ c: "warn", t: `Top 10 hold ${top10.toFixed(0)}%`, d: "Supply is concentrated. A few wallets can crash the price." });
    if (t.security?.gt_score != null && t.security.gt_score < 30) flags.push({ c: "warn", t: "Low trust score", d: `Coingecko on-chain trust score ${t.security.gt_score.toFixed(0)}/100.` });
    const youngest = m?.topPools?.[0]?.created;
    if (youngest && Date.now() - new Date(youngest).getTime() < 7 * 864e5) flags.push({ c: "info", t: "Pool < 7d old", d: "The main pool is less than a week old." });
    if (m && m.vol24 < 100 && paper > 1) flags.push({ c: "info", t: "No volume", d: "Less than $100 traded in the last 24 hours. Quotes may be stale." });
    if (m?.cgId && !t.isSol) flags.push({ c: "ok", t: "Listed on Coingecko", d: "Also tracked as a Coingecko coin. It may trade on centralised exchanges, which this estimate doesn't count." });
  }

  // Phantom price: the position is "worth" far more than all the liquidity that exists for the token.
  // Typical of spam airdrops priced off a fake pool; excluded from headline totals by default.
  const phantom = !t.isSol && !t.isStable && paper > 1000 && paper > 25 * (m?.reserve || 0);
  if (phantom) flags.unshift({ c: "bad", t: "Phantom price", d: `Paper value is ${Math.round(paper / Math.max(1, m?.reserve || 0)).toLocaleString()}× the token's entire liquidity. Usually a spam token priced off a tiny or fake pool.` });
  const haircut = paper > 0 ? 1 - exit / paper : 1;
  let status;
  if (!m || !m.price || paper <= 0) status = "dead";
  else if (exit === 0 || haircut >= 0.6 || depth < 250) status = "dead";
  else if (haircut >= 0.15) status = "trapped";
  else if (haircut >= 0.03) status = "thin";
  else status = "liquid";

  const vol = m?.vol24 || 0;
  const tranche = Math.min(maxAtImpact(0.01, depth), vol * 0.1 || 0);
  const daysOut = t.isSol || t.isStable ? 0 : paper <= 0 ? 0 : vol > 0 ? paper / (vol * 0.1) : Infinity;
  const tranches = tranche > 0 ? Math.ceil(paper / tranche) : Infinity;

  return Object.assign(t, {
    paper, exit, depth, haircut, status, flags, phantom,
    impact: t.isSol ? 0.0005 : impactOf(paper, depth),
    max1: t.isSol ? Infinity : maxAtImpact(0.01, depth),
    daysOut, tranches, tranche,
  });
}

function gradeFor(h) {
  if (h < 0.02) return "A";
  if (h < 0.05) return "B";
  if (h < 0.15) return "C";
  if (h < 0.35) return "D";
  return "F";
}

/* ---------------- pipeline ---------------- */
function progress(p, text) {
  $("#progress").hidden = p == null;
  if (p != null) {
    $("#progressFill").style.width = Math.round(p * 100) + "%";
    $("#progressText").textContent = text;
  }
}

async function analyseWallet(address, { pushUrl = true } = {}) {
  if (!isAddr(address)) return toast("That doesn't look like a Solana address.", true);
  state.address = address;
  if (pushUrl) history.pushState({ w: address }, "", "/?w=" + address);
  $("#landing").hidden = true;
  $("#report").hidden = false;
  window.scrollTo({ top: 0 });
  renderHeader();
  $("#repBody").innerHTML = skeleton();
  try {
    progress(0.05, "Reading token accounts from Solana…");
    const w = await readWallet(address);
    const groups = new Map();
    for (const a of w.accounts) {
      if (!groups.has(a.mint)) groups.set(a.mint, { mint: a.mint, accounts: [], raw: 0n, decimals: a.decimals, program: a.program });
      const g = groups.get(a.mint);
      g.accounts.push(a);
      g.raw += a.raw;
    }
    const empties = w.accounts.filter((a) => a.raw === 0n && a.state !== "frozen" && !a.isNative);
    const held = [...groups.values()].filter((g) => g.raw > 0n);
    // Biggest raw positions first, so caps (if any) keep what matters.
    held.sort((a, b) => (b.raw > a.raw ? 1 : -1));
    const heldMints = held.map((g) => g.mint).slice(0, 600);

    progress(0.15, `Reading ${heldMints.length} mint accounts on-chain…`);
    const mints = await readMints(heldMints);

    progress(0.25, `Pricing ${heldMints.length + 1} tokens with Coingecko…`);
    const priceList = [WSOL, ...heldMints.filter((m) => m !== WSOL)];
    const market = await priceMints(priceList, (p) => progress(0.25 + p * 0.5, `Pricing tokens with Coingecko… ${Math.round(p * 100)}%`));

    const tokens = [];
    const solM = market.get(WSOL);
    // Token shape: mintKey = address (or "SOL"), mintAddr = address used for Coingecko, mint = on-chain mint info.
    tokens.push({
      mintKey: "SOL", mintAddr: WSOL, mint: null, isSol: true, isStable: false, symbol: "SOL", name: "Solana", image: solM?.image || "",
      amount: w.lamports / 1e9, accounts: [], market: solM || null,
    });
    const heldSet = new Set(heldMints);
    for (const g of held) {
      if (!heldSet.has(g.mint)) continue;
      const mk = market.get(g.mint);
      const mi = mints.get(g.mint) || null;
      tokens.push({
        mintKey: g.mint,
        mintAddr: g.mint,
        mint: mi,
        isSol: false,
        isStable: STABLES.has(g.mint),
        symbol: mk?.symbol || mi?.tokenSymbol || short(g.mint, 3),
        name: mk?.name || mi?.tokenName || "Unknown token",
        image: mk?.image || "",
        amount: Number(g.raw) / 10 ** g.decimals,
        decimals: g.decimals,
        program: g.program,
        accounts: g.accounts,
        market: mk || null,
      });
    }
    tokens.forEach(analyse);

    state.report = { address, tokens, empties, lamports: w.lamports, at: new Date(), partial: market.partial || 0 };
    render();

    // Second pass: Coingecko security data (holders, honeypot, trust score) for the biggest positions.
    const limit = state.source === "coingecko-public" ? 12 : 40;
    const targets = tokens.filter((t) => !t.isSol && !t.isStable && t.market && t.paper > 0.5).sort((a, b) => b.paper - a.paper).slice(0, limit);
    let done = 0;
    progress(0.8, `Checking holder and honeypot data for ${targets.length} tokens…`);
    const worker = async () => {
      while (targets.length) {
        const t = targets.shift();
        try {
          const j = await cg(`networks/solana/tokens/${t.mintAddr}/info`);
          t.security = j?.data?.attributes || null;
          if (t.security?.image_url && !t.image) t.image = safeImg(t.security.image_url);
          analyse(t);
        } catch {}
        done++;
        progress(0.8 + (done / limit) * 0.2, `Checking holder and honeypot data… ${done}`);
        if (done % 3 === 0) render();
      }
    };
    await Promise.all([worker(), worker()]);
    progress(null);
    render();
  } catch (e) {
    console.error(e);
    progress(null);
    $("#repBody").innerHTML = `<div class="panel empty"><h3>Couldn't load this wallet</h3><p>${esc(e.message || e)}</p><button class="btn btn-ghost" onclick="location.reload()">Try again</button></div>`;
  }
}

/* ---------------- rendering ---------------- */
function skeleton() {
  return `<div class="kpis">${'<div class="kpi"><div class="sk" style="height:12px;width:50%"></div><div class="sk" style="height:30px;width:70%;margin-top:12px"></div></div>'.repeat(5)}</div>
  <div class="grid2"><div class="panel"><div class="sk" style="height:220px"></div></div><div class="panel"><div class="sk" style="height:220px"></div></div></div>
  <div class="tbl-wrap"><div class="sk" style="height:320px;border-radius:0"></div></div>`;
}

function avatarFor(addr) {
  let h = 0;
  for (const c of addr) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const a = h % 360, b = (a + 60 + (h >> 8) % 120) % 360;
  return `linear-gradient(135deg,hsl(${a} 70% 55%),hsl(${b} 70% 35%))`;
}

function renderHeader() {
  const a = state.address;
  $("#repAddr").textContent = window.innerWidth < 640 ? short(a, 6) : a;
  $("#repAvatar").style.background = avatarFor(a);
  $("#solscanLink").href = `https://solscan.io/account/${a}`;
  $("#repOwnerTag").hidden = !(state.owner && state.owner.address === a);
  document.title = `Exit report · ${short(a)} — Exitable`;
}

const counted = (t) => state.includePhantom || !t.phantom;
function totals(r) {
  const paper = r.tokens.filter(counted).reduce((s, t) => s + t.paper, 0);
  const exit = r.tokens.filter(counted).reduce((s, t) => s + t.exit, 0);
  const phantomList = r.tokens.filter((t) => t.phantom);
  const phantomValue = phantomList.reduce((s, t) => s + t.paper, 0);
  const haircut = paper > 0 ? 1 - exit / paper : 0;
  const rentEmpty = r.empties.reduce((s, a) => s + a.lamports, 0) / 1e9;
  const burnable = r.tokens.filter(isBurnable);
  const rentDead = burnable.reduce((s, t) => s + t.accounts.reduce((x, a) => x + a.lamports, 0), 0) / 1e9;
  const solPrice = r.tokens[0]?.market?.price || 0;
  const counts = { all: r.tokens.length, liquid: 0, thin: 0, trapped: 0, dead: 0, flagged: 0 };
  for (const t of r.tokens) {
    counts[t.status]++;
    if (t.flags.some((f) => f.c === "bad" || f.c === "warn")) counts.flagged++;
  }
  return { paper, exit, haircut, rentEmpty, rentDead, burnable, solPrice, counts, phantomList, phantomValue };
}
const isBurnable = (t) => !t.isSol && t.exit < 1 && (t.paper < 5 || t.phantom) && !t.accounts.some((a) => a.state === "frozen") && !t.mint?.nonTransferable && !t.isStable;

function render() {
  const r = state.report;
  if (!r) return;
  renderHeader();
  $("#repUpdated").textContent = "Updated " + r.at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const T = totals(r);
  const g = gradeFor(T.haircut);
  const lost = T.paper - T.exit;
  const worst = [...r.tokens].filter((t) => t.paper > 0 && counted(t)).sort((a, b) => b.paper - b.exit - (a.paper - a.exit))[0];
  const rentTotal = T.rentEmpty + T.rentDead;

  const insight = buildInsight(r, T, worst);

  $("#repBody").innerHTML = `
  <div class="kpis">
    <div class="kpi"><div class="k">Paper value</div><div class="v">${usd(T.paper, { compact: T.paper >= 1e6 })}</div><div class="s">${T.phantomList.length
      ? `${state.includePhantom ? "Includes" : "Excludes"} ${usd(T.phantomValue, { compact: true })} phantom value from ${T.phantomList.length} spam-priced token${T.phantomList.length === 1 ? "" : "s"} · <button class="link" id="togglePhantom">${state.includePhantom ? "exclude" : "include"}</button>`
      : "Balance × last price, what wallets show"}</div></div>
    <div class="kpi hl"><div class="k">Exit value</div><div class="v up">${usd(T.exit, { compact: T.exit >= 1e6 })}</div><div class="s">Estimated if you sold every position now</div></div>
    <div class="kpi"><div class="k">Liquidity haircut</div><div class="v ${T.haircut > 0.15 ? "down" : T.haircut > 0.03 ? "warnc" : ""}">${pct(T.haircut)}</div><div class="s">${usd(lost, { compact: lost >= 1e6 })} lost to slippage &amp; dead markets</div></div>
    <div class="kpi"><div class="k">Exit grade</div><div class="grade g-${g}">${g}</div><div class="s">${{ A: "Fully exitable", B: "Mostly exitable", C: "Some thin positions", D: "Significant trapped value", F: "Mostly illiquid" }[g]}</div></div>
    <div class="kpi"><div class="k">Reclaimable rent</div><div class="v">${rentTotal.toFixed(3)}<span style="font-size:15px;color:var(--muted);font-weight:600"> SOL</span></div><div class="s">${usd(rentTotal * T.solPrice)} in ${r.empties.length + T.burnable.reduce((s, t) => s + t.accounts.length, 0)} accounts</div></div>
  </div>
  ${r.partial ? `<div class="insight" style="border-color:rgba(242,180,73,.4)"><div class="ii" style="color:var(--warn);background:rgba(242,180,73,.1);border-color:rgba(242,180,73,.35)">!</div><p><b>${r.partial} tokens couldn't be priced</b> because the market-data rate limit was reached. They're shown as having no market. <button class="link" id="retryPartial">Refresh in a minute</button> to complete the report.</p></div>` : ""}
  ${insight ? `<div class="insight"><div class="ii"><svg width="16" height="16" viewBox="0 0 24 24"><path fill="currentColor" d="M12 2a7 7 0 0 0-4 12.74V17a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1v-2.26A7 7 0 0 0 12 2Zm-3 18h6v1a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1v-1Z"/></svg></div><p>${insight}</p></div>` : ""}

  <div class="grid2">
    <div class="panel">
      <div class="panel-h"><h3>Paper vs. exit, largest positions</h3><div class="legend"><span><i class="lg-exit"></i>Exit value</span><span><i class="lg-lost"></i>Lost at exit</span></div></div>
      ${barsHtml(r.tokens)}
    </div>
    <div class="panel">
      <div class="panel-h"><h3>Where your value sits</h3><span class="muted">by paper value</span></div>
      ${mixHtml(r.tokens, T)}
    </div>
  </div>

  <div class="tbl-wrap">
    <div class="tbl-bar">
      <div class="tabs" role="tablist">
        ${["all", "liquid", "thin", "trapped", "dead", "flagged"].map((k) => `<button class="tab" role="tab" data-f="${k}" aria-selected="${state.filter === k}">${k[0].toUpperCase() + k.slice(1)}<span class="c">${T.counts[k]}</span></button>`).join("")}
      </div>
      <input class="tbl-search" id="tblSearch" placeholder="Filter by name, symbol or mint" value="${esc(state.query)}">
    </div>
    <div class="tbl-scroll">${tableHtml(r.tokens)}</div>
    <div class="tbl-foot"><span>Exit estimates use each token's aggregated Solana DEX liquidity. Click a row for the exit curve, pools and risk detail.</span><span>Price &amp; liquidity data provided by <a href="https://www.coingecko.com/?utm_source=exitable&utm_medium=referral" target="_blank" rel="noopener">Coingecko</a></span></div>
  </div>

  ${cleanupHtml(r, T)}
  `;
  bindReport();
}

function buildInsight(r, T, worst) {
  if (T.paper <= 0) return "This wallet holds no priced tokens yet.";
  const parts = [];
  if (T.haircut < 0.02) parts.push(`This portfolio is <b>highly liquid</b>: selling everything would cost about ${pct(T.haircut)} in slippage and fees.`);
  else parts.push(`If you sold everything right now, you'd walk away with about <b>${usd(T.exit)}</b>, not ${usd(T.paper)}. That's <b>${pct(T.haircut)}</b> lost to thin liquidity.`);
  if (worst && worst.paper - worst.exit > T.paper * 0.02) parts.push(`The biggest drag is <b>${esc(worst.symbol)}</b>: ${usd(worst.paper)} on paper but about ${usd(worst.exit)} at the exit.${isFinite(worst.daysOut) && worst.daysOut > 1 ? ` A patient exit would take ${days(worst.daysOut).startsWith(">") ? "more than a year" : "about " + days(worst.daysOut)}.` : ""}`);
  const risky = r.tokens.filter((t) => t.flags.some((f) => f.c === "bad")).length;
  if (risky) parts.push(`<b>${risky}</b> ${risky === 1 ? "position has" : "positions have"} a critical issuer risk.`);
  const rent = T.rentEmpty + T.rentDead;
  if (rent > 0.005) parts.push(`You can reclaim <b>${rent.toFixed(3)} SOL</b> of rent from empty and dead accounts.`);
  return parts.join(" ");
}

function tokIcon(t, size = 30) {
  return t.image
    ? `<img src="${esc(t.image)}" alt="" width="${size}" height="${size}" loading="lazy" referrerpolicy="no-referrer" onerror="this.replaceWith(Object.assign(document.createElement('div'),{className:'ph',textContent:'${esc((t.symbol || "?").slice(0, 2)).replace(/'/g, "")}'}))">`
    : `<div class="ph">${esc((t.symbol || "?").slice(0, 2))}</div>`;
}

function barsHtml(tokens) {
  const top = tokens.filter((t) => t.paper > 0 && counted(t)).sort((a, b) => b.paper - a.paper).slice(0, 8);
  if (!top.length) return `<div class="empty">No priced positions.</div>`;
  const max = top[0].paper;
  return `<div class="bars">${top
    .map((t) => {
      const pw = (t.paper / max) * 100, ew = (t.exit / max) * 100;
      return `<div class="bar-row" data-open="${esc(t.mintKey)}" title="${esc(t.name)}">
        <div class="bar-name">${tokIcon(t, 20).replace('class="ph"', 'class="ph" style="width:20px;height:20px;font-size:9px"')}<span>${esc(t.symbol)}</span></div>
        <div class="bar-track"><div class="bar-paper" style="width:${pw}%"></div><div class="bar-exit" style="width:${ew}%"></div></div>
        <div class="bar-val">${usd(t.exit, { compact: true })}<span class="muted"> / ${usd(t.paper, { compact: true })}</span></div>
      </div>`;
    })
    .join("")}</div>`;
}

function mixHtml(tokens, T) {
  const sum = (st) => tokens.filter((t) => t.status === st && counted(t)).reduce((s, t) => s + t.paper, 0);
  const rows = [
    ["liquid", "Liquid", "< 3% haircut", "#34D399"],
    ["thin", "Thin", "3–15% haircut", "#F2B449"],
    ["trapped", "Trapped", "15–60% haircut", "#F08C5A"],
    ["dead", "Dead / no market", "> 60% or unsellable", "#F06A6A"],
  ].map(([k, l, d, c]) => ({ k, l, d, c, v: sum(k) }));
  const tot = T.paper || 1;
  return `<div class="mix">${rows.map((r) => `<i style="width:${(r.v / tot) * 100}%;background:${r.c}"></i>`).join("")}</div>
  <div class="mix-list">${rows
    .map((r) => `<div class="mix-item"><span class="sw" style="background:${r.c}"></span><span class="lbl">${r.l} <span class="muted" style="font-size:12px">· ${r.d}</span></span><span class="val">${usd(r.v, { compact: true })} · ${pct(r.v / tot, 0)}</span></div>`)
    .join("")}</div>
  <div style="margin-top:18px;padding-top:14px;border-top:1px solid var(--line)" class="kv">
    <dt>Tokens held</dt><dd>${tokens.length}</dd>
    <dt>Positions with issuer risk</dt><dd>${T.counts.flagged}</dd>
    <dt>Empty token accounts</dt><dd>${state.report.empties.length}</dd>
  </div>`;
}

const COLS = [
  { key: "name", label: "Token" },
  { key: "amount", label: "Balance" },
  { key: "price", label: "Price" },
  { key: "paper", label: "Paper value" },
  { key: "exit", label: "Exit value" },
  { key: "impact", label: "Sell-all impact" },
  { key: "max1", label: "Max @ 1% impact" },
  { key: "daysOut", label: "Patient exit" },
  { key: "flags", label: "Risk" },
];
function sortVal(t, k) {
  if (k === "name") return (t.symbol || "").toLowerCase();
  if (k === "price") return t.market?.price || 0;
  if (k === "flags") return t.flags.reduce((s, f) => s + (f.c === "bad" ? 10 : f.c === "warn" ? 3 : 0), 0);
  const v = t[k];
  return isFinite(v) ? v : 1e18;
}
function visibleTokens(tokens) {
  const q = state.query.trim().toLowerCase();
  return tokens
    .filter((t) => state.filter === "all" || (state.filter === "flagged" ? t.flags.some((f) => f.c === "bad" || f.c === "warn") : t.status === state.filter))
    .filter((t) => !q || [t.symbol, t.name, t.mintKey].some((s) => (s || "").toLowerCase().includes(q)))
    .sort((a, b) => {
      const x = sortVal(a, state.sort.key), y = sortVal(b, state.sort.key);
      return (x > y ? 1 : x < y ? -1 : 0) * state.sort.dir;
    });
}
function tableHtml(tokens) {
  const all = visibleTokens(tokens);
  const rows = state.showAll ? all : all.slice(0, 50);
  const head = COLS.map((c) => `<th data-sort="${c.key}" class="${state.sort.key === c.key ? "sorted" : ""}">${c.label}${state.sort.key === c.key ? `<span class="arr">${state.sort.dir < 0 ? "↓" : "↑"}</span>` : ""}</th>`).join("");
  if (!rows.length) return `<table><thead><tr>${head}</tr></thead></table><div class="empty">No tokens match this view.</div>`;
  return `<table><thead><tr>${head}</tr></thead><tbody>${rows
    .map((t) => {
      const imp = t.impact;
      const col = imp < 0.03 ? "#34D399" : imp < 0.15 ? "#F2B449" : imp < 0.6 ? "#F08C5A" : "#F06A6A";
      const allFlags = t.flags.filter((f) => f.c !== "ok");
      const flags = allFlags.slice(0, 2);
      return `<tr data-open="${esc(t.mintKey)}">
        <td><div class="tok">${tokIcon(t)}<div class="tok-n"><b>${esc(t.symbol)} <span class="status s-${t.status}">${t.phantom ? "spam" : t.status}</span></b><span>${esc(t.name)}</span></div></div></td>
        <td class="mono">${amt(t.amount)}</td>
        <td>${price(t.market?.price)}</td>
        <td>${usd(t.paper)}</td>
        <td><b>${usd(t.exit)}</b>${t.paper > 0 && t.haircut > 0.005 ? `<div class="down" style="font-size:11.5px">−${pct(t.haircut)}</div>` : ""}</td>
        <td>${t.paper > 0 ? `<span class="impact">${pct(imp)}<span class="meter"><i style="width:${Math.min(100, imp * 100)}%;background:${col}"></i></span></span>` : "—"}</td>
        <td>${t.isSol || t.isStable ? "Deep" : t.depth > 0 ? usd(t.max1, { compact: true }) : "—"}</td>
        <td>${t.paper > 0 ? (t.isSol || t.isStable ? "Instant" : days(t.daysOut)) : "—"}</td>
        <td><div class="flags">${flags.map((f) => `<span class="flag f-${f.c}" title="${esc(f.d)}">${esc(f.t)}</span>`).join("") || '<span class="muted">—</span>'}${allFlags.length > 2 ? `<span class="flag f-info">+${allFlags.length - 2}</span>` : ""}</div></td>
      </tr>`;
    })
    .join("")}</tbody></table>${all.length > rows.length ? `<div class="empty" style="padding:16px"><button class="btn btn-ghost btn-sm" id="showAll">Show all ${all.length} tokens</button></div>` : ""}`;
}

function cleanupHtml(r, T) {
  const owned = state.owner && state.owner.address === r.address;
  const solP = T.solPrice;
  const empt = r.empties;
  const dead = T.burnable;
  return `<div class="cleanup">
    <div class="cl-card">
      <div class="panel-h" style="margin:0"><h3>Empty token accounts</h3><span class="flag f-ok">Safe</span></div>
      <div class="cl-big">${T.rentEmpty.toFixed(4)} SOL <span class="muted" style="font-size:14px;font-weight:500">≈ ${usd(T.rentEmpty * solP)}</span></div>
      <p>${empt.length} token account${empt.length === 1 ? "" : "s"} with a zero balance still hold rent. Closing them returns the SOL to you and changes nothing else.</p>
      <div class="cl-actions">
        ${owned ? `<button class="btn btn-primary" id="closeEmpty" ${empt.length ? "" : "disabled"}>Reclaim ${T.rentEmpty.toFixed(4)} SOL</button>` : `<button class="btn btn-ghost" data-connect>Connect this wallet to reclaim</button>`}
        <span class="note">Batched, ${Math.ceil(empt.length / 18) || 0} transaction${Math.ceil(empt.length / 18) === 1 ? "" : "s"}. You sign each one.</span>
      </div>
    </div>
    <div class="cl-card">
      <div class="panel-h" style="margin:0"><h3>Dead &amp; dust tokens</h3><span class="flag f-warn">Burns tokens</span></div>
      <div class="cl-big">${T.rentDead.toFixed(4)} SOL <span class="muted" style="font-size:14px;font-weight:500">≈ ${usd(T.rentDead * solP)}</span></div>
      <p>Tokens worth under $1 at the exit. Burning the dust and closing the account frees the rent. Only tokens you tick are touched.</p>
      ${dead.length ? `<div class="cl-list">${dead
        .map((t) => `<label class="cl-item"><input type="checkbox" class="burnPick" value="${esc(t.mintKey)}" ${owned ? "" : "disabled"}>${tokIcon(t, 20).replace('class="ph"', 'class="ph" style="width:20px;height:20px;font-size:9px"')}<span class="grow"><b>${esc(t.symbol)}</b> <span class="muted">${amt(t.amount)}</span></span><span class="muted mono" style="font-size:12px">exit ${usd(t.exit)}</span></label>`)
        .join("")}</div>` : `<p class="note">No dead tokens found.</p>`}
      <div class="cl-actions">
        ${owned ? `<button class="btn btn-danger" id="burnDead" disabled>Burn selected &amp; reclaim</button><button class="btn btn-ghost btn-sm" id="pickAll" ${dead.length ? "" : "disabled"}>Select all</button>` : `<button class="btn btn-ghost" data-connect>Connect this wallet to clean up</button>`}
      </div>
    </div>
  </div>`;
}

function bindReport() {
  $$(".tab").forEach((b) => (b.onclick = () => { state.filter = b.dataset.f; render(); }));
  const s = $("#tblSearch");
  s.oninput = () => {
    state.query = s.value;
    $(".tbl-scroll").innerHTML = tableHtml(state.report.tokens);
    bindRows();
  };
  bindRows();
  $$(".bar-row").forEach((el) => (el.onclick = () => openDrawer(el.dataset.open)));
  $$("[data-connect]").forEach((b) => (b.onclick = () => connect()));
  const tp = $("#togglePhantom");
  if (tp) tp.onclick = () => { state.includePhantom = !state.includePhantom; render(); };
  const rp = $("#retryPartial");
  if (rp) rp.onclick = () => analyseWallet(state.address, { pushUrl: false });
  const ce = $("#closeEmpty");
  if (ce) ce.onclick = () => confirmCleanup("empty");
  const bd = $("#burnDead");
  if (bd) {
    const upd = () => (bd.disabled = !$$(".burnPick:checked").length);
    $$(".burnPick").forEach((c) => (c.onchange = upd));
    bd.onclick = () => confirmCleanup("burn");
    $("#pickAll").onclick = () => { $$(".burnPick").forEach((c) => (c.checked = true)); upd(); };
  }
}
function bindRows() {
  const sa = $("#showAll");
  if (sa) sa.onclick = () => { state.showAll = true; $(".tbl-scroll").innerHTML = tableHtml(state.report.tokens); bindRows(); };
  $$("th[data-sort]").forEach((th) => (th.onclick = () => {
    const k = th.dataset.sort;
    state.sort = { key: k, dir: state.sort.key === k ? -state.sort.dir : k === "name" ? 1 : -1 };
    $(".tbl-scroll").innerHTML = tableHtml(state.report.tokens);
    bindRows();
  }));
  $$("tbody tr[data-open]").forEach((tr) => (tr.onclick = () => openDrawer(tr.dataset.open)));
}

/* ---------------- drawer ---------------- */
async function openDrawer(key) {
  const t = state.report.tokens.find((x) => x.mintKey === key);
  if (!t) return;
  $("#scrim").hidden = false;
  const d = $("#drawer");
  d.classList.add("open");
  d.setAttribute("aria-hidden", "false");
  drawDrawer(t);
  const jobs = [];
  if (!t.isSol && !t.security && t.market) jobs.push(cg(`networks/solana/tokens/${t.mintAddr}/info`).then((j) => { t.security = j?.data?.attributes || {}; analyse(t); }).catch(() => (t.security = {})));
  if (!t.pools && t.market) jobs.push(cg(`networks/solana/tokens/${t.mintAddr}/pools`).then((j) => { t.pools = (j?.data || []).map(poolLite); }).catch(() => (t.pools = [])));
  await Promise.all(jobs);
  const top = (t.pools && t.pools[0]) || t.market?.topPools?.[0];
  if (!top && t.ohlcv === undefined) t.ohlcv = [];
  if (top && !t.ohlcv) {
    try {
      const j = await cg(`networks/solana/pools/${top.address}/ohlcv/day?limit=30&currency=usd`);
      t.ohlcv = (j?.data?.attributes?.ohlcv_list || []).slice().reverse();
    } catch { t.ohlcv = []; }
  }
  if (d.classList.contains("open") && d.dataset.key === key) drawDrawer(t);
}
function closeDrawer() {
  $("#drawer").classList.remove("open");
  $("#drawer").setAttribute("aria-hidden", "true");
  $("#scrim").hidden = true;
}

function drawDrawer(t) {
  const d = $("#drawer");
  d.dataset.key = t.mintKey;
  const sec = t.security;
  const top10 = sec?.holders?.distribution_percentage?.top_10;
  const pools = (t.pools || t.market?.topPools || []).slice(0, 6);
  const mi = t.mint;
  $("#drawerBody").innerHTML = `
    <div class="dr-head">${tokIcon(t, 46)}<div><h2>${esc(t.symbol)} <span class="status s-${t.status}" style="vertical-align:middle">${t.status}</span></h2><div class="muted">${esc(t.name)}${t.isSol ? "" : ` · <span class="mono">${short(t.mintAddr, 5)}</span>`}</div></div>
      <button class="icon-btn dr-close" id="drClose" aria-label="Close">✕</button></div>
    <div class="dr-kpis">
      <div><div class="k">Paper value</div><div class="v">${usd(t.paper)}</div></div>
      <div><div class="k">Exit value</div><div class="v up">${usd(t.exit)}</div></div>
      <div><div class="k">Haircut</div><div class="v ${t.haircut > 0.15 ? "down" : ""}">${t.paper > 0 ? pct(t.haircut) : "—"}</div></div>
    </div>
    ${t.flags.length ? `<div class="flags" style="justify-content:flex-start;max-width:none;margin:0 0 4px">${t.flags.map((f) => `<span class="flag f-${f.c}" title="${esc(f.d)}">${esc(f.t)}</span>`).join("")}</div>` : ""}

    ${t.paper > 0 && t.depth > 0 && !t.isSol ? `
    <div class="dr-sec">
      <h4>Exit simulator <span class="muted">drag to size your sale</span></h4>
      <input type="range" min="1" max="100" value="100" class="slider" id="simR" aria-label="Percent of position to sell">
      <div class="sim" id="simOut"></div>
      <div style="margin-top:12px">${exitCurve(t)}</div>
    </div>` : ""}

    <div class="dr-sec">
      <h4>Liquidity <span class="muted">Solana DEXs, via Coingecko</span></h4>
      <dl class="kv">
        <dt>Total pool reserves</dt><dd>${usd(t.market?.reserve)}</dd>
        <dt>Sell-side depth (modelled)</dt><dd>${usd(t.depth)}</dd>
        <dt>24h DEX volume</dt><dd>${usd(t.market?.vol24)}</dd>
        <dt>Largest sale under 1% impact</dt><dd>${t.isSol ? "Very large" : usd(t.max1)}</dd>
        <dt>Patient exit plan</dt><dd>${t.isSol || t.isStable ? "Instant" : isFinite(t.tranches) && t.paper > 0 ? `${t.tranches} sale${t.tranches === 1 ? "" : "s"} of ≤ ${usd(t.tranche, { compact: true })} over ${t.daysOut >= 365 ? "" : "~"}${days(t.daysOut)}` : "No buyers"}</dd>
        <dt>Market cap / FDV</dt><dd>${t.market?.mcap ? usd(t.market.mcap, { compact: true }) : "—"} / ${t.market?.fdv ? usd(t.market.fdv, { compact: true }) : "—"}</dd>
      </dl>
    </div>

    ${t.ohlcv && t.ohlcv.length > 2 ? `<div class="dr-sec"><h4>30-day price <span class="muted">top pool, daily close</span></h4>${priceChart(t.ohlcv)}</div>` : t.market && t.ohlcv === undefined ? `<div class="dr-sec"><h4>30-day price</h4><div class="sk" style="height:120px"></div></div>` : t.market ? `<div class="dr-sec"><h4>30-day price</h4><p class="note" style="margin:0">Not enough price history for this pool yet.</p></div>` : ""}

    ${!t.isSol ? `<div class="dr-sec">
      <h4>Issuer &amp; holder risk <span class="muted">on-chain mint + Coingecko</span></h4>
      <dl class="kv">
        <dt>Mint authority</dt><dd>${mi ? (mi.mintAuthority ? `<span class="warnc">Active · ${short(mi.mintAuthority)}</span>` : '<span class="up">Revoked</span>') : "—"}</dd>
        <dt>Freeze authority</dt><dd>${mi ? (mi.freezeAuthority ? `<span class="warnc">Active · ${short(mi.freezeAuthority)}</span>` : '<span class="up">Revoked</span>') : "—"}</dd>
        ${mi?.permanentDelegate ? `<dt>Permanent delegate</dt><dd class="down">${short(mi.permanentDelegate)}</dd>` : ""}
        ${mi?.feeBps ? `<dt>Transfer fee</dt><dd class="warnc">${(mi.feeBps / 100).toFixed(2)}%</dd>` : ""}
        <dt>Token program</dt><dd>${t.program === TOKEN_2022 ? "Token-2022" : "SPL Token"}</dd>
        <dt>Honeypot</dt><dd>${sec ? (sec.is_honeypot === "yes" ? '<span class="down">Yes</span>' : sec.is_honeypot === "no" ? '<span class="up">No</span>' : "Unknown") : "…"}</dd>
        <dt>Holders</dt><dd>${sec?.holders?.count ? Number(sec.holders.count).toLocaleString() : sec ? "—" : "…"}</dd>
        <dt>Top 10 holders</dt><dd>${top10 ? Number(top10).toFixed(1) + "%" : sec ? "—" : "…"}</dd>
        <dt>Coingecko trust score</dt><dd>${sec?.gt_score != null ? sec.gt_score.toFixed(0) + " / 100" : sec ? "—" : "…"}</dd>
      </dl>
    </div>` : ""}

    ${pools.length ? `<div class="dr-sec"><h4>Top pools <span class="muted">reserve · 24h volume</span></h4><div class="pools">${pools
      .map((p) => `<div class="pool"><a href="https://www.geckoterminal.com/solana/pools/${esc(p.address)}?utm_source=exitable&utm_medium=referral" target="_blank" rel="noopener"><b>${esc(p.name)}</b><div class="dex">${esc(p.dex)} · ${ago(p.created)} old</div></a><span class="mono">${usd(p.reserve, { compact: true })}</span><span class="mono muted">${usd(p.vol24, { compact: true })}</span></div>`)
      .join("")}</div></div>` : ""}

    <div class="dr-links">
      ${t.isSol ? "" : `<a class="btn btn-primary btn-sm" target="_blank" rel="noopener" href="https://jup.ag/swap/${esc(t.mintAddr)}-USDC">Get a live quote on Jupiter</a>`}
      ${t.market?.cgId ? `<a class="btn btn-ghost btn-sm" target="_blank" rel="noopener" href="https://www.coingecko.com/en/coins/${esc(t.market.cgId)}?utm_source=exitable&utm_medium=referral">Coingecko</a>` : ""}
      ${t.isSol ? "" : `<a class="btn btn-ghost btn-sm" target="_blank" rel="noopener" href="https://www.geckoterminal.com/solana/tokens/${esc(t.mintAddr)}?utm_source=exitable&utm_medium=referral">GeckoTerminal</a><a class="btn btn-ghost btn-sm" target="_blank" rel="noopener" href="https://solscan.io/token/${esc(t.mintAddr)}">Solscan</a>`}
    </div>
    <p class="note" style="margin-top:16px">Estimates from a constant-product model of aggregated Solana DEX liquidity. Concentrated-liquidity pools may give better fills. Data provided by <a href="https://www.coingecko.com/?utm_source=exitable&utm_medium=referral" target="_blank" rel="noopener">Coingecko</a>.</p>
  `;
  $("#drClose").onclick = closeDrawer;
  const r = $("#simR");
  if (r) {
    const upd = () => {
      const f = r.value / 100, v = t.paper * f, out = exitProceeds(v, t.depth, t.mint?.feeBps);
      $("#simOut").innerHTML = `<div><div class="k">Selling</div><div class="v">${r.value}% · ${usd(v, { compact: true })}</div></div><div><div class="k">You receive</div><div class="v up">${usd(out, { compact: true })}</div></div><div><div class="k">Price impact</div><div class="v ${impactOf(v, t.depth) > 0.1 ? "down" : ""}">${pct(impactOf(v, t.depth))}</div></div>`;
      const m = $("#curveMark");
      if (m) {
        const x = 40 + f * 440, y = 10 + (1 - out / v) * 0 ;
        const ratio = v > 0 ? out / v : 1;
        m.setAttribute("cx", x);
        m.setAttribute("cy", 12 + (1 - ratio) * 118);
      }
    };
    r.oninput = upd;
    upd();
  }
}

function exitCurve(t) {
  // x: share of position sold; y: proceeds per $1 of paper value
  const W = 500, H = 150, x0 = 40, x1 = 480, y0 = 12, y1 = 130;
  const pts = [];
  for (let i = 1; i <= 50; i++) {
    const f = i / 50, v = t.paper * f;
    const ratio = exitProceeds(v, t.depth, t.mint?.feeBps) / v;
    pts.push([x0 + f * (x1 - x0), y0 + (1 - ratio) * (y1 - y0)]);
  }
  const path = "M" + pts.map((p) => p.map((n) => n.toFixed(1)).join(",")).join("L");
  const area = path + `L${x1},${y1}L${pts[0][0]},${y1}Z`;
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Exit curve">
    <defs><linearGradient id="cg1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#34D399" stop-opacity=".25"/><stop offset="1" stop-color="#34D399" stop-opacity="0"/></linearGradient></defs>
    ${[0, 0.25, 0.5, 0.75, 1].map((g) => `<line x1="${x0}" x2="${x1}" y1="${y0 + g * (y1 - y0)}" y2="${y0 + g * (y1 - y0)}" stroke="#1C2333"/><text x="${x0 - 6}" y="${y0 + g * (y1 - y0) + 3}" text-anchor="end">${100 - g * 100}¢</text>`).join("")}
    <path d="${area}" fill="url(#cg1)"/><path d="${path}" fill="none" stroke="#34D399" stroke-width="2"/>
    <circle id="curveMark" r="5" fill="#07090F" stroke="#5EEAD4" stroke-width="2.5" cx="${x1}" cy="${pts[49][1]}"/>
    <text x="${x0}" y="${H - 2}">0%</text><text x="${x1}" y="${H - 2}" text-anchor="end">100% of position sold</text>
    <text x="${(x0 + x1) / 2}" y="${H - 2}" text-anchor="middle">cents received per $1 of paper value</text>
  </svg>`;
}

function priceChart(list) {
  const W = 500, H = 130, x0 = 6, x1 = 494, y0 = 8, y1 = 112;
  const closes = list.map((r) => r[4]);
  const lo = Math.min(...closes), hi = Math.max(...closes);
  const span = hi - lo || hi || 1;
  const pts = closes.map((c, i) => [x0 + (i / (closes.length - 1)) * (x1 - x0), y1 - ((c - lo) / span) * (y1 - y0)]);
  const path = "M" + pts.map((p) => p.map((n) => n.toFixed(1)).join(",")).join("L");
  const up = closes[closes.length - 1] >= closes[0];
  const c = up ? "#34D399" : "#F06A6A";
  const chg = (closes[closes.length - 1] / closes[0] - 1) * 100;
  const maxDD = (() => { let peak = closes[0], dd = 0; for (const x of closes) { peak = Math.max(peak, x); dd = Math.min(dd, x / peak - 1); } return dd; })();
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="30 day price">
    <defs><linearGradient id="pg1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c}" stop-opacity=".22"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></linearGradient></defs>
    <path d="${path}L${x1},${y1}L${x0},${y1}Z" fill="url(#pg1)"/><path d="${path}" fill="none" stroke="${c}" stroke-width="2"/>
    <text x="${x0}" y="${H - 2}">${new Date(list[0][0] * 1000).toLocaleDateString([], { month: "short", day: "numeric" })}</text>
    <text x="${x1}" y="${H - 2}" text-anchor="end">Today</text>
  </svg>
  <dl class="kv" style="margin-top:8px"><dt>${closes.length}-day change</dt><dd class="${up ? "up" : "down"}">${chg >= 0 ? "+" : ""}${chg.toFixed(1)}%</dd><dt>Max drawdown</dt><dd class="down">${(maxDD * 100).toFixed(1)}%</dd></dl>`;
}

/* ---------------- wallets ---------------- */
function detectWallets() {
  const list = [];
  const ph = window.phantom?.solana;
  if (ph?.isPhantom) list.push({ name: "Phantom", provider: ph, color: "#AB9FF2" });
  if (window.solflare?.isSolflare) list.push({ name: "Solflare", provider: window.solflare, color: "#FC7227" });
  if (window.backpack?.solana) list.push({ name: "Backpack", provider: window.backpack.solana, color: "#E33E3F" });
  else if (window.backpack?.isBackpack) list.push({ name: "Backpack", provider: window.backpack, color: "#E33E3F" });
  if (window.jupiter?.solana) list.push({ name: "Jupiter", provider: window.jupiter.solana, color: "#C7F284" });
  if (!list.length && window.solana?.connect) list.push({ name: "Solana wallet", provider: window.solana, color: "#34D399" });
  return list;
}
function connect() {
  const ws = detectWallets();
  const mobile = /Android|iPhone|iPad/i.test(navigator.userAgent);
  const here = encodeURIComponent(location.href);
  modal(`<h3>Connect a Solana wallet</h3>
    <p>Connecting is read-only. Exitable only asks for a signature when you choose to reclaim rent, and your wallet shows every instruction first.</p>
    <div class="wallets">${ws.length
      ? ws.map((w, i) => `<button class="wallet-opt" data-w="${i}"><span style="width:30px;height:30px;border-radius:8px;background:${w.color};display:grid;place-items:center;color:#111;font-weight:800">${w.name[0]}</span><b>${w.name}</b><span class="det">Detected</span></button>`).join("")
      : `<p class="note" style="margin:0">No Solana wallet extension found in this browser.</p>
         ${mobile ? `<a class="wallet-opt" href="https://phantom.app/ul/browse/${here}?ref=${encodeURIComponent(SITE)}"><b>Open in Phantom</b><span class="det">Mobile</span></a><a class="wallet-opt" href="https://solflare.com/ul/v1/browse/${here}?ref=${encodeURIComponent(SITE)}"><b>Open in Solflare</b><span class="det">Mobile</span></a>` : `<a class="wallet-opt" href="https://phantom.app/download" target="_blank" rel="noopener"><b>Get Phantom</b></a><a class="wallet-opt" href="https://solflare.com/download" target="_blank" rel="noopener"><b>Get Solflare</b></a>`}`}
    </div>
    <div class="modal-actions"><button class="btn btn-ghost" data-close>Cancel</button></div>`);
  $$("[data-w]").forEach((b) => (b.onclick = async () => {
    const w = ws[+b.dataset.w];
    try {
      const res = await w.provider.connect();
      const pk = (res?.publicKey || w.provider.publicKey).toString();
      state.owner = { name: w.name, provider: w.provider, address: pk };
      $("#connectLabel").textContent = short(pk);
      closeModal();
      toast(`Connected ${w.name}`);
      w.provider.on?.("disconnect", () => { state.owner = null; $("#connectLabel").textContent = "Connect wallet"; render(); });
      if (state.address !== pk) analyseWallet(pk);
      else render();
    } catch (e) {
      toast(e?.message || "Connection was cancelled", true);
    }
  }));
}

/* ---------------- cleanup transactions ---------------- */
function confirmCleanup(kind) {
  const r = state.report;
  let accts, toks = [];
  if (kind === "empty") {
    accts = r.empties.map((a) => ({ a, burn: 0n }));
  } else {
    const picked = new Set($$(".burnPick:checked").map((c) => c.value));
    toks = r.tokens.filter((t) => picked.has(t.mintKey) && isBurnable(t));
    accts = toks.flatMap((t) => t.accounts.map((a) => ({ a, burn: a.raw })));
  }
  if (!accts.length) return;
  const sol = accts.reduce((s, x) => s + x.a.lamports, 0) / 1e9;
  const per = kind === "empty" ? 18 : 9;
  const txs = Math.ceil(accts.length / per);
  modal(`<h3>${kind === "empty" ? "Reclaim rent from empty accounts" : "Burn dust & reclaim rent"}</h3>
    <p>${kind === "empty"
      ? `This closes <b>${accts.length}</b> empty token account${accts.length === 1 ? "" : "s"} and returns <b>${sol.toFixed(5)} SOL</b> to your wallet. No tokens move.`
      : `This <b>permanently burns</b> your balance of ${toks.map((t) => `<b>${esc(t.symbol)}</b>`).join(", ")} (estimated exit value ${usd(toks.reduce((s, t) => s + t.exit, 0))}) and closes ${accts.length} account${accts.length === 1 ? "" : "s"}, returning <b>${sol.toFixed(5)} SOL</b>. It can't be undone.`}</p>
    <dl class="kv"><dt>Transactions to sign</dt><dd>${txs}</dd><dt>Network fee (approx.)</dt><dd>${(txs * 0.00002).toFixed(5)} SOL</dd><dt>Rent returned to</dt><dd class="mono">${short(r.address, 6)}</dd></dl>
    ${kind === "burn" ? `<label class="cl-item" style="border:1px solid var(--line);border-radius:10px;margin-top:14px"><input type="checkbox" id="ack"> I understand these tokens will be destroyed.</label>` : ""}
    <div class="modal-actions"><button class="btn btn-ghost" data-close>Cancel</button><button class="btn ${kind === "empty" ? "btn-primary" : "btn-danger"}" id="goTx" ${kind === "burn" ? "disabled" : ""}>Review in wallet</button></div>`);
  const ack = $("#ack");
  if (ack) ack.onchange = () => ($("#goTx").disabled = !ack.checked);
  $("#goTx").onclick = () => runCleanup(accts, per);
}

async function runCleanup(accts, per) {
  const o = state.owner;
  if (!o || o.address !== state.address) return toast("Connect the wallet that owns these accounts.", true);
  const btn = $("#goTx");
  btn.disabled = true;
  btn.textContent = "Loading…";
  let w3;
  try {
    w3 = await import(WEB3_URL);
  } catch {
    return toast("Couldn't load the Solana transaction library. Check your connection.", true);
  }
  const { PublicKey, Transaction, TransactionInstruction, ComputeBudgetProgram } = w3;
  const owner = new PublicKey(o.address);
  let ok = 0, reclaimed = 0;
  for (let i = 0; i < accts.length; i += per) {
    const batch = accts.slice(i, i + per);
    btn.textContent = `Sign transaction ${Math.floor(i / per) + 1} of ${Math.ceil(accts.length / per)}…`;
    try {
      const tx = new Transaction();
      tx.add(ComputeBudgetProgram.setComputeUnitLimit({ units: 30000 + batch.length * 12000 }));
      tx.add(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 20000 }));
      for (const { a, burn } of batch) {
        const prog = new PublicKey(a.program);
        const acct = new PublicKey(a.pubkey);
        if (burn > 0n) {
          const data = new Uint8Array(10);
          data[0] = 15; // BurnChecked
          new DataView(data.buffer).setBigUint64(1, burn, true);
          data[9] = a.decimals;
          tx.add(new TransactionInstruction({ programId: prog, keys: [
            { pubkey: acct, isSigner: false, isWritable: true },
            { pubkey: new PublicKey(a.mint), isSigner: false, isWritable: true },
            { pubkey: owner, isSigner: true, isWritable: false },
          ], data }));
        }
        tx.add(new TransactionInstruction({ programId: prog, keys: [
          { pubkey: acct, isSigner: false, isWritable: true },
          { pubkey: owner, isSigner: false, isWritable: true },
          { pubkey: owner, isSigner: true, isWritable: false },
        ], data: Uint8Array.of(9) })); // CloseAccount
      }
      const bh = await rpc(call(1, "getLatestBlockhash", [{ commitment: "confirmed" }]));
      tx.recentBlockhash = bh.value.blockhash;
      tx.feePayer = owner;
      let sig;
      if (o.provider.signAndSendTransaction) {
        const res = await o.provider.signAndSendTransaction(tx);
        sig = res?.signature || res;
      } else {
        const signed = await o.provider.signTransaction(tx);
        const b64 = btoa(String.fromCharCode(...signed.serialize()));
        sig = await rpc(call(1, "sendTransaction", [b64, { encoding: "base64", preflightCommitment: "confirmed" }]));
      }
      if (typeof sig !== "string") sig = w3.bs58 ? w3.bs58.encode(sig) : String(sig);
      btn.textContent = "Confirming…";
      let confirmed = false;
      for (let k = 0; k < 30 && !confirmed; k++) {
        await sleep(1500);
        const st = await rpc(call(1, "getSignatureStatuses", [[sig]]));
        const s = st.value[0];
        if (s?.err) throw new Error("Transaction failed on-chain");
        confirmed = s && (s.confirmationStatus === "confirmed" || s.confirmationStatus === "finalized");
      }
      ok += batch.length;
      reclaimed += batch.reduce((s, x) => s + x.a.lamports, 0);
    } catch (e) {
      console.error(e);
      toast(e?.message?.includes("reject") || e?.code === 4001 ? "Signature rejected." : `Stopped: ${e?.message || e}`, true);
      break;
    }
  }
  closeModal();
  if (ok) {
    toast(`Closed ${ok} account${ok === 1 ? "" : "s"}, reclaimed ${(reclaimed / 1e9).toFixed(5)} SOL`);
    analyseWallet(state.address, { pushUrl: false });
  }
}

/* ---------------- share & export ---------------- */
async function shareCard() {
  const r = state.report;
  if (!r) return;
  const T = totals(r);
  const g = gradeFor(T.haircut);
  const c = document.createElement("canvas");
  c.width = 1200; c.height = 630;
  const x = c.getContext("2d");
  const bg = x.createLinearGradient(0, 0, 1200, 630);
  bg.addColorStop(0, "#0A1A18"); bg.addColorStop(1, "#07090F");
  x.fillStyle = bg; x.fillRect(0, 0, 1200, 630);
  const glow = x.createRadialGradient(950, 80, 0, 950, 80, 520);
  glow.addColorStop(0, "rgba(52,211,153,.22)"); glow.addColorStop(1, "rgba(52,211,153,0)");
  x.fillStyle = glow; x.fillRect(0, 0, 1200, 630);
  const logo = await new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = "/assets/logo.svg"; });
  if (logo) x.drawImage(logo, 64, 56, 56, 56);
  await document.fonts?.ready;
  x.fillStyle = "#E9EDF4"; x.font = "800 30px Inter, sans-serif"; x.fillText("Exitable", 136, 94);
  x.fillStyle = "#8B94A7"; x.font = "500 20px Inter, sans-serif"; x.fillText("EXIT REPORT · " + short(r.address, 5), 64, 170);
  x.font = "600 22px Inter, sans-serif"; x.fillText("Paper value", 64, 236); x.fillText("Exit value", 460, 236);
  x.fillStyle = "#E9EDF4"; x.font = "800 64px Inter, sans-serif"; x.fillText(usd(T.paper, { compact: true }), 64, 306);
  x.fillStyle = "#34D399"; x.fillText(usd(T.exit, { compact: true }), 460, 306);
  // bar
  const bw = 1072, bx = 64, by = 350;
  x.fillStyle = "rgba(240,106,106,.35)"; roundRect(x, bx, by, bw, 26, 8); x.fill();
  x.fillStyle = "#34D399"; roundRect(x, bx, by, Math.max(8, bw * (T.paper ? T.exit / T.paper : 1)), 26, 8); x.fill();
  x.fillStyle = "#8B94A7"; x.font = "500 20px Inter, sans-serif";
  x.fillText(`Liquidity haircut ${pct(T.haircut)} · ${r.tokens.length} tokens · ${(T.rentEmpty + T.rentDead).toFixed(3)} SOL reclaimable rent`, 64, 418);
  // grade
  const gc = { A: "#34D399", B: "#5EEAD4", C: "#F2B449", D: "#F08C5A", F: "#F06A6A" }[g];
  x.strokeStyle = gc; x.lineWidth = 3; roundRect(x, 1000, 150, 136, 136, 26); x.stroke();
  x.fillStyle = gc; x.font = "800 84px Inter, sans-serif"; x.textAlign = "center"; x.fillText(g, 1068, 248); x.textAlign = "left";
  x.fillStyle = "#8B94A7"; x.font = "600 16px Inter, sans-serif"; x.fillText("EXIT GRADE", 1020, 310);
  // worst positions
  const worst = [...r.tokens].filter((t) => t.paper > 0 && counted(t)).sort((a, b) => b.paper - b.exit - (a.paper - a.exit)).slice(0, 3);
  x.font = "600 20px Inter, sans-serif";
  worst.forEach((t, i) => {
    const y = 486 + i * 34;
    x.fillStyle = "#E9EDF4"; x.fillText(t.symbol.slice(0, 12), 64, y);
    x.fillStyle = "#8B94A7"; x.fillText(`${usd(t.paper, { compact: true })} on paper → ${usd(t.exit, { compact: true })} at exit`, 240, y);
  });
  x.fillStyle = "#5D667A"; x.font = "500 17px Inter, sans-serif";
  x.fillText(location.host + "  ·  Powered by Coingecko API", 64, 600);
  const url = c.toDataURL("image/png");
  const link = `${SITE}/?w=${r.address}`;
  const text = `My Solana bag is ${usd(T.paper, { compact: true })} on paper but ${usd(T.exit, { compact: true })} at the exit (${pct(T.haircut)} liquidity haircut, grade ${g}). Check yours:`;
  modal(`<h3>Share this exit report</h3><img class="share-prev" src="${url}" alt="Exit report card">
    <div class="modal-actions"><button class="btn btn-ghost" id="cpLink">Copy link</button><a class="btn btn-ghost" download="exitable-${short(r.address, 4)}.png" href="${url}">Download PNG</a><a class="btn btn-primary" target="_blank" rel="noopener" href="https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(link)}">Post on X</a></div>`);
  $("#cpLink").onclick = () => navigator.clipboard.writeText(link).then(() => toast("Link copied"));
}
function roundRect(x, a, b, w, h, r) {
  x.beginPath(); x.moveTo(a + r, b); x.arcTo(a + w, b, a + w, b + h, r); x.arcTo(a + w, b + h, a, b + h, r); x.arcTo(a, b + h, a, b, r); x.arcTo(a, b, a + w, b, r); x.closePath();
}
function exportCsv() {
  const r = state.report;
  if (!r) return;
  const rows = [["symbol", "name", "mint", "balance", "price_usd", "paper_value_usd", "exit_value_usd", "haircut_pct", "sell_all_impact_pct", "max_sale_at_1pct_usd", "patient_exit_days", "status", "flags"]];
  for (const t of r.tokens) rows.push([t.symbol, t.name, t.isSol ? "SOL" : t.mintAddr, t.amount, t.market?.price ?? "", t.paper.toFixed(2), t.exit.toFixed(2), (t.haircut * 100).toFixed(2), (t.impact * 100).toFixed(2), isFinite(t.max1) ? t.max1.toFixed(2) : "", isFinite(t.daysOut) ? t.daysOut.toFixed(1) : "never", t.status, t.flags.map((f) => f.t).join("; ")]);
  const csv = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n") + "\n\n\"Data provided by Coingecko (https://www.coingecko.com)\"";
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([csv], { type: "text/csv" })), download: `exitable-${r.address}.csv` });
  a.click();
}

/* ---------------- modal ---------------- */
function modal(html) {
  $("#modalBody").innerHTML = html;
  $("#modal").hidden = false;
  $$("[data-close]", $("#modal")).forEach((b) => (b.onclick = closeModal));
}
function closeModal() { $("#modal").hidden = true; }

/* ---------------- boot ---------------- */
function showLanding() {
  $("#landing").hidden = false;
  $("#report").hidden = true;
  state.address = null;
  document.title = "Exitable — What your Solana portfolio is worth at the exit";
}
function route() {
  const w = new URLSearchParams(location.search).get("w");
  if (w && isAddr(w)) analyseWallet(w, { pushUrl: false });
  else showLanding();
}

$("#searchForm").onsubmit = (e) => {
  e.preventDefault();
  const v = $("#addrInput").value.trim();
  if (!isAddr(v)) return toast("Paste a valid Solana wallet address.", true);
  analyseWallet(v);
};
$("#connectBtn").onclick = () => (state.owner ? analyseWallet(state.owner.address) : connect());
$("#connectInline").onclick = connect;
$("#refreshBtn").onclick = () => state.address && analyseWallet(state.address, { pushUrl: false });
$("#shareBtn").onclick = shareCard;
$("#csvBtn").onclick = exportCsv;
$("#copyAddr").onclick = () => navigator.clipboard.writeText(state.address).then(() => toast("Address copied"));
$("#scrim").onclick = closeDrawer;
$("#modal").onclick = (e) => { if (e.target.id === "modal") closeModal(); };
document.addEventListener("keydown", (e) => { if (e.key === "Escape") { closeDrawer(); closeModal(); } });
window.addEventListener("popstate", route);

const SAMPLES = window.EXITABLE_SAMPLES || [];
if (SAMPLES.length) $("#sampleWrap").innerHTML = "Try: " + SAMPLES.map((s) => `<button class="chip" type="button" data-sample="${esc(s.address)}">${esc(s.label)}</button>`).join(" ");
$$("[data-sample]").forEach((b) => (b.onclick = () => analyseWallet(b.dataset.sample)));

health.then((j) => j.source && setSource(j.source));
route();

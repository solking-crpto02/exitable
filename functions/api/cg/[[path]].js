// GET /api/cg/<onchain path>  ->  CoinGecko onchain API, with the key kept server-side and edge caching.
import { upstream, json } from "../../_lib.js";

const B58 = "[1-9A-HJ-NP-Za-km-z]{32,44}";
// Only the Solana endpoints Exitable needs are allowed through, with the TTL each one is cached for (seconds).
const ROUTES = [
  { re: new RegExp(`^networks/solana/tokens/multi/${B58}(,${B58}){0,29}$`), ttl: 60, query: ["include"] },
  { re: new RegExp(`^networks/solana/tokens/${B58}/info$`), ttl: 900, query: [] },
  { re: new RegExp(`^networks/solana/tokens/${B58}/pools$`), ttl: 120, query: ["page", "sort"] },
  { re: new RegExp(`^networks/solana/pools/${B58}/ohlcv/(day|hour)$`), ttl: 600, query: ["limit", "aggregate", "currency"] },
];

export async function onRequestGet({ request, env, params, waitUntil }) {
  const path = (params.path || []).join("/");
  const route = ROUTES.find((r) => r.re.test(path));
  if (!route) return json({ error: "route_not_allowed" }, 404);

  const inUrl = new URL(request.url);
  const qs = new URLSearchParams();
  for (const k of route.query) if (inUrl.searchParams.has(k)) qs.set(k, inUrl.searchParams.get(k).slice(0, 40));
  const q = qs.toString();

  const up = upstream(env);
  const target = `${up.base}/${path}${q ? "?" + q : ""}`;

  // Edge cache keyed on the public URL (the key never appears in it).
  const cache = caches.default;
  const cacheKey = new Request(`https://exitable-cache.internal/${up.source}/${path}?${q}`);
  const hit = await cache.match(cacheKey);
  if (hit) {
    const h = new Response(hit.body, hit);
    h.headers.set("x-cache", "HIT");
    return h;
  }

  let res;
  for (let attempt = 0; attempt < 3; attempt++) {
    res = await fetch(target, { headers: { accept: "application/json", ...up.headers } });
    if (res.status !== 429) break;
    await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
  }
  const body = await res.text();
  const out = new Response(body, {
    status: res.status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": res.ok ? `public, max-age=${Math.min(route.ttl, 60)}` : "no-store",
      "x-data-source": up.source,
      "x-cache": "MISS",
    },
  });
  if (res.ok) {
    const toCache = new Response(body, { headers: { "content-type": "application/json; charset=utf-8", "cache-control": `public, max-age=${route.ttl}`, "x-data-source": up.source } });
    waitUntil(cache.put(cacheKey, toCache));
  }
  return out;
}

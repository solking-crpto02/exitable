// Shared helpers for Exitable's Pages Functions.

/**
 * Pick the CoinGecko onchain API upstream from the environment.
 *  - COINGECKO_API_KEY + COINGECKO_API_PLAN=pro  -> pro-api.coingecko.com (Analyst / Lite / Pro keys)
 *  - COINGECKO_API_KEY + COINGECKO_API_PLAN=demo -> api.coingecko.com (free Demo keys)
 *  - no key -> CoinGecko's public onchain API (api.geckoterminal.com), same schema, lower rate limit
 */
export function upstream(env) {
  const key = (env.COINGECKO_API_KEY || "").trim();
  const plan = (env.COINGECKO_API_PLAN || "pro").trim().toLowerCase();
  if (key && plan === "demo") {
    return { base: "https://api.coingecko.com/api/v3/onchain", headers: { "x-cg-demo-api-key": key }, source: "coingecko-demo" };
  }
  if (key) {
    return { base: "https://pro-api.coingecko.com/api/v3/onchain", headers: { "x-cg-pro-api-key": key }, source: "coingecko-pro" };
  }
  return { base: "https://api.geckoterminal.com/api/v2", headers: { Accept: "application/json;version=20230302" }, source: "coingecko-public" };
}

export function json(body, status = 200, extra = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "access-control-allow-origin": "*", ...extra },
  });
}

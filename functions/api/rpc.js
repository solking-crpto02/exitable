// POST /api/rpc  ->  Solana JSON-RPC, limited to the read methods Exitable uses plus sendTransaction.
import { json } from "../_lib.js";

const ALLOWED = new Set([
  "getBalance",
  "getTokenAccountsByOwner",
  "getLatestBlockhash",
  "getSignatureStatuses",
  "getMultipleAccounts",
  "getAccountInfo",
  "sendTransaction",
]);

export async function onRequestPost({ request, env }) {
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "bad_json" }, 400);
  }
  const calls = Array.isArray(body) ? body : [body];
  if (calls.length > 10 || calls.some((c) => !c || !ALLOWED.has(c.method))) return json({ error: "method_not_allowed" }, 403);

  // The public endpoint (api.mainnet-beta.solana.com) refuses server and browser traffic,
  // so a private RPC URL (Helius, Triton, QuickNode, ...) must be configured.
  const rpc = env.SOLANA_RPC_URL;
  if (!rpc) return json({ error: "rpc_not_configured" }, 503);
  const res = await fetch(rpc, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return new Response(await res.text(), { status: res.status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}

// GET /api/health  ->  which data source is active (never the key itself).
import { upstream, json } from "../_lib.js";

export function onRequestGet({ env }) {
  const up = upstream(env);
  return json({ ok: true, source: up.source, rpc: env.SOLANA_RPC_URL ? "configured" : "missing" }, 200, { "cache-control": "no-store" });
}

// A wallet has to have a past before it can be paid, so one person can't fill the top three with fresh wallets.
import { MINAGE, MINTX } from "../public/rules.js";
const urls = () => [process.env.RPC_URL, "https://solana-rpc.publicnode.com", "https://api.mainnet-beta.solana.com"].filter(Boolean);
export async function history(w) {
  let err; for (const u of urls()) try { const r = await fetch(u, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getSignaturesForAddress", params: [w, { limit: 1000 }] }), signal: AbortSignal.timeout(7000) }), j = await r.json(); if (Array.isArray(j.result)) return j.result; err = new Error(j.error?.message || "rpc " + r.status); } catch (e) { err = e; } throw err;
}
export const passes = (l, now) => l.length >= 1000 || (l.length >= MINTX && l.at(-1).blockTime > 0 && l.at(-1).blockTime * 1000 < now - MINAGE * 864e5);
// a yes is kept for good, a no is looked up again after ten minutes
export async function eligible(io, w) {
  const name = `w/${w}.json`, now = io.now(), old = await io.blob.read(name); if (old?.ok || (old && now - old.at < 6e5)) return old.ok;
  const ok = passes(await io.history(w), now); await io.blob.write(name, { ok, at: now }); return ok;
}

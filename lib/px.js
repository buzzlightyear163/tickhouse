// One-second closes from OKX. Several players asking for the same coin share one request.
import { MARKETS, toMap } from "../public/rules.js";
const ids = new Set(MARKETS.map(m => m.id)), hosts = ["https://www.okx.com", "https://eea.okx.com"];
const get = async path => { let err; for (const h of hosts) try { const r = await fetch(h + path, { signal: AbortSignal.timeout(3500) }), j = await r.json(); if (j.code === "0" && j.data?.length) return j.data; err = new Error(j.msg || "empty " + r.status); } catch (e) { err = e; } throw err; };
// newest first from OKX, returned oldest first as [first second, closes]
const pack = d => { const a = d.map(x => [Math.floor(x[0] / 1000), +x[4]]).reverse(), out = [], t0 = a[0][0]; let i = 0, v = a[0][1]; for (let t = t0; t <= a.at(-1)[0]; t++) { if (a[i]?.[0] === t) v = a[i++][1]; out.push(v); } return [t0, out]; };
const live = new Map();
export async function recent(m, n = 300) {
  if (!ids.has(m)) throw new Error("market"); const k = m + n, hit = live.get(k); if (hit && Date.now() - hit.at < 700) return hit.p;
  const p = get(`/api/v5/market/candles?bar=1s&limit=${n}&instId=${m}-USDT-SWAP`).then(pack); live.set(k, { at: Date.now(), p }); p.catch(() => live.delete(k)); return p;
}
// the seconds from..to, for settling a round, also long after it ended
export async function span(m, from, to) {
  if (!ids.has(m)) throw new Error("market"); const now = Math.floor(Date.now() / 1000);
  // a second is final once the next one has started
  const last = Math.min(to, now - 1);
  if (now - from < 280) { const [t0, c] = await recent(m); if (t0 <= from) return toMap(t0, c.slice(0, Math.max(0, last - t0 + 1))); }
  const d = await get(`/api/v5/market/history-candles?bar=1s&limit=100&instId=${m}-USDT-SWAP&after=${(last + 1) * 1000}&before=${(from - 1) * 1000}`); const [t0, c] = pack(d); return toMap(t0, c);
}

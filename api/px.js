// ?all=1 the last seconds of every coin, ?m=PENGU five minutes of one coin
import { MARKETS } from "../public/rules.js"; import { recent } from "../lib/px.js";
export default async (req, res) => { try {
  const m = String(req.query.m || ""), list = m ? MARKETS.filter(x => x.id === m) : MARKETS; if (!list.length) return res.status(404).json({ error: "Unknown coin" });
  const got = await Promise.allSettled(list.map(x => recent(x.id, m || req.query.long ? 300 : 12))), out = {}; got.forEach((g, i) => { if (g.status === "fulfilled") out[list[i].id] = g.value; });
  if (!Object.keys(out).length) throw got[0].reason; res.setHeader("Cache-Control", "public, max-age=0, s-maxage=1"); res.json({ now: Date.now(), m: out });
} catch (e) { console.error("px", String(e)); res.setHeader("Cache-Control", "no-store"); res.status(503).json({ error: "Prices are paused" }); } };

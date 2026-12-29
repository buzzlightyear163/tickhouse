import { login, player } from "../lib/auth.js"; import * as G from "../lib/game.js";
export default async (req, res) => { res.setHeader("Cache-Control", "no-store"); try {
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" }); const q = req.body || {};
  if (q.op === "login") { const tok = login(q); return tok ? res.json({ tok }) : res.status(401).json({ error: "The signature didn't match. Check your device's clock and try again." }); }
  const w = player(q.tok); if (!w) return res.status(401).json({ error: "Connect your wallet again." });
  if (q.op === "me") return res.json(await G.me(w));
  if (q.op === "check") return res.json({ ok: await G.canWin(w) });
  if (q.op === "bet") return res.json(await G.bet(w, q.state, q));
  if (q.op === "cash") return res.json(await G.cash(w, q.id));
  if (q.op === "done") return res.json(await G.done(w, q.id));
  res.status(400).json({ error: "Unknown request" });
} catch (e) { if (!e.code || typeof e.code !== "number") console.error("play", e); res.status(typeof e.code === "number" ? e.code : 500).json({ error: typeof e.code === "number" ? e.message : "Something went wrong. Try again." }); } };

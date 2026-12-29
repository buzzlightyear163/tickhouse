import { pay } from "../lib/pay.js";
export default async (req, res) => { res.setHeader("Cache-Control", "no-store"); try { const r = await pay(); console.log("pay", JSON.stringify(r.notes || r.note)); res.json({ ok: true }); } catch (e) { console.error("pay", e); res.status(500).json({ error: "Payout run failed" }); } };

// Pays the top three of the hour that just ended, out of the pot wallet, in one transaction.
// The signed transaction is stored under a name that can only be created once before it is sent, so an hour can't be paid twice.
import * as G from "./game.js";
import { MINT, SHARE, SPLIT } from "./coin.js";
import { MINROUNDS } from "../public/rules.js";
export const KEEP = 10_000_000, MIN = 30_000_000, SOL = 1e9; // lamports left for network fees, smallest pot worth paying
export async function winners(top, pot, ok) {
  const out = []; for (const t of top) { if (out.length === SPLIT.length || !(t.v > 0)) break; if (t.n >= MINROUNDS && await ok(t.w)) out.push({ w: t.w, v: t.v, lamports: Math.floor(pot * SPLIT[out.length] / 100) }); } return out;
}
export async function pay(io = {}) {
  const blob = G.io.blob, now = G.io.now(), raw = process.env.PAYOUT_SECRET?.trim(); if (!raw && !io.chain) return { note: "no pot wallet yet" };
  const lock = await blob.read("paylock.json"); if (lock?.at > now - 40e3) return { note: "busy" }; await blob.write("paylock.json", { at: now });
  const c = io.chain || (await import("./chain.cjs")).default.chain(raw), h = G.hourOf(now) - 1, notes = [];
  const load = n => blob.read(n), before = await blob.read("pot.json"), names = await blob.names("paid/"), past = await Promise.all(names.slice(-12).reverse().map(load));
  const due = !past.some(p => p.h === h) && now - (h + 1) * 36e5 > 15e3;
  let fees = null; if (MINT) try { fees = await c.split(MINT, due || Math.floor(now / 6e4) % 5 === 0, SHARE); if (fees.note) notes.push(fees.note); } catch (e) { notes.push("fees: " + String(e.message || e).slice(0, 140)); }
  if (due) {
    const done = async d => { const x = { h, at: G.io.now(), win: [], ...d }; x.sum = (past[0]?.sum || 0) + x.win.reduce((n, w) => n + w.lamports, 0); await blob.once(`paid/${h}.json`, x); past.unshift(x); notes.push(x.sig ? "paid " + x.sig : x.note); };
    const tries = await blob.names(`pay/${h}-`), last = tries.length ? await load(tries.at(-1)) : null; let st = last ? await c.settle(last, 1) : "none";
    if (st === "paid") await done({ sig: last.sig, win: last.win });
    else if (st !== "waiting" && tries.length < 6) {
      const pot = await c.balance() - KEEP;
      if (pot < MIN) await done({ note: "The pot was too small and moved to the next hour." });
      else {
        const top = []; for (const t of (await G.ranking(h)).slice(0, 15)) top.push(await G.audit(h, t.w)); top.sort((a, b) => b.v - a.v || a.n - b.n);
        const win = await winners(top, pot, async w => w !== c.me && await G.canWin(w) && await c.canReceive(w));
        if (!win.length) await done({ note: "Nobody qualified, so the pot moved to the next hour." });
        else { const tx = await c.sign(win), rec = { ...tx, win }; if (!(await blob.once(`pay/${h}-${tries.length + 1}.json`, rec))) return { note: "busy" }; await c.send(tx.wire); st = await c.settle(rec, 16); notes.push(st); if (st === "paid") await done({ sig: tx.sig, win }); }
      }
    } else notes.push(st);
  }
  const bal = Math.max(0, await c.balance() - KEEP), pot = { at: now, wallet: c.me, sol: +((bal + (fees?.waiting || 0)) / SOL).toFixed(4), share: fees?.ours || SHARE, fees: +((before?.fees || 0) + (fees?.claimed || 0) / SOL).toFixed(4), sum: +((past[0]?.sum || 0) / SOL).toFixed(3), past: past.slice(0, 8).map(p => ({ h: p.h, sig: p.sig || "", note: p.note || "", win: p.win.map(w => ({ w: w.w, v: w.v, sol: +(w.lamports / SOL).toFixed(4) })) })) };
  await blob.write("pot.json", pot); return { ...pot, notes };
}

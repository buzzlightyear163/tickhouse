// One hour is one tournament. A player's rounds are numbered files, g/<hour>/<wallet>/<number>.json, made once each and in order.
// The browser carries a signed state between rounds, so an old state can't be replayed: its next number is already taken.
import * as R from "../public/rules.js";
import { open, seal } from "./auth.js";
import { blob } from "./store.js";
import * as feed from "./px.js";
import { eligible, history } from "./wallet.js";
export const io = { blob, feed, history, now: () => Date.now() };
const pad = n => String(n).padStart(4, "0"), dir = (h, w) => `g/${h}/${w}/`, bad = (msg, code = 400) => Object.assign(new Error(msg), { code });
export const hourOf = ms => Math.floor(ms / R.HOUR);
const fresh = (h, w) => ({ h, w, n: 0, c: R.START, r: 0 }); // n next round number, c chips, r refills
const state = s => ({ state: seal("state", s), chips: s.c, refills: s.r, rounds: s.n - s.r, hour: s.h });
const score = s => s.c - R.START * (1 + s.r);
// the name carries the score and the round, so the leaderboard and the feed only have to list names
const mark = (s, f) => io.blob.write(`s/${s.h}/${s.w}~${pad(s.n)}~${s.r}~${score(s)}` + (f?.res ? `~${f.b.g}~${f.b.m}~${R.cost(f.b)}~${f.res.pay}~${f.res.t}` : ""), 1);
export const canWin = w => eligible(io, w);
const candles = (b, to) => io.feed.span(b.m, b.o - 2, to);

// finishes the round in record b if its time is up. Returns the state after it, and the result.
async function finish(b) {
  if (b.g === "refill") return { s: { h: b.h, w: b.w, n: b.n + 1, c: b.c + R.START, r: b.r + 1 } };
  if (b.g === "cash") { const x = await io.blob.read(`${dir(b.h, b.w)}${pad(b.n)}-c.json`); if (x) b = { ...b, cash: x.t }; }
  const now = Math.floor(io.now() / 1000) - 1, res = R.settle(b, await candles(b, R.endOf(b)), now);
  if (!res.done) return { b, res };
  // whichever comes first, the player's exit or the end of the round, is the one that is written down
  if (b.g === "cash" && !b.cash && !(await io.blob.once(`${dir(b.h, b.w)}${pad(b.n)}-c.json`, { t: null }))) { const x = await io.blob.read(`${dir(b.h, b.w)}${pad(b.n)}-c.json`); if (x?.t) return finish({ ...b, cash: x.t }); }
  return { b, res, s: { h: b.h, w: b.w, n: b.n + 1, c: b.c - R.cost(b) + res.pay, r: b.r } };
}
export async function me(w) {
  const h = hourOf(io.now()), names = (await io.blob.names(dir(h, w))).filter(n => /\/\d{4}\.json$/.test(n)); if (!names.length) return state(fresh(h, w));
  const b = await io.blob.read(names.at(-1)), f = await finish(b); return f.s ? state(f.s) : { chips: b.c - R.cost(b), refills: b.r, rounds: b.n - b.r, hour: h, bet: pub(f.b) };
}
const pub = b => ({ g: b.g, m: b.m, stake: b.stake, pick: b.pick, o: b.o, u: b.u, cash: b.cash, id: seal("bet", b) });
function current(w, tok) { const h = hourOf(io.now()), s = open("state", tok); return s && s.w === w && s.h === h ? s : null; }
export async function bet(w, tok, q) {
  const now = io.now(), h = hourOf(now); let s = current(w, tok);
  if (!s) { const m = await me(w); if (m.bet) throw bad("You already have a round running.", 409); s = open("state", m.state); }
  if (q.g === "refill") { if (s.c >= R.REFILL_AT) throw bad("You still have chips."); const b = { ...s, g: "refill" }; if (!(await io.blob.once(dir(h, w) + pad(s.n) + ".json", b))) throw bad("Out of step. Reloading your chips.", 409); const f = (await finish(b)).s; await mark(f); return state(f); }
  const pick = R.clean(q.g, q.pick), o = R.openAt(now);
  if (!pick || !R.STAKES.includes(q.stake) || !R.MARKETS.some(m => m.id === q.m)) throw bad("That bet isn't valid.");
  if ((o + R.LEN[q.g] + 3) * 1000 > (h + 1) * R.HOUR) throw bad("This hour is almost over. A new one starts on the hour.");
  const [t0, c] = await io.feed.recent(q.m), b = { ...s, g: q.g, m: q.m, stake: q.stake, pick, o, u: +R.unit(R.toMap(t0, c), t0 + c.length - 2).toPrecision(4) };
  if (R.cost(b) > s.c) throw bad("Not enough chips.");
  if (now - (t0 + c.length) * 1000 > 6000) throw bad("Prices are paused. Try again in a moment.", 503);
  if (!(await io.blob.once(dir(h, w) + pad(s.n) + ".json", b))) throw bad("Out of step. Reloading your chips.", 409);
  return { chips: s.c - R.cost(b), bet: pub(b) };
}
const own = (w, id) => { const b = open("bet", id); if (!b || b.w !== w) throw bad("Unknown round."); return b; };
export async function cash(w, id) {
  const b = own(w, id), t = io.now(); if (b.g !== "cash") throw bad("This game can't be cashed out."); if (R.cashAt(t) <= b.o) throw bad("The round hasn't started yet.");
  const name = `${dir(b.h, b.w)}${pad(b.n)}-c.json`; if (R.cashAt(t) < b.o + R.LEN.cash) await io.blob.once(name, { t }); return done(w, id);
}
export async function done(w, id) { const f = await finish(own(w, id)); if (!f.s) return { wait: true, cash: f.b.cash }; await mark(f.s, f); return { ...state(f.s), result: f.res, cash: f.b.cash }; }

// the best score of every player this hour, from the file names alone
export const scores = h => io.blob.names(`s/${h}/`);
export const latest = names => names.map(n => n.split("/")[2].split("~")).filter(x => x.length === 9).map(([w, , , , g, m, cost, pay, t]) => ({ w, g, m, cost: +cost, pay: +pay, t: +t })).sort((a, b) => b.t - a.t).slice(0, 12);
export async function ranking(h, names) {
  const by = new Map(); for (const n of names || await scores(h)) { const [w, k, r, v] = n.split("/")[2].split("~"); by.set(w, { w, n: +k - +r, v: +v }); } // names are sorted, so the latest round wins
  return [...by.values()].filter(x => x.n > 0).sort((a, b) => b.v - a.v || a.n - b.n);
}
// the score rebuilt from the player's last round, used before anyone is paid
export async function audit(h, w) { const names = (await io.blob.names(dir(h, w))).filter(n => /\/\d{4}\.json$/.test(n)); if (!names.length) return null; const f = await finish(await io.blob.read(names.at(-1))); if (!f.s) throw new Error("round still open for " + w); return { w, n: f.s.n - f.s.r, v: score(f.s) }; }

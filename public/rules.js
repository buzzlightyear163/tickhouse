// The rules of every game. The server and the browser run this same file, so anyone can check a round.
// Prices are one-second closes from OKX. The price used at second t is the average of the closes at t, t-1 and t-2.
export const MARKETS = [["PENGU", "Pudgy Penguins"], ["FARTCOIN", "Fartcoin"], ["PEPE", "Pepe"], ["PUMP", "Pump.fun"], ["DOGE", "Dogecoin"], ["SOL", "Solana"]].map(([id, name]) => ({ id, name }));
export const HOUR = 36e5, START = 1000, STAKES = [25, 50, 100, 250], WAIT = 3, MINROUNDS = 10, REFILL_AT = 25;
// Made by tools/odds.py. One unit is the coin's typical 15-second move right now. 0 = not offered.
export const ODDS = {"range": [[6.46, 3.79, 2.77, 2.28, 2.03, 1.89, 1.81, 1.77, 1.74, 1.73, 1.72], [3.79, 2.57, 2.03, 1.75, 1.59, 1.5, 1.45, 1.42, 1.41, 1.4, 1.4], [2.77, 2.03, 1.67, 1.47, 1.36, 1.29, 1.25, 1.23, 1.22, 1.22, 1.21], [2.28, 1.75, 1.47, 1.32, 1.22, 1.17, 1.14, 1.12, 1.11, 1.11, 1.11], [2.03, 1.59, 1.36, 1.22, 1.15, 1.1, 1.07, 1.06, 0, 0, 0], [1.89, 1.5, 1.29, 1.17, 1.1, 1.06, 0, 0, 0, 0, 0], [1.81, 1.45, 1.25, 1.14, 1.07, 0, 0, 0, 0, 0, 0], [1.77, 1.42, 1.23, 1.12, 1.06, 0, 0, 0, 0, 0, 0], [1.74, 1.41, 1.22, 1.11, 0, 0, 0, 0, 0, 0, 0], [1.73, 1.4, 1.22, 1.11, 0, 0, 0, 0, 0, 0, 0], [1.72, 1.4, 1.21, 1.11, 0, 0, 0, 0, 0, 0, 0]], "grid": [[0, 1.65, 2.17, 2.56], [2.83, 2.27, 2.59, 2.91], [16.85, 5.56, 4.39, 4.24], [25.0, 21.84, 10.51, 7.93], [25.0, 25.0, 25.0, 18.83]], "brk": [[0.5, 1.9, 0.004], [1.0, 2.53, 0.046], [2.0, 4.82, 0.209]]};
export const STEP = .25, KMIN = 2, KMAX = 12, ROW = .5, ROWS = 4, SLOT = 4, STOP = .5, CASH = { start: .93, speed: .5, max: 10, secs: 60 }, CANDLE = 1.92;
export const LEN = { candle: 15, grid: 16, range: 15, brk: 40, cash: CASH.secs };
export const at = (c, t) => (c.get(t) + c.get(t - 1) + c.get(t - 2)) / 3;
export const toMap = (t0, closes) => new Map(closes.map((v, i) => [t0 + i, v]));
// typical 15-second move over the last minutes, as a share of the price
export function unit(c, end) { let s = 0, n = 0; for (let t = end; t > end - 270; t--) { const a = at(c, t), b = at(c, t - 15); if (a && b) { s += (a / b - 1) ** 2; n++; } } return Math.max(1.5e-4, n > 60 ? Math.sqrt(s / n) : 5e-4); }
export const leverage = u => CASH.speed / u;
const int = (v, a, b) => Number.isInteger(v) && v >= a && v <= b;
// checks what the player sent and returns a clean pick, or null
export function clean(g, p) {
  if (g === "candle" || g === "cash") return p?.side === 1 || p?.side === -1 ? { side: p.side } : null;
  if (g === "brk") return (p?.side === 1 || p?.side === -1) && int(p.x, 0, 2) ? { side: p.side, x: p.x } : null;
  if (g === "range") return int(p?.u, KMIN, KMAX) && int(p?.d, KMIN, KMAX) && ODDS.range[p.u - KMIN][p.d - KMIN] ? { u: p.u, d: p.d } : null;
  if (g === "grid") { if (!Array.isArray(p?.boxes) || !p.boxes.length || p.boxes.length > 5) return null; const b = p.boxes.map(q => Array.isArray(q) && int(q[0], -ROWS, ROWS) && int(q[1], 0, 3) && gridOdds(q[0], q[1]) ? [q[0], q[1]] : null); return b.includes(null) || new Set(b.map(String)).size !== b.length ? null : { boxes: b }; }
  return null;
}
export const gridOdds = (r, col) => ODDS.grid[Math.abs(r)][col];
export const cost = b => b.stake * (b.g === "grid" ? b.pick.boxes.length : 1);
export const openAt = ms => Math.floor(ms / 1000) + WAIT;
export const cashAt = ms => Math.floor(ms / 1000) + 2;
export const endOf = b => b.cash ? Math.min(cashAt(b.cash), b.o + LEN.cash) : b.o + LEN[b.g];
export const mult = (b, open, p) => Math.min(CASH.max, Math.max(0, CASH.start + b.pick.side * (p / open - 1) * leverage(b.u)));
// b = { g, m, stake, pick, o: open second, u: unit, cash?: ms }. Reads closes from c up to second `now`. done is false while the round runs.
export function settle(b, c, now) {
  const open = at(c, b.o), end = endOf(b); if (!(open > 0)) return { done: false };
  const px = t => at(c, t), mv = t => (px(t) / open - 1) / b.u, last = Math.min(end, now), over = now >= end, pay = (x, why, t = last) => ({ done: true, pay: Math.floor(b.stake * x + 1e-9), x, why, open, close: px(t), t });
  for (let t = b.o; t <= last; t++) if (!(px(t) > 0)) return { done: false };
  if (b.g === "candle") { if (!over) return { done: false, open }; const d = px(end) - open; return d === 0 ? pay(1, "flat") : pay(Math.sign(d) === b.pick.side ? CANDLE : 0, d > 0 ? "green" : "red"); }
  if (b.g === "range") { for (let t = b.o; t <= last; t++) { const v = mv(t); if (v >= b.pick.u * STEP || v <= -b.pick.d * STEP) return pay(0, "out", t); } return over ? pay(ODDS.range[b.pick.u - KMIN][b.pick.d - KMIN], "held") : { done: false, open }; }
  if (b.g === "brk") { const [tg, x] = ODDS.brk[b.pick.x]; for (let t = b.o; t <= last; t++) { const v = mv(t) * b.pick.side; if (v >= tg) return pay(x, "hit", t); if (v <= -STOP) return pay(0, "stopped", t); } return over ? pay(1, "neither") : { done: false, open }; }
  if (b.g === "cash") { for (let t = b.o; t <= last; t++) { const v = mult(b, open, px(t)); if (v <= 0) return pay(0, "bust", t); if (v >= CASH.max) return pay(CASH.max, "max", t); } return over ? pay(mult(b, open, px(end)), "cashed") : { done: false, open }; }
  if (b.g === "grid") {
    const hits = b.pick.boxes.map(([r, col]) => { let lo = Infinity, hi = -Infinity; const a = b.o + col * SLOT, z = a + SLOT; for (let t = a; t <= Math.min(z, last); t++) { const v = mv(t); lo = Math.min(lo, v); hi = Math.max(hi, v); } return hi >= (r - .5) * ROW && lo <= (r + .5) * ROW ? 1 : last >= z ? 0 : -1; });
    if (hits.includes(-1)) return { done: false, open, hits };
    const x = b.pick.boxes.reduce((s, q, i) => s + (hits[i] ? gridOdds(...q) : 0), 0); return { ...pay(x, x ? "hit" : "missed"), hits };
  }
  return { done: false };
}

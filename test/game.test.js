import test from "node:test"; import assert from "node:assert/strict"; import { generateKeyPairSync, sign } from "node:crypto"; import bs58 from "bs58";
process.env.SESSION_SECRET = "x".repeat(40);
const G = await import("../lib/game.js"), R = await import("../public/rules.js"), A = await import("../lib/auth.js"), P = await import("../lib/pay.js");
const files = new Map(); G.io.blob = { read: async n => files.has(n) ? JSON.parse(files.get(n)) : null, write: async (n, d) => { files.set(n, JSON.stringify(d)); }, once: async (n, d) => files.has(n) ? false : (files.set(n, JSON.stringify(d)), true), names: async p => [...files.keys()].filter(k => k.startsWith(p)).sort() };
let clock = 500000 * 36e5 + 6e5; G.io.now = () => clock; const T0 = 500000 * 3600; let dir = 1; const price = t => 100 * (1 + .0002 * Math.sin(t / 7)) + dir * Math.max(0, t - T0 - 600) * .006;
G.io.feed = { recent: async (m, n = 300) => { const e = Math.floor(clock / 1000); return [e - n + 1, Array.from({ length: n }, (_, i) => price(e - n + 1 + i))]; }, span: async (m, a, b) => { const l = Math.min(b, Math.floor(clock / 1000) - 1); return R.toMap(a, Array.from({ length: Math.max(0, l - a + 1) }, (_, i) => price(a + i))); } };
const aged = w => Array.from({ length: 20 }, () => ({ blockTime: clock / 1000 - (w === "W5" ? 1 : 30) * 86400 })); G.io.history = async w => aged(w);
const q = (g, pick, stake = 100) => ({ g, m: "PENGU", stake, pick });
test("a win pays out, and an old state can't be used again", async () => {
  const s0 = await G.me("A"); assert.equal(s0.chips, 1000); const b = await G.bet("A", s0.state, q("candle", { side: 1 })); assert.equal(b.chips, 900);
  assert.deepEqual((await G.done("A", b.bet.id)).wait, true); await assert.rejects(G.bet("A", s0.state, q("candle", { side: 1 })), /Out of step/); await assert.rejects(G.bet("A", null, q("candle", { side: 1 })), /already have/);
  assert.ok((await G.me("A")).bet); clock += 25e3; const r = await G.done("A", b.bet.id); assert.equal(r.result.why, "green"); assert.equal(r.chips, 1092); assert.equal((await G.me("A")).chips, 1092); await assert.rejects(G.done("B", b.bet.id), /Unknown/); await assert.rejects(G.bet("A", s0.state, q("candle", { side: 1 })), /Out of step/);
});
test("cash out is written once and can't be taken back", async () => {
  const b = await G.bet("C", null, q("cash", { side: 1 })); await assert.rejects(G.cash("C", b.bet.id), /hasn't started/); clock += 11e3; const x = await G.cash("C", b.bet.id); assert.ok(x.wait); const t = x.cash; clock += 5e3; const y = await G.cash("C", b.bet.id); assert.equal(y.cash, t); assert.equal(y.result.t, R.cashAt(t)); clock += 60e3; assert.equal((await G.done("C", b.bet.id)).chips, y.chips);
  const l = await G.bet("C", y.state, q("cash", { side: 1 })); clock += 70e3; const z = await G.done("C", l.bet.id); assert.ok(z.result.done); assert.deepEqual((await G.cash("C", l.bet.id)).result, z.result);
});
test("bad bets are refused", async () => {
  for (const x of [q("candle", { side: 2 }), q("candle", { side: 1 }, 1e6), q("range", { u: 12, d: 12 }), q("grid", { boxes: [[0, 1], [0, 1]] }), q("grid", { boxes: [[0, 0]] }), q("nope", {}), { ...q("candle", { side: 1 }), m: "XX" }, q("refill")]) await assert.rejects(G.bet("D", null, x));
  await assert.rejects(G.bet("D", A.seal("state", { h: G.hourOf(clock), w: "A", n: 0, c: 1e9, r: 0 }), q("candle", { side: 1 }, 5e6)));
});
test("grid, range and breakout settle", async () => {
  let s = await G.me("E"), id; for (const x of [q("grid", { boxes: [[0, 1], [1, 2], [-3, 3]] }, 25), q("range", { u: 4, d: 4 }), q("brk", { side: 1, x: 0 }), q("brk", { side: -1, x: 2 })]) { const b = await G.bet("E", s.state, x); id = b.bet.id; clock += 60e3; s = await G.done("E", id); assert.ok(s.result.done, x.g); assert.ok(s.chips >= 0); }
});
test("an empty player gets new chips and the score counts it", async () => {
  dir = -1; let s = await G.me("F"); while (s.chips >= 25) { const b = await G.bet("F", s.state, q("candle", { side: 1 }, s.chips >= 250 ? 250 : s.chips >= 100 ? 100 : s.chips >= 50 ? 50 : 25)); clock += 25e3; s = await G.done("F", b.bet.id); }
  s = await G.bet("F", s.state, { g: "refill" }); assert.ok(s.chips >= 1000 && s.chips < 1025); assert.equal(s.refills, 1); assert.equal((await G.audit(G.hourOf(clock), "F")).v, s.chips - 2000); dir = 1;
});
test("the leaderboard and the payout", async () => {
  clock = 500001 * 36e5 + 5e3; const base = T0 + 600; for (const [w, k] of [["W1", 12], ["W2", 11], ["W3", 10], ["W4", 3], ["W5", 13]]) { clock = 500001 * 36e5 + 5e3; let s = await G.me(w); for (let i = 0; i < k; i++) { const b = await G.bet(w, s.state, q("candle", { side: 1 })); clock += 25e3; s = await G.done(w, b.bet.id); } }
  const h = 500001, top = await G.ranking(h); assert.deepEqual(top.map(x => x.w), ["W5", "W1", "W2", "W3", "W4"]); assert.equal(top[1].v, 12 * 92); const feed = G.latest(await G.scores(h)); assert.equal(feed.length, 12); assert.deepEqual([feed[0].g, feed[0].m, feed[0].cost, feed[0].pay], ["candle", "PENGU", 100, 192]);
  // W2 hides a lost round by never settling it
  clock = (h + 1) * 36e5 - 6e4; const m = await G.me("W2"); dir = -1; await G.bet("W2", m.state, q("candle", { side: 1 }, 250)); clock = (h + 1) * 36e5 + 3e4;
  let sent = 0; const chain = { me: "POT", balance: async () => 1_010_000_000, canReceive: async w => w !== "W3", sign: async () => ({ sig: "SIG", wire: "", lvbh: 1 }), send: async () => { sent++; }, settle: async () => "paid" };
  const r = await P.pay({ chain }); assert.equal(sent, 1); assert.deepEqual(r.past[0].win.map(x => [x.w, x.sol]), [["W1", .5], ["W2", .3]]); assert.equal(r.past[0].win[1].v, 11 * 92 - 250);
  clock += 60e3; await P.pay({ chain }); assert.equal(sent, 1);
});
test("rounds can't start when the hour is ending", async () => { clock = 500005 * 36e5 - 1e4; await assert.rejects(G.bet("Z", null, q("candle", { side: 1 })), /almost over/); });
test("wallet login", () => { const { publicKey, privateKey } = generateKeyPairSync("ed25519"), w = bs58.encode(publicKey.export({ format: "der", type: "spki" }).subarray(-32)), time = new Date().toISOString(), sig = sign(null, Buffer.from(A.message(w, time)), privateKey).toString("base64"); assert.equal(A.player(A.login({ w, time, sig })), w); assert.equal(A.login({ w, time: new Date(Date.now() - 1e6).toISOString(), sig }), null); assert.equal(A.login({ w: bs58.encode(Buffer.alloc(32, 9)), time, sig }), null); assert.equal(A.player("a.b"), null); });

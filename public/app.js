import * as R from "./rules.js";
const $ = i => document.getElementById(i), all = s => [...document.querySelectorAll(s)], num = n => Math.round(n).toLocaleString("en-US"), short = w => w.slice(0, 4) + "…" + w.slice(-4), store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} } };
const GAMES = {
  candle: { name: "Next Candle", text: "Will the next 15-second candle close green or red?" },
  grid: { name: "Grid", text: "Pick up to five boxes. Each pays its number if the price passes through it." },
  cash: { name: "Cash Out", text: "Ride the move, and get out before it reaches zero." },
  range: { name: "Range", text: "Will the price stay between your lines for 15 seconds?" },
  brk: { name: "Breakout", text: "Will it reach your target before it hits the stop?" } };
let game = "candle", coin = R.MARKETS[0].id, stake = 50, boxes = [], range = { u: 4, d: 4 }, far = 0;
let chips = R.START, refills = 0, round = null, state = null, tok = store.get("th.tok"), me = store.get("th.w"), busy = false, said = "";

// ---- prices
const feed = new Map(R.MARKETS.map(m => [m.id, new Map()])); let skew = 0, fails = 0, lastOk = 0; const now = () => Date.now() + skew, sec = () => Math.floor(now() / 1000);
const take = j => { const d = j.now - Date.now(), first = !lastOk; if (first || Math.abs(d - skew) > 2500) skew = d; lastOk = Date.now(); fails = 0; for (const id in j.m) { const [t0, c] = j.m[id], f = feed.get(id); if (!f) continue; c.forEach((v, i) => f.set(t0 + i, v)); if (f.size > 700) for (const k of f.keys()) if (k < t0 - 400) f.delete(k); } if (first) setTimeout(() => { paint(); live(); }); };
const load = async q => { const r = await fetch("/api/px" + q); if (!r.ok) throw 0; take(await r.json()); };
async function poll() { const gap = lastOk && Date.now() - lastOk > 9000; try { await load(!lastOk || gap ? "?long=1" : ""); } catch { fails++; } setTimeout(poll, Math.min(8000, 1000 * (1 + fails))); }
const px = (id, t) => R.at(feed.get(id), t), head = () => now() / 1000 - 2.4; // drawn slightly behind, so the line never has to guess
const smooth = (id, t) => { const a = Math.floor(t), p = px(id, a), q = px(id, a + 1); return p ? q ? p + (q - p) * (t - a) : p : NaN; };
const latest = id => { for (let t = sec(); t > sec() - 30; t--) { const p = px(id, t); if (p) return p; } return NaN; };
let units = {}; const unit = id => { const s = sec(); if (units[id]?.s !== s) { let e = s; const f = feed.get(id); while (e > s - 20 && !f.has(e)) e--; units[id] = { s, v: R.unit(f, e - 1) }; } return units[id].v; };
const money = p => { if (!(p > 0)) return "–"; if (p >= 1) return "$" + p.toFixed(p >= 100 ? 2 : 3); const z = Math.floor(-Math.log10(p) + 1e-9), d = String(Math.round(p * 10 ** (z + 5))).padStart(5, "0"); return z > 3 ? "$0.0" + [...String(z)].map(c => "₀₁₂₃₄₅₆₇₈₉"[c]).join("") + d : "$" + p.toFixed(z + 5); };

// ---- small helpers
let tt; const toast = t => { $("toast").textContent = t; $("toast").hidden = false; clearTimeout(tt); tt = setTimeout(() => $("toast").hidden = true, 3500); };
const say = (t, c = "") => { if (said === t + c) return; said = t + c; $("msg").textContent = t; $("msg").className = "msg " + c; };
const api = async b => { const r = await fetch("/api/play", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ tok, ...b }) }).catch(() => null), j = await r?.json().catch(() => null); if (!r?.ok) { const e = new Error(j?.error || "No connection. Try again."); e.code = r?.status; if (e.code === 401 && b.op !== "login") logout(); throw e; } return j; };
const sync = j => { if (j.chips != null) chips = j.chips; if (j.refills != null) refills = j.refills; if (j.state) state = j.state; paintBal(); };
const paintBal = () => { $("bal").textContent = num(chips); };

// ---- wallet
const wallet = () => { const l = [window.phantom?.solana, window.solflare, window.backpack, window.solana].filter(p => p?.connect && p?.signMessage); return l[0]; };
const b64 = u => btoa(String.fromCharCode(...u));
async function connect() {
  if (tok) { if (!round) { logout(); toast("Disconnected"); } return; } const p = wallet();
  if (!p) { if (/iphone|ipad|android/i.test(navigator.userAgent)) location.href = `https://phantom.app/ul/browse/${encodeURIComponent(location.href)}?ref=${encodeURIComponent(location.origin)}`; else toast("No Solana wallet found in this browser. Install Phantom, Solflare or Backpack."); return; }
  if (round) return toast("Finish this round first");
  try { const c = await p.connect(), w = (c?.publicKey || p.publicKey).toString(), time = new Date(now()).toISOString(), s = await p.signMessage(new TextEncoder().encode(`Tickhouse\nSign to play. This is free and is not a transaction.\n\nWallet: ${w}\nTime: ${time}`), "utf8");
    const j = await api({ op: "login", w, time, sig: b64(s.signature || s) }); tok = j.tok; me = w; store.set("th.tok", tok); store.set("th.w", w); await resume(); } catch (e) { toast(e.code === 4001 ? "The wallet request was cancelled" : e.message || "The wallet didn't connect"); }
  chrome();
}
function logout() { tok = state = me = null; store.set("th.tok", null); store.set("th.w", null); round = null; chips = R.START; refills = 0; paintBal(); chrome(); }
async function resume() { if (!tok) return; try { const j = await api({ op: "me" }); state = null; sync(j); round = j.bet ? { ...j.bet, live: true } : null; if (round) { game = round.g; coin = round.m; location.hash = game; route(); } } catch (e) { if (e.code !== 401) toast(e.message); } }

// ---- playing
const pick = () => game === "grid" ? { boxes } : game === "range" ? { ...range } : null;
async function start(p) {
  if (round || busy) return; const q = { g: game, m: coin, stake, pick: p }; if (!R.clean(game, p)) return toast(game === "grid" ? "Pick a box first" : "That range is too wide to pay");
  if (R.cost(q) > chips) return toast("Not enough chips"); if (Date.now() - lastOk > 6000) return toast("Prices are paused. Try again in a moment.");
  if (tok) { busy = true; paint(); try { const j = await api({ op: "bet", state, ...q }); state = null; sync(j); round = { ...j.bet, live: true }; } catch (e) { toast(e.message); if (e.code === 409) await resume(); } busy = false; }
  else { round = { ...q, pick: R.clean(game, p), o: R.openAt(now()), u: unit(coin) }; chips -= R.cost(q); paintBal(); }
  paint(); if (round && innerWidth < 981) $("chart").scrollIntoView({ block: "center", behavior: calm ? "auto" : "smooth" });
}
async function cashOut() { if (!round || round.cash || busy || R.cashAt(now()) <= round.o) return; const t = now(); if (!round.live) { round.cash = t; return paint(); } round.cash = t; round.asked = 0; paint(); try { const j = await api({ op: "cash", id: round.id }); if (j.cash) round.cash = j.cash; if (j.result) end(j.result, j); } catch (e) { round && (round.cash = null); toast(e.message); paint(); } }
async function refill() { if (tok) { busy = true; paint(); try { sync(await api({ op: "bet", state, g: "refill" })); } catch (e) { toast(e.message); if (e.code === 409) await resume(); } busy = false; } else { chips += R.START; refills++; paintBal(); } paint(); }
function end(res, j) {
  if (!round) return; const b = round, name = id => R.MARKETS.find(m => m.id === id).id; round = null; shown = { b, res, till: Date.now() + 5000 }; if (j) sync(j); else { chips += res.pay; paintBal(); }
  const net = res.pay - R.cost(b), why = { green: "Closed green", red: "Closed red", flat: "Closed exactly flat", out: "Broke out of your range", held: "Stayed in your range", hit: b.g === "grid" ? "The price went through " + res.hits.filter(Boolean).length + (res.hits.filter(Boolean).length > 1 ? " boxes" : " box") : "Reached your target", stopped: "Hit the stop", neither: "Reached neither line", bust: "Went to zero", max: "Reached 10x", cashed: `Cashed out at ${res.x.toFixed(2)}x`, missed: "Missed every box" }[res.why];
  say(`${why}. ${net > 0 ? `You won ${num(net)} chips` : net < 0 ? `You lost ${num(-net)} chips` : "Your chips are back"}`, net > 0 ? "win" : net < 0 ? "lose" : ""); boxes = []; paint(); if (tok) setTimeout(board, 11000);
}
let shown = null, asking = false;
async function step() { // runs four times a second
  if (round) {
    const f = feed.get(round.m), final = sec() - 1; let last = final; while (last > final - 6 && !f.has(last)) last--; const r = R.settle(round, f, last), t = head();
    if (!round.live) { if (r.done && t >= Math.min(r.t, R.endOf(round)) - .2) end(r); else if (sec() > R.endOf(round) + 25) { chips += R.cost(round); round = null; paintBal(); paint(); say("Prices stopped, so you got your chips back"); } }
    else if (((r.done && t >= r.t - .4) || sec() > R.endOf(round) + 4) && !asking && Date.now() - (round.asked || 0) > 1100) { asking = true; const b = round; b.asked = Date.now(); try { const j = await api({ op: "done", id: b.id }); if (round === b && j.result) end(j.result, j); } catch (e) { if (e.code === 401) toast(e.message); } asking = false; }
    if (round) { const w = round.o - t, o = px(round.m, round.o), left = Math.max(0, Math.ceil(R.endOf(round) - t)); if (w > 0) say(`Opens in ${Math.ceil(w)}`); else if (round.cash) say("Cashing out"); else if (o) { const p = smooth(round.m, t), good = round.g === "candle" ? (p - o) * round.pick.side > 0 : null; say(round.g === "candle" ? `${left}s left. ${p === o ? "Level" : good ? "You're winning" : "You're losing"}` : round.g === "cash" ? `${left}s left to cash out` : `${left}s left`); } if (round.g === "cash") paintPlay(); if (round.g === "grid" && r.hits) paintBoxes(r.hits); }
  } else if (!shown || Date.now() > shown.till) { if (shown) { shown = null; paintBoxes(); } say(Date.now() - lastOk > 8000 && lastOk ? "Prices are paused. They'll be back in a moment." : { candle: "Pick green or red", grid: boxes.length ? "Press Play when you're ready" : "Pick your boxes on the chart", cash: "Pick long or short", range: "Set your range and press Play", brk: "Pick a direction" }[game]); }
  const s = 3600 - Math.floor(now() / 1000) % 3600, l = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; for (const i of ["left", "left2"]) $(i).textContent = l; $("price").textContent = money(latest(coin));
  const h = Math.floor(now() / R.HOUR); if (hour !== h && !round) { const first = hour == null; hour = h; if (!first) { if (tok) await resume(); else { chips = R.START; refills = 0; paintBal(); } toast("New hour. Everyone is back to 1,000 chips."); setTimeout(board, 3000); paint(); } }
}
let hour = null;

// ---- controls
const btn = (t, x, c, f, dis) => { const b = document.createElement("button"); b.className = c; b.disabled = !!dis; const s = document.createElement("b"); s.textContent = t; b.append(s); if (x) { const i = document.createElement("span"); i.textContent = x; b.append(i); } b.onclick = f; return b; };
function paint() {
  const G = GAMES[game], b = round; $("gname").textContent = G.name; $("gtext").textContent = G.text; $("guest").hidden = !!tok; $("slabel").textContent = game === "grid" ? "Chips on each box" : "Chips on this round";
  $("stake").replaceChildren(...R.STAKES.map(v => { const x = document.createElement("button"); x.textContent = v; x.setAttribute("aria-pressed", v === (b ? b.stake : stake)); x.disabled = !!b; x.onclick = () => { stake = v; paint(); }; return x; }));
  all("#coins button").forEach(x => x.setAttribute("aria-pressed", x.dataset.id === coin)); paintOpts(); paintPlay(); paintBoxes(); bars();
}
function paintOpts() {
  const o = $("opts"); o.replaceChildren(); if (game === "range") { const p = round?.pick || range;
    for (const [k, t] of [["u", "Ceiling"], ["d", "Floor"]]) { const l = document.createElement("label"), i = document.createElement("input"), v = document.createElement("b"); l.className = "sl"; const f = () => v.textContent = (k === "u" ? "+" : "−") + (p[k] * R.STEP * (round?.u || unit(coin)) * 100).toFixed(3) + "%"; i.type = "range"; i.min = R.KMIN; i.max = R.KMAX; i.value = p[k]; i.disabled = !!round; i.oninput = () => { range[k] = +i.value; f(); paintPlay(); }; f(); const r = document.createElement("span"); r.append(t, v); l.append(r, i); o.append(l); } }
  if (game === "brk") { const d = document.createElement("div"); d.className = "seg"; R.ODDS.brk.forEach(([, x], i) => { const e = document.createElement("button"); e.textContent = x + "x"; e.setAttribute("aria-pressed", i === (round ? round.pick.x : far)); e.disabled = !!round; e.onclick = () => { far = i; paint(); }; d.append(e); }); o.append(d); }
}
function paintPlay() {
  const p = $("play"), b = round, off = !!b || busy, go = (f1, f2) => { const d = document.createElement("div"); d.className = "go"; d.append(f1, f2); return d; }; let x, kids;
  if (!b && chips < R.REFILL_AT) { kids = btn("Take another 1,000 chips", "", "btn", refill, busy); x = 0; }
  else if (game === "candle" || game === "brk") { const [u, d] = game === "candle" ? ["Green", "Red"] : ["Up", "Down"]; x = game === "candle" ? R.CANDLE : R.ODDS.brk[b ? b.pick.x : far][1]; kids = go(btn(u, x + "x", b?.pick.side === 1 ? "mine" : "", () => start(game === "candle" ? { side: 1 } : { side: 1, x: far }), off), btn(d, x + "x", "r" + (b?.pick.side === -1 ? " mine" : ""), () => start(game === "candle" ? { side: -1 } : { side: -1, x: far }), off)); }
  else if (game === "cash") { if (b) { const o = px(b.m, b.o), t = head(), v = o && t > b.o ? R.mult(b, o, smooth(b.m, t)) : null; const B = p.querySelector(".out"), T = b.cash ? "Cashing out" : v == null ? "Get ready" : `Cash out ${num(b.stake * v)} chips`; $("bigx").textContent = v == null ? "" : v.toFixed(2) + "x"; $("bigx").style.color = v >= 1 ? "var(--up)" : "var(--down)"; if (B) { B.firstChild.textContent = T; B.disabled = v == null || !!b.cash; $("pay").textContent = "Up to " + num(b.stake * R.CASH.max) + " chips"; return; } kids = btn(T, "", "btn out", cashOut, v == null || !!b.cash); } else { const l = num(R.leverage(unit(coin))) + "x leverage"; kids = go(btn("Long", l, "", () => start({ side: 1 }), off), btn("Short", l, "r", () => start({ side: -1 }), off)); } x = null; }
  else if (game === "range") { const q = b?.pick || range; x = R.ODDS.range[q.u - R.KMIN][q.d - R.KMIN]; kids = btn(b ? `Playing at ${x}x` : x ? `Play for ${x}x` : "Too wide to pay", "", "btn", () => start(pick()), off || !x); }
  else { const q = b ? b.pick.boxes : boxes; x = q.reduce((s, k) => Math.max(s, R.gridOdds(...k)), 0); kids = btn(b ? "Playing" : q.length ? `Play ${num(stake * q.length)} chips` : "Pick a box", "", "btn", () => start(pick()), off || !q.length); }
  p.replaceChildren(kids); $("bigx").hidden = !(game === "cash" && b); $("pay").textContent = x === null ? "Up to " + num((b?.stake || stake) * R.CASH.max) + " chips" : x ? num(Math.floor((b?.stake || stake) * x + 1e-9)) + " chips" + (game === "grid" ? " on the best box" : "") : "–";
}
function paintBoxes(hits) {
  const g = $("boxes"), b = round || (shown?.b.g === "grid" ? shown.b : null), mine = b ? b.pick.boxes || [] : boxes; g.hidden = game !== "grid" || !lastOk; if (g.hidden) return; hits ||= !round && shown?.res.hits;
  if (!g.children.length) for (let r = R.ROWS; r >= -R.ROWS; r--) for (let c = 0; c < 4; c++) { const e = document.createElement("button"), x = R.gridOdds(r, c); e.textContent = x + "x"; e.className = !x ? "off" : x >= 10 ? "big" : ""; e.dataset.k = r + "," + c; e.setAttribute("aria-label", `Box ${r > 0 ? r + " above" : r < 0 ? -r + " below" : "level"}, seconds ${c * 4} to ${c * 4 + 4}, pays ${x}x`); e.onclick = () => { if (round) return; const i = boxes.findIndex(q => q[0] === r && q[1] === c); if (i >= 0) boxes.splice(i, 1); else if (boxes.length >= 5) return toast("Five boxes at most"); else boxes.push([r, c]); shown = null; paintBoxes(); paintPlay(); }; g.append(e); }
  for (const e of g.children) { const i = mine.findIndex(q => q.join() === e.dataset.k); e.setAttribute("aria-pressed", i >= 0); e.disabled = !!round; e.classList.toggle("hit", i >= 0 && hits?.[i] === 1); e.classList.toggle("miss", i >= 0 && hits?.[i] === 0); }
}
function bars() { const t = Math.floor(head() / 15) * 15, v = []; for (let i = 12; i > 0; i--) { const a = px(coin, t - i * 15), b = px(coin, t - i * 15 + 15); if (a && b) v.push(b / a - 1); } const m = Math.max(...v.map(Math.abs), 1e-9); $("lname").textContent = "Last candles on " + coin; $("last").replaceChildren(...v.map(x => { const i = document.createElement("i"); if (x < 0) i.className = "r"; i.style.height = 8 + Math.abs(x) / m * 36 + "px"; return i; })); }

// ---- chart
let cam = null; const cv = $("cv"), ctx = cv.getContext("2d"), calm = matchMedia("(prefers-reduced-motion:reduce)").matches;
function draw() {
  requestAnimationFrame(draw); if ($("v-game").hidden) return; const w = cv.clientWidth, h = cv.clientHeight, dpr = Math.min(2, devicePixelRatio || 1); if (!w || !h) return; if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  const x = ctx; x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, w, h); const old = !round && shown?.b.m === coin && shown.b.g === game ? shown.b : null, b = round || old, t = head(), p = smooth(coin, t); if (!(p > 0)) return;
  const len = game === "cash" ? 12 : R.LEN[game], past = w < 420 ? 11 : w < 700 ? 16 : 36, o = b ? px(b.m, b.o) : NaN, open = o > 0 && t >= b.o, anchor = open ? o : p, u = b?.u || unit(coin), O = b ? b.o : t + R.WAIT + 1.4;
  const need = { candle: 1.3, grid: 2.45, cash: 2.1, range: Math.max(range.u, range.d) * R.STEP + .5, brk: 1 }[game] * (game === "brk" ? Math.max(R.STOP, R.ODDS.brk[b ? b.pick.x : far][0]) + .4 : 1); let H = need * u; const L0 = game === "cash" ? t - past - 10 : O - past; for (let s = Math.ceil(L0); s <= t; s++) { const v = px(coin, s); if (v) H = Math.max(H, Math.abs(v / anchor - 1) * 1.12); }
  const goal = { a: anchor, H: Math.min(H, need * u * 3), L: L0, S: past + len + (game === "cash" ? 10 : 3), k: coin + game }; if (!cam || cam.k !== goal.k || calm) cam = { ...goal }; else for (const k of ["a", "H", "L", "S"]) cam[k] += (goal[k] - cam[k]) * (k === "L" && game === "cash" ? 1 : .14);
  const side = game === "candle" ? Math.min(110, w * .2) : 0, W = w - side, X = s => (s - cam.L) / cam.S * W, Y = v => h / 2 - (v / cam.a - 1) / cam.H * h * .46, line = (y, c, d = [], a = 0, z = w) => { x.setLineDash(d); x.strokeStyle = c; x.lineWidth = 2; x.beginPath(); x.moveTo(a, y); x.lineTo(z, y); x.stroke(); x.setLineDash([]); };
  x.font = "600 13px Onest,sans-serif"; x.textAlign = "left"; for (let i = 1; i < 5; i++) { const y = h * i / 5, v = cam.a * (1 + (h / 2 - y) / (h * .46) * cam.H); x.strokeStyle = "#ffffff10"; x.lineWidth = 1; x.beginPath(); x.moveTo(0, y); x.lineTo(w, y); x.stroke(); x.fillStyle = "#7f8aa0"; x.fillText(money(v), 16, y - 6); }
  if (game === "range" && lastOk) { const q = b?.pick || range, hi = anchor * (1 + q.u * R.STEP * u), lo = anchor * (1 - q.d * R.STEP * u), a = X(O), z = X(O + 15), bad = old && !shown.res.pay; x.fillStyle = bad ? "#f2455c22" : "#3568ff2b"; x.fillRect(a, Y(hi), z - a, Y(lo) - Y(hi)); for (const v of [hi, lo]) line(Y(v), bad ? "#f2455c" : "#7c9cff", [], a, z); }
  if (game === "brk") { const s = b ? b.pick.side : 1, tg = R.ODDS.brk[b ? b.pick.x : far][0], both = b ? [[s, tg, "#1fc48a", "Target"], [-s, R.STOP, "#f2455c", "Stop"]] : [[1, tg, "#1fc48a", "Target going up"], [-1, tg, "#1fc48a", "Target going down"], [1, R.STOP, "#f2455c88", ""], [-1, R.STOP, "#f2455c88", "Stop"]]; for (const [d, k, c, n] of both) { const y = Y(anchor * (1 + d * k * u)); line(y, c, [8, 7], X(O)); x.fillStyle = c; x.textAlign = "right"; x.fillText(n, w - 14, y - 8); x.textAlign = "left"; } }
  if (open && game !== "grid") line(Y(o), "#fff8", [6, 7]);
  if (game === "cash" && open && b.pick) { const y = Y(o * (1 - b.pick.side * R.CASH.start / R.leverage(b.u))); line(y, "#f2455c", [8, 7]); x.fillStyle = "#f2455c"; x.fillText("Zero", 16, y - 8); }
  x.lineJoin = x.lineCap = "round"; x.beginPath(); let first = true; for (let s = Math.floor(cam.L); s <= Math.floor(t); s++) { const v = px(coin, s); if (!v) continue; first ? x.moveTo(X(s), Y(v)) : x.lineTo(X(s), Y(v)); first = false; } x.lineTo(X(t), Y(p)); x.strokeStyle = "#6c92ff"; x.lineWidth = 3; x.stroke(); x.lineTo(X(t), h); x.lineTo(X(cam.L), h); const gr = x.createLinearGradient(0, h * .2, 0, h); gr.addColorStop(0, "#3568ff40"); gr.addColorStop(1, "#3568ff00"); x.fillStyle = gr; x.fill();
  if (game === "candle") { const cx = w - side / 2, a = b ? b.o : Math.floor(t / 15) * 15, e = b ? Math.min(t, R.endOf(b)) : t, op = px(coin, a); if (op && e >= a) { let hi = op, lo = op; const cl = old ? shown.res.close : smooth(coin, e); for (let s = a; s <= e; s++) { const v = px(coin, s); if (v) { hi = Math.max(hi, v); lo = Math.min(lo, v); } } hi = Math.max(hi, cl); lo = Math.min(lo, cl); const c = cl >= op ? "#1fc48a" : "#f2455c", k = Math.min(62, side * .56), y = Math.min(Y(op), Y(cl)), bh = Math.max(5, Math.abs(Y(op) - Y(cl))); x.globalAlpha = b ? 1 : .4; x.strokeStyle = "#f3f6fb"; x.lineWidth = 3; x.beginPath(); x.moveTo(cx, Y(hi)); x.lineTo(cx, Y(lo)); x.stroke(); x.fillStyle = c; x.beginPath(); x.roundRect(cx - k / 2, y, k, bh, Math.min(6, bh / 2)); x.fill(); x.globalAlpha = 1; } if (b) { x.strokeStyle = "#ffffff30"; x.lineWidth = 1; x.beginPath(); x.moveTo(X(R.endOf(b)), 0); x.lineTo(X(R.endOf(b)), h); x.stroke(); } }
  x.fillStyle = "#6c92ff55"; x.beginPath(); x.arc(X(t), Y(p), 13, 0, 7); x.fill(); x.fillStyle = "#fff"; x.beginPath(); x.arc(X(t), Y(p), 6, 0, 7); x.fill();
  if (game === "grid" && !$("boxes").hidden) { const g = $("boxes").style, top = Y(anchor * (1 + (R.ROWS + .5) * R.ROW * u)), bot = Y(anchor * (1 - (R.ROWS + .5) * R.ROW * u)); g.left = X(O) + "px"; g.width = X(O + 16) - X(O) + "px"; g.top = top + "px"; g.height = bot - top + "px"; }
}

// ---- lobby and leaderboard
function live() { if ($("v-lobby").hidden || !lastOk) return; $("live").innerHTML = R.MARKETS.map(m => { const e = Math.floor(head()), h = []; for (let t = e - 240; t <= e; t += 2) { const v = px(m.id, t); if (v) h.push(v); } if (h.length < 3) return ""; const a = Math.min(...h), z = Math.max(...h) || 1, d = (h.at(-1) / h[0] - 1) * 100, k = d < 0 ? "var(--down)" : "var(--up)"; return `<a href="#${game}" data-c="${m.id}"><span><b class="f">${m.id}</b><span class="dim sm">${money(h.at(-1))}</span></span><svg viewBox="0 0 ${h.length - 1} 44" preserveAspectRatio="none" aria-hidden="true"><polyline points="${h.map((v, j) => j + "," + (42 - (v - a) / (z - a || 1) * 40).toFixed(1)).join(" ")}" fill="none" stroke="${k}" stroke-width="2.5" vector-effect="non-scaling-stroke" stroke-linejoin="round"/></svg><em style="color:${k}">${d < 0 ? "−" : "+"}${Math.abs(d).toFixed(2)}%</em></a>`; }).join(""); }
const cell = (tag, t, c) => { const e = document.createElement(tag); e.textContent = t; if (c) e.className = c; return e; }, sign = v => (v > 0 ? "+" : v < 0 ? "−" : "") + num(Math.abs(v)); let boardT;
async function board() {
  clearTimeout(boardT); boardT = setTimeout(board, document.hidden ? 60000 : 20000); let j; try { const r = await fetch("/api/board"); if (!r.ok) return; j = await r.json(); } catch { return; }
  const sol = (j.pot?.sol || 0).toFixed(2) + " SOL"; $("pot").textContent = $("pot2").textContent = sol; if (j.pot?.share) all(".share").forEach(e => e.textContent = j.pot.share);
  $("count").textContent = j.players ? `${num(j.players)} ${j.players === 1 ? "player" : "players"} this hour` : "";
  const none = t => { const l = cell("li", t); l.style.fontWeight = 500; return l; }; $("top3").replaceChildren(...(j.top.length ? j.top.slice(0, 3).map((p, i) => { const l = document.createElement("li"); l.append(cell("span", i + 1), cell("span", short(p.w)), cell("span", sign(p.v))); return l; }) : [none("No scores yet this hour. First place is open.")]));
  $("rows").replaceChildren(...(j.top.length ? j.top.map((p, i) => { const r = document.createElement("tr"); if (p.w === me) r.className = "me"; r.append(cell("td", i + 1), cell("td", p.w === me ? "You" : short(p.w)), cell("td", p.n), cell("td", sign(p.v), p.v > 0 ? "up" : p.v < 0 ? "dn" : "")); return r; }) : [(() => { const r = document.createElement("tr"), d = cell("td", "No scores yet this hour. First place is open."); d.colSpan = 4; d.style.textAlign = "left"; r.append(d); return r; })()]));
  const paid = (j.pot?.past || []).filter(p => p.sig); $("past").replaceChildren(...(paid.length ? paid.map(p => { const a = document.createElement("a"); a.href = "https://solscan.io/tx/" + encodeURIComponent(p.sig); a.target = "_blank"; a.rel = "noopener"; a.style.cssText = "display:flex;justify-content:space-between;padding:12px 0;border-top:1px solid var(--lift);font-weight:600"; a.append(cell("span", p.win.map(w => short(w.w)).join(", ")), cell("span", p.win.reduce((n, w) => n + w.sol, 0).toFixed(2) + " SOL")); return a; }) : [cell("p", "Every payout is listed here with its transaction.")]));
}
const chrome = () => { $("wallet").textContent = tok && me ? short(me) : "Connect"; $("wallet").title = tok ? "Disconnect" : ""; $("wallet").style.background = tok ? "var(--panel)" : ""; paint(); };
function route() {
  let h = location.hash.slice(1) || "lobby"; if (!GAMES[h] && !["lobby", "board", "how"].includes(h)) h = "lobby";
  if (GAMES[h]) { if (round && round.g !== h) { toast("Finish this round first"); location.replace("#" + round.g); return; } if (game !== h) { game = h; shown = null; } }
  $("v-lobby").hidden = h !== "lobby"; $("v-game").hidden = !GAMES[h]; $("v-board").hidden = h !== "board"; $("v-how").hidden = h !== "how"; all(".rail a").forEach(a => { const on = a.hash === "#" + h; a.classList.toggle("on", on); on ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current"); }); document.title = GAMES[h] ? GAMES[h].name + " on Tickhouse" : "Tickhouse"; scrollTo(0, 0); paint(); live(); if (h === "board") board();
}
$("coins").replaceChildren(...R.MARKETS.map(m => { const b = cell("button", m.id); b.dataset.id = m.id; b.onclick = () => { if (round) return toast("Finish this round first"); coin = m.id; shown = null; paint(); }; return b; }), Object.assign(cell("span", "", "mc f"), { id: "price" }));
$("live").addEventListener("click", e => { const a = e.target.closest("a"); if (a && !round) coin = a.dataset.c; }); $("wallet").onclick = $("wallet2").onclick = connect;
const C = window.CFG || {}; if (C.x) { $("xlink").href = C.x; $("xlink").hidden = false; } if (C.ca) { $("ca").textContent = "CA " + short(C.ca); $("ca").hidden = false; $("buy").href = "https://raydium.io/launchpad/token/?mint=" + C.ca; $("buy").hidden = false; $("ca").onclick = () => navigator.clipboard.writeText(C.ca).then(() => toast("Contract address copied"), () => toast(C.ca)); }
addEventListener("hashchange", route); paintBal(); chrome(); route(); poll(); resume(); board(); setInterval(step, 250); setInterval(live, 2000); setInterval(() => { if (!$("v-game").hidden) { bars(); if (!round && game === "cash") paintPlay(); } }, 5000); requestAnimationFrame(draw);

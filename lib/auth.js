// Login by signed message. Nothing is ever sent from the player's wallet.
import { createHmac, createPublicKey, timingSafeEqual, verify } from "node:crypto";
import bs58mod from "bs58"; const bs58 = bs58mod.default || bs58mod;
const key = () => { const s = process.env.SESSION_SECRET; if (!s || s.length < 32) throw new Error("SESSION_SECRET is missing"); return s; };
const mac = s => createHmac("sha256", key()).update(s).digest("base64url");
export const seal = (kind, o) => { const b = Buffer.from(JSON.stringify(o)).toString("base64url"); return b + "." + mac(kind + "." + b); };
export const open = (kind, t) => { const [b, s] = String(t || "").split("."); if (!b || !s) return null; const w = Buffer.from(mac(kind + "." + b)), g = Buffer.from(s); return w.length === g.length && timingSafeEqual(w, g) ? JSON.parse(Buffer.from(b, "base64url")) : null; };
export const message = (w, time) => `Tickhouse\nSign to play. This is free and is not a transaction.\n\nWallet: ${w}\nTime: ${time}`;
export function login({ w, time, sig }, now = Date.now()) {
  let pk, raw; try { pk = Buffer.from(bs58.decode(String(w))); raw = Buffer.from(String(sig), "base64"); } catch { return null; }
  if (pk.length !== 32 || raw.length !== 64 || !(Math.abs(now - Date.parse(time)) < 3e5)) return null;
  const k = createPublicKey({ key: Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), pk]), format: "der", type: "spki" });
  return verify(null, Buffer.from(message(w, time)), k, raw) ? seal("login", { w, exp: now + 7 * 864e5 }) : null;
}
export const player = (tok, now = Date.now()) => { const s = open("login", tok); return s && s.exp > now ? s.w : null; };

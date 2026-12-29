// Small JSON files in Vercel Blob. A file made with `once` can only be created a single time, which is what stops a bet from being played twice.
import { list, put } from "@vercel/blob";
const base = () => { const id = (process.env.BLOB_STORE_ID || process.env.BLOB_READ_WRITE_TOKEN?.split("_")[3] || "").replace(/^store_/, "").toLowerCase(); return id && `https://${id}.public.blob.vercel-storage.com`; };
const opt = { access: "public", addRandomSuffix: false, contentType: "application/json", cacheControlMaxAge: 60 };
export const blob = {
  async read(name) { if (!base()) return null; const r = await fetch(`${base()}/${name}?t=${Date.now()}`, { cache: "no-store", signal: AbortSignal.timeout(5000) }); if (r.status === 404) return null; if (!r.ok) throw new Error("read " + r.status); return r.json(); },
  write: (name, data) => put(name, JSON.stringify(data), { ...opt, allowOverwrite: true }),
  // true if this call created the file, false if it already existed
  async once(name, data) { try { await put(name, JSON.stringify(data), { ...opt, allowOverwrite: false }); return true; } catch (e) { if (/already exists/i.test(String(e))) return false; throw e; } },
  async names(prefix) { const out = []; let cursor; do { const l = await list({ prefix, limit: 1000, cursor }); out.push(...l.blobs.map(b => b.pathname)); cursor = l.hasMore ? l.cursor : null; } while (cursor); return out.sort(); }
};

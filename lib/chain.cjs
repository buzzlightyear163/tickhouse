// Everything that touches Solana.
const web3 = require("@solana/web3.js"), bs58mod = require("bs58"), pump = require("@pump-fun/pump-sdk");
const { TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID, getAssociatedTokenAddressSync } = require("@solana/spl-token");
const { ComputeBudgetProgram, Connection, Keypair, PublicKey, SystemProgram, TransactionMessage, VersionedTransaction } = web3, bs58 = bs58mod.default || bs58mod;
const RPC = () => process.env.RPC_URL || "https://solana-rpc.publicnode.com", sleep = ms => new Promise(r => setTimeout(r, ms));
module.exports.chain = function chain(raw) {
  const kp = Keypair.fromSecretKey(raw.startsWith("[") ? Uint8Array.from(JSON.parse(raw)) : bs58.decode(raw)), conn = new Connection(RPC(), "confirmed"), me = kp.publicKey;
  const make = async (ixs, units) => { const bh = await conn.getLatestBlockhash("confirmed"), tx = new VersionedTransaction(new TransactionMessage({ payerKey: me, recentBlockhash: bh.blockhash, instructions: [ComputeBudgetProgram.setComputeUnitLimit({ units }), ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 100000 }), ...ixs] }).compileToV0Message()); tx.sign([kp]); return { tx, lvbh: bh.lastValidBlockHeight }; };
  const give = (w, lamports) => SystemProgram.transfer({ fromPubkey: me, toPubkey: new PublicKey(w), lamports });
  const out = {
    me: me.toBase58(), balance: () => conn.getBalance(me, "confirmed"),
    // Reads the wallet's own token account directly, in the old and the new token program. Free RPCs refuse the "all accounts of a wallet" lookup.
    async holds(w, mint) { const o = new PublicKey(w), m = new PublicKey(mint), l = await conn.getMultipleAccountsInfo([TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID].map(p => getAssociatedTokenAddressSync(m, o, true, p))); return l.reduce((n, a) => n + (a && a.data.length >= 72 ? Number(a.data.readBigUInt64LE(64)) / 1e6 : 0), 0); },
    // a wallet that can't take a plain transfer would sink the payment for everyone else
    async canReceive(w) { try { if (!PublicKey.isOnCurve(new PublicKey(w).toBytes())) return false; } catch { return false; } const { tx } = await make([give(w, 2e6)], 1000); return !(await conn.simulateTransaction(tx)).value.err; },
    async sign(win) { const { tx, lvbh } = await make(win.map(w => give(w.w, w.lamports)), 3000); return { sig: bs58.encode(tx.signatures[0]), wire: Buffer.from(tx.serialize()).toString("base64"), lvbh }; },
    async send(wire) { for (let i = 0; i < 3; i++) await conn.sendRawTransaction(Buffer.from(wire, "base64"), { skipPreflight: i > 0, maxRetries: 5 }).catch(e => console.warn("send", String(e).slice(0, 200))); },
    async settle({ sig, lvbh, wire }, tries) { for (let i = 0; i < tries; i++) { const s = (await conn.getSignatureStatuses([sig], { searchTransactionHistory: true })).value[0]; if (s?.err) return "failed"; if (s && s.confirmationStatus !== "processed") return "paid"; if (!s && await conn.getBlockHeight("finalized") > lvbh + 20) return "expired"; if (i % 4 === 3) await out.send(wire); if (i < tries - 1) await sleep(2500); } return "waiting"; },
    // Reads the coin's fee sharing on pump.fun and, when `go`, has the waiting fees paid out to everyone in it.
    async split(mint, go) {
      const pk = new PublicKey(mint), sdk = new pump.OnlinePumpSdk(conn), info = await conn.getAccountInfo(pump.feeSharingConfigPda(pk)); if (!info) return { waiting: 0, ours: 0, note: "fee sharing is not set up" };
      const cfg = pump.PUMP_SDK.decodeSharingConfig(info), mine = cfg.shareholders.find(s => s.address.equals(me)); if (!mine) return { waiting: 0, ours: 0, note: "the pot wallet is not in the fee sharing" };
      const f = await sdk.getMinimumDistributableFee(pk, me), total = Number(f.distributableFees), part = total * mine.shareBps / 1e4; if (!go || !f.canDistribute || part < 5e6) return { waiting: part, ours: mine.shareBps / 100 };
      const { instructions: ix } = await sdk.buildDistributeCreatorFeesInstructions(pk, { payer: me });
      const run = async l => { const { tx, lvbh } = await make(l, 400000), sig = bs58.encode(tx.signatures[0]), wire = Buffer.from(tx.serialize()).toString("base64"); await out.send(wire); const st = await out.settle({ sig, lvbh, wire }, 10); if (st !== "paid") throw new Error("split " + st); };
      try { await run(ix); } catch (e) { if (ix.length < 2 || !/too large|overruns|encoding/i.test(String(e))) throw e; await run(ix.slice(0, -1)); await run(ix.slice(-1)); }
      return { waiting: 0, ours: mine.shareBps / 100, note: "split " + (total / 1e9).toFixed(4) + " SOL" };
    }
  };
  return out;
}

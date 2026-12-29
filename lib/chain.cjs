// Everything that touches Solana.
const web3 = require("@solana/web3.js"), bs58mod = require("bs58"), ray = require("@raydium-io/raydium-sdk-v2");
const { TOKEN_PROGRAM_ID, NATIVE_MINT, getAssociatedTokenAddressSync, createAssociatedTokenAccountIdempotentInstruction, createCloseAccountInstruction } = require("@solana/spl-token");
const { ComputeBudgetProgram, Connection, Keypair, PublicKey, SystemProgram, TransactionMessage, VersionedTransaction } = web3, bs58 = bs58mod.default || bs58mod;
const RPC = () => process.env.RPC_URL || "https://solana-rpc.publicnode.com", sleep = ms => new Promise(r => setTimeout(r, ms));
module.exports.chain = function chain(raw) {
  const kp = Keypair.fromSecretKey(raw.startsWith("[") ? Uint8Array.from(JSON.parse(raw)) : bs58.decode(raw)), conn = new Connection(RPC(), "confirmed"), me = kp.publicKey;
  const make = async (ixs, units) => { const bh = await conn.getLatestBlockhash("confirmed"), tx = new VersionedTransaction(new TransactionMessage({ payerKey: me, recentBlockhash: bh.blockhash, instructions: [ComputeBudgetProgram.setComputeUnitLimit({ units }), ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 100000 }), ...ixs] }).compileToV0Message()); tx.sign([kp]); return { tx, lvbh: bh.lastValidBlockHeight }; };
  const give = (w, lamports) => SystemProgram.transfer({ fromPubkey: me, toPubkey: new PublicKey(w), lamports });
  const out = {
    me: me.toBase58(), balance: () => conn.getBalance(me, "confirmed"),
    // a wallet that can't take a plain transfer would sink the payment for everyone else
    async canReceive(w) { try { if (!PublicKey.isOnCurve(new PublicKey(w).toBytes())) return false; } catch { return false; } const { tx } = await make([give(w, 2e6)], 1000); return !(await conn.simulateTransaction(tx)).value.err; },
    async sign(win) { const { tx, lvbh } = await make(win.map(w => give(w.w, w.lamports)), 3000); return { sig: bs58.encode(tx.signatures[0]), wire: Buffer.from(tx.serialize()).toString("base64"), lvbh }; },
    async send(wire) { for (let i = 0; i < 3; i++) await conn.sendRawTransaction(Buffer.from(wire, "base64"), { skipPreflight: i > 0, maxRetries: 5 }).catch(e => console.warn("send", String(e).slice(0, 200))); },
    async settle({ sig, lvbh, wire }, tries) { for (let i = 0; i < tries; i++) { const s = (await conn.getSignatureStatuses([sig], { searchTransactionHistory: true })).value[0]; if (s?.err) return "failed"; if (s && s.confirmationStatus !== "processed") return "paid"; if (!s && await conn.getBlockHeight("finalized") > lvbh + 20) return "expired"; if (i % 4 === 3) await out.send(wire); if (i < tries - 1) await sleep(2500); } return "waiting"; },
    // LaunchLab pays creator fees to the wallet that launched the coin, so the pot wallet has to be that wallet.
    // Fees wait in a vault while the coin is on the curve, and in the Raydium pool after it has graduated. When `go`, both are collected,
    // and the part that isn't the pot's goes to DEV_WALLET in the same transaction.
    async split(mint, go, share) {
      const wsol = getAssociatedTokenAddressSync(NATIVE_MINT, me), ixs = []; let total = 0;
      const vault = ray.getPdaCreatorVault(ray.LAUNCHPAD_PROGRAM, me, NATIVE_MINT).publicKey, acc = await conn.getAccountInfo(vault), n = acc && acc.data.length >= 72 ? Number(acc.data.readBigUInt64LE(64)) : 0;
      if (n) { total += n; ixs.push(ray.claimCreatorFee(ray.LAUNCHPAD_PROGRAM, me, ray.getPdaCreatorFeeVaultAuth(ray.LAUNCHPAD_PROGRAM).publicKey, vault, wsol, NATIVE_MINT, TOKEN_PROGRAM_ID)); }
      const coin = new PublicKey(mint);
      for (const id of await pools(mint)) {
        const a = await conn.getAccountInfo(new PublicKey(id)); if (!a || !a.owner.equals(ray.CREATE_CPMM_POOL_PROGRAM)) continue; const q = ray.CpmmPoolInfoLayout.decode(a.data), solA = q.mintA.equals(NATIVE_MINT);
        if (!q.poolCreator.equals(me) || !(solA ? q.mintB : q.mintA).equals(coin) || !(solA || q.mintB.equals(NATIVE_MINT))) continue; const f = Number((solA ? q.creatorFeesMintA : q.creatorFeesMintB).toString()); if (!f) continue;
        const prog = solA ? q.mintProgramB : q.mintProgramA, ata = getAssociatedTokenAddressSync(coin, me, false, prog); total += f;
        ixs.push(createAssociatedTokenAccountIdempotentInstruction(me, ata, me, coin, prog), ray.makeCollectCreatorFeeInstruction(ray.CREATE_CPMM_POOL_PROGRAM, me, ray.getPdaPoolAuthority(ray.CREATE_CPMM_POOL_PROGRAM).publicKey, new PublicKey(id), q.configId, q.vaultA, q.vaultB, q.mintA, q.mintB, solA ? wsol : ata, solA ? ata : wsol, q.mintProgramA, q.mintProgramB));
      }
      const dev = process.env.DEV_WALLET?.trim(), part = dev ? share : 100, pot = Math.floor(total * part / 100); if (!go || total < 5e6) return { waiting: pot, ours: part };
      const list = [createAssociatedTokenAccountIdempotentInstruction(me, wsol, me, NATIVE_MINT), ...ixs, createCloseAccountInstruction(wsol, me, me)]; if (dev) list.push(give(dev, total - pot));
      const { tx, lvbh } = await make(list, 400000), sim = (await conn.simulateTransaction(tx)).value; if (sim.err) throw new Error("claim would fail " + JSON.stringify(sim.err));
      const sig = bs58.encode(tx.signatures[0]), wire = Buffer.from(tx.serialize()).toString("base64"); await out.send(wire); const st = await out.settle({ sig, lvbh, wire }, 10); if (st !== "paid") throw new Error("claim " + st);
      return { waiting: 0, ours: part, claimed: total, note: "claimed " + (total / 1e9).toFixed(4) + " SOL" };
    }
  };
  return out;
}
const pools = async mint => { const r = await fetch(`https://api-v3.raydium.io/pools/info/mint?mint1=${mint}&poolType=standard&poolSortField=default&sortType=desc&pageSize=10&page=1`, { signal: AbortSignal.timeout(5000) }).then(r => r.json()).catch(() => null); return (r?.data?.data || []).map(p => p.id); };

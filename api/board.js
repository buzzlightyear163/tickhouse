import * as G from "../lib/game.js";
export default async (req, res) => { try {
  const h = G.hourOf(Date.now()), [top, pot] = await Promise.all([G.ranking(h), G.io.blob.read("pot.json")]);
  res.setHeader("Cache-Control", "public, max-age=0, s-maxage=10, stale-while-revalidate=20"); res.json({ hour: h, players: top.length, top: top.slice(0, 50), pot });
} catch (e) { console.error("board", e); res.setHeader("Cache-Control", "no-store"); res.status(500).json({ error: "The leaderboard didn't load" }); } };

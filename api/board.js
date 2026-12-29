import * as G from "../lib/game.js";
export default async (req, res) => { try {
  const h = G.hourOf(Date.now()), [names, pot] = await Promise.all([G.scores(h), G.io.blob.read("pot.json")]), top = await G.ranking(h, names); let feed = G.latest(names);
  if (feed.length < 6) feed = [...feed, ...G.latest(await G.scores(h - 1))].slice(0, 12); // the first minutes of an hour
  res.setHeader("Cache-Control", "public, max-age=0, s-maxage=5, stale-while-revalidate=20"); res.json({ hour: h, players: top.length, top: top.slice(0, 50), feed, pot });
} catch (e) { console.error("board", e); res.setHeader("Cache-Control", "no-store"); res.status(500).json({ error: "The leaderboard didn't load" }); } };

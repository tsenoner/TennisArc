import type { ApiRequest, ApiResponse } from "./_http.js";
import { parseCurrentGame, readFeed } from "./_flashscore.js"; // .js REQUIRED: see api/live.ts

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  const mid = String(req.query.mid ?? "");
  if (!/^[A-Za-z0-9]{8}$/.test(mid)) {
    res.status(400).json({ error: "mid (8-char Flashscore match id) is required" });
    return;
  }
  const feed = await readFeed(`df_mhs_1_${mid}`);
  // No current game (finished / not started) parses to null → {}, and so does a feed that failed. The
  // client treats {} as "nothing to show" and keeps its last value until it is too old.
  const game = "body" in feed ? parseCurrentGame(feed.body) : null;
  res.setHeader("Cache-Control", "body" in feed ? "public, s-maxage=5, stale-while-revalidate=15" : "public, s-maxage=5");
  res.status(200).json(game ?? {});
}

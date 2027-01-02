import type { Tour } from "../src/model.js";
import type { ApiRequest, ApiResponse } from "./_http.js";
// .js extension REQUIRED: with package.json "type":"module", Vercel transpiles this function to ESM
// without bundling, and Node ESM needs explicit extensions on relative imports (tsc bundler-resolution,
// Vite, tsx and vitest all resolve ".js" → ".ts", so it's safe across the whole toolchain). Applies
// down the whole import chain (_flashscore.ts → src/names.ts); tsconfig.api.json checks it on every build.
import { parseLiveFeed, readFeed } from "./_flashscore.js";

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  const tour = String(req.query.tour ?? "").toUpperCase();
  const slam = String(req.query.slam ?? "");
  // an event's slug, as src/route.ts reads it: each other value would be a cache entry and an upstream fetch of its own
  if ((tour !== "ATP" && tour !== "WTA") || !/^[a-z0-9-]{2,40}$/.test(slam)) {
    res.status(400).json({ error: "tour (atp|wta) and slam are required" });
    return;
  }
  const feed = await readFeed("f_2_0_3_en_1");
  if ("upstream" in feed) {
    // No scores → an empty overlay that says so, and a short cache: the client keeps showing the
    // snapshot's values, and after a few of these in a row tells the reader (src/live.ts).
    res.setHeader("Cache-Control", "public, s-maxage=10");
    res.status(200).json({ matches: [], upstream: feed.upstream });
    return;
  }
  // Short cache + short SWR: with few viewers, stale-while-revalidate serves the STALE copy
  // to each poll while revalidating behind it, so a long SWR window becomes a sustained lag
  // (measured ~a game behind during the 2026 WTA final with 25/60). 10/10 keeps the games
  // score within ~15-20s of the feed at one upstream fetch per ~10s worst case.
  res.setHeader("Cache-Control", "public, s-maxage=10, stale-while-revalidate=10");
  res.status(200).json({ matches: parseLiveFeed(feed.body, { tour: tour as Tour, slam }) });
}

// Builds the historical Elo reference fixture (research/fixtures/ta-elo-historical.json): the top 40 of every
// monthly Tennis Abstract board the Internet Archive holds (~120 per tour, back to Feb 2016; none predate
// it). The captures themselves are kept as a committed tarball against Wayback loss; see data/README.md.
//   npx tsx research/elo/wayback-fixture.ts          # build the fixture from data/wayback/raw (or the tarball)
//   npx tsx research/elo/wayback-fixture.ts --fetch  # re-download every monthly capture first (network)
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Tour } from "../../src/model";
import { runMain } from "../../ingest/main-guard";
import { TA_HISTORY, WAYBACK_MONTHLY } from "../paths";
import { dedupeByDateKeepDeepest } from "./lib";
import { ensureRaw, parseBoard, type BoardPlayer } from "./parse-boards";
import { captureTimestamps, pool, saveCapture } from "./wayback";

const TOP_N = 40;

/** The fixture: each tour's archived boards by "Last update" date, top 40 only. */
export type TaHistory = Record<Tour, { date: number; players: Pick<BoardPlayer, "name" | "overall">[] }[]>;

/** Download every distinct monthly capture of both boards (idempotent). */
async function fetchCaptures(): Promise<void> {
  mkdirSync(WAYBACK_MONTHLY, { recursive: true });
  for (const tour of ["atp", "wta"]) {
    const slug = `${tour}_elo_ratings`;
    await pool(await captureTimestamps(slug, "timestamp:6"), 5, async (ts) => {
      await saveCapture(slug, ts, resolve(WAYBACK_MONTHLY, `${tour}_${ts.slice(0, 8)}.html`));
    });
    console.log(`${tour}: ${readdirSync(WAYBACK_MONTHLY).filter((f) => f.startsWith(tour)).length} captures on disk`);
  }
}

/** Build the committed fixture from the monthly captures, deduping by board date. */
function buildFixture(): void {
  ensureRaw();
  const out: TaHistory = { ATP: [], WTA: [] };
  for (const t of ["ATP", "WTA"] as const) {
    const parsed: TaHistory[Tour] = [];
    for (const f of readdirSync(WAYBACK_MONTHLY).filter((f) => f.startsWith(t.toLowerCase()) && f.endsWith(".html"))) {
      const b = parseBoard(readFileSync(resolve(WAYBACK_MONTHLY, f), "utf8"));
      if (b) parsed.push({ date: b.lastUpdate, players: b.players.slice(0, TOP_N).map(({ name, overall }) => ({ name, overall })) });
    }
    out[t] = dedupeByDateKeepDeepest(parsed, (b) => b.date, (b) => b.players.length);
    const years = [...new Set(out[t].map((b) => Math.floor(b.date / 10000)))].sort();
    console.log(`${t}: ${out[t].length} board dates, ${out[t][0]?.date}..${out[t][out[t].length - 1]?.date}, years ${years.join(",")}`);
  }
  writeFileSync(TA_HISTORY, JSON.stringify(out) + "\n");
  console.log(`wrote ${TA_HISTORY}`);
}

runMain(import.meta.url, async () => {
  if (process.argv.includes("--fetch")) await fetchCaptures();
  buildFixture();
});

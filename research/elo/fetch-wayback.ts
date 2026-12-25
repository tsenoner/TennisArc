// Full Wayback acquisition for ALL four Tennis Abstract Elo leaderboards (issue #25, 2026-06-15).
//   ATP Elo  : tennisabstract.com/reports/atp_elo_ratings.html          (793 captures, 412 distinct)
//   ATP yElo : tennisabstract.com/reports/atp_season_yelo_ratings.html  (42 captures,  34 distinct)
//   WTA Elo  : tennisabstract.com/reports/wta_elo_ratings.html          (542 captures, 271 distinct)
//   WTA yElo : tennisabstract.com/reports/wta_season_yelo_ratings.html  (42 captures,  36 distinct)
// We fetch every DISTINCT-CONTENT capture (CDX collapse=digest, statuscode:200) — i.e. every board state
// TA ever published that the Internet Archive saved; the un-counted remainder are byte-identical re-archives
// that carry no new information. Captures land in data/wayback/raw-full/{slug}_{YYYYMMDDhhmmss}.html.
// Idempotent + resumable (skips files already on disk that contain "Last update").
//   npx tsx research/elo/fetch-wayback.ts            # fetch all four reports
//   npx tsx research/elo/fetch-wayback.ts atp_season_yelo_ratings   # one report only
import { mkdirSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { WAYBACK_DENSE } from "../paths";
import { captureTimestamps, pool, saveCapture } from "./wayback";

const REPORTS = [
  "atp_elo_ratings",
  "atp_season_yelo_ratings",
  "wta_elo_ratings",
  "wta_season_yelo_ratings",
] as const;

async function main(): Promise<void> {
  mkdirSync(WAYBACK_DENSE, { recursive: true });
  const only = process.argv[2];
  const reports = only ? REPORTS.filter((r) => r === only) : [...REPORTS];
  for (const slug of reports) {
    const list = await captureTimestamps(slug, "digest");
    let saved = 0, skip = 0, fail = 0;
    await pool(list, 5, async (ts) => {
      const r = await saveCapture(slug, ts, resolve(WAYBACK_DENSE, `${slug}_${ts}.html`));
      if (r === "saved") saved++; else if (r === "skip") skip++; else fail++;
      const done = saved + skip + fail;
      if (done % 25 === 0 || done === list.length)
        console.log(`  ${slug}: ${done}/${list.length}  (saved ${saved}, skip ${skip}, fail ${fail})`);
    });
    console.log(`${slug}: DONE — ${list.length} distinct captures → saved ${saved}, skip ${skip}, fail ${fail}`);
  }
  const onDisk = readdirSync(WAYBACK_DENSE).filter((f) => f.endsWith(".html"));
  const byReport: Record<string, number> = {};
  for (const f of onDisk) { const k = f.replace(/_\d{14}\.html$/, ""); byReport[k] = (byReport[k] ?? 0) + 1; }
  console.log(`\nraw-full on disk: ${onDisk.length} files`);
  for (const [k, n] of Object.entries(byReport)) console.log(`  ${k}: ${n}`);
}

main().catch((e) => { console.error(e); process.exit(1); });

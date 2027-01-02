import type { Tour } from "../src/model";
import { applyDurations, parseMatchesCsv } from "./durations";
import { isSlam } from "./config";
import { DATA_DIR, listSnapshots, readSnapshot, writeSnapshot, yearArgs } from "./snapshots";
import { fetchMatchesCsv } from "./sources";

// Re-source every on-disk snapshot's match durations from the Sackmann-schema CSVs (see durations.ts
// for why SofaScore's values can't be trusted historically). Offline w.r.t. SofaScore — the only
// network is one CSV per tour-year from the hosts in sources.ts. Safe to re-run; the merge policy is
// idempotent.
//   pnpm backfill-durations            # all years on disk
//   pnpm backfill-durations 2024 2025  # specific years
const csvs = new Map<string, Promise<string | null>>();

function matchesCsv(tour: Tour, year: number): Promise<string | null> {
  const key = `${year} ${tour}`;
  let csv = csvs.get(key);
  if (!csv) {
    csv = fetchMatchesCsv(tour, year).catch((err) => {
      console.warn(`${key}: CSV unavailable (${err}) — local sanity bound still applies`);
      return null;
    });
    csvs.set(key, csv);
  }
  return csv;
}

async function main(): Promise<void> {
  let tourEvents = 0;
  for (const file of await listSnapshots(DATA_DIR, yearArgs())) {
    const snap = await readSnapshot(file);
    const { slam, year } = snap.tournament;
    // Only a Grand Slam has a name list to find its rows by (parseMatchesCsv knows the four). A tour event
    // was built from these same files, minutes included: there is nothing to re-source.
    if (!isSlam(slam)) { tourEvents++; continue; }
    const csv = await matchesCsv(snap.tour, year);
    const s = applyDurations(snap.matches, snap.players, csv ? parseMatchesCsv(csv, slam) : []);
    await writeSnapshot(file, snap);
    console.log(`${file}: csv=${s.fromCsv} kept=${s.keptLocal} dropped=${s.dropped} none=${s.unmatched}`);
  }
  if (tourEvents) console.log(`${tourEvents} tour events left as built (their durations come from the result files)`);
}

main().catch((err) => { console.error(err); process.exitCode = 1; });

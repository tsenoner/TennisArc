import type { Tour } from "../src/model";
import { runMain } from "./main-guard";
import { TOURNEY } from "../src/names";
import { applyHistoricalElo, computeRatingsAsOfSorted } from "./historical-elo";
import { loadEloRows, type EloMatchRow } from "./elo-rows";
import { ELO_CONFIG } from "./elo-config";
import { isSlam } from "./config";
import { DATA_DIR, listSnapshots, readSnapshot, writeSnapshot, yearArgs } from "./snapshots";

// Recompute surface-aware historical Elo for every on-disk snapshot, frozen at each slam's own start
// date, from Jeff Sackmann's FULL match history (every event per tour, not just slams). The only
// network is the season CSVs, from 1968 to the newest year on disk. ingest/elo.ts scrapes
// *current* Tennis Abstract ratings, which can't be rewound; this rebuilds the ratings as they stood
// when each historical slam began. A snapshot whose ratings don't move is not rewritten.
//
// Don't re-run it for past years without reading the diff. Sackmann's repos are gone, and the ATP mirror
// has no separate qualifying files: replayed against it, 68 published ATP slams changed, by up to 265 points.
//   pnpm backfill-elo            # all years on disk
//   pnpm backfill-elo 2016 2017  # specific years

/** The shared tourney_date for a (year, slam) in the fetched rows, or null if Sackmann has no such
 *  event yet (current-slam lag) — that absence is the coverage gate, NOT a reason to write null elo. */
function slamCutoff(rows: EloMatchRow[], slam: string, year: number): number | null {
  const names = new Set(TOURNEY[slam] ?? []);
  let cutoff: number | null = null;
  for (const r of rows) {
    if (!names.has(r.tourneyName.toLowerCase())) continue;
    if (Math.floor(r.tourneyDate / 10000) !== year) continue;
    // Every row in a Sackmann tournament shares its start date; take the earliest to be safe.
    cutoff = cutoff === null ? r.tourneyDate : Math.min(cutoff, r.tourneyDate);
  }
  return cutoff;
}

async function main(): Promise<void> {
  const files = await listSnapshots(DATA_DIR, yearArgs());
  if (!files.length) return;
  const maxYear = Math.max(...files.map((f) => Number(f.split("/")[1])));

  // One full-history load per tour covers every snapshot (per-snapshot recompute over ~50k rows ×
  // ~113 snapshots is fine). Load lazily so a tour with no snapshots in scope costs no fetches.
  const rowsByTour = new Map<Tour, EloMatchRow[]>();
  const rowsFor = async (tour: Tour): Promise<EloMatchRow[]> => {
    let r = rowsByTour.get(tour);
    if (!r) {
      r = await loadEloRows(tour, maxYear);
      rowsByTour.set(tour, r);
    }
    return r;
  };

  let tourEvents = 0;
  for (const file of files) {
    const snap = await readSnapshot(file);
    // Only a Grand Slam is frozen here: the cutoff is found by a slam's name, and a tour event's Elo is a
    // later piece of work (#203). Skipped before the history is loaded, so a season of them costs no download.
    if (!isSlam(snap.tournament.slam)) { tourEvents++; continue; }
    const rows = await rowsFor(snap.tour);

    const cutoff = slamCutoff(rows, snap.tournament.slam, snap.tournament.year);
    if (cutoff === null) {
      console.log(`${file}: kept existing elo (Sackmann lag — no rows for this slam yet)`);
      continue;
    }

    const { byName } = computeRatingsAsOfSorted(rows, cutoff, ELO_CONFIG[snap.tour]);
    // Snapshot the prior elo so we can detect a true no-op (idempotent re-runs leave git clean).
    const before = JSON.stringify(Object.values(snap.players).map((p) => p.elo ?? null));
    const { matched, unmatched } = applyHistoricalElo(snap.players, byName);
    const after = JSON.stringify(Object.values(snap.players).map((p) => p.elo ?? null));

    if (after === before) {
      console.log(`${file}: matched=${matched}/${matched + unmatched.length} (no change — skipped)`);
      continue;
    }
    await writeSnapshot(file, snap);
    console.log(`${file}: cutoff=${cutoff} matched=${matched}/${matched + unmatched.length}`);
  }
  if (tourEvents) console.log(`${tourEvents} tour events skipped (their Elo stays as built: null)`);
}

runMain(import.meta.url, main);

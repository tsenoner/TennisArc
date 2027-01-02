import type { PlayerElo, Snapshot, Tour } from "../src/model";
import { runMain } from "./main-guard";
import { TOURNEY } from "../src/names";
import { applyHistoricalElo, computeRatingsAtCutoffs, type ComputedRatings } from "./historical-elo";
import { corpusWarnings, loadEloCorpus, type EloCorpus, type EloMatchRow } from "./elo-rows";
import { ELO_CONFIG } from "./elo-config";
import { DATA_DIR, listSnapshots, readSnapshot, writeSnapshot, yearArgs } from "./snapshots";

// Recompute surface-aware historical Elo for every on-disk snapshot, frozen at each slam's own start
// date, from Jeff Sackmann's FULL match history (every event per tour, not just slams), 1968 to the
// newest year on disk. ingest/elo.ts scrapes *current* Tennis Abstract ratings, which can't be
// rewound; this rebuilds the ratings as they stood when each historical slam began. A snapshot whose
// ratings don't move is not rewritten.
//
// The season files come from the cache (ingest/.cache/elo, or ELO_CACHE_DIR), and from upstream only
// for a season the cache lacks: see `cachedSeasons` in elo-rows.ts. The cache is the corpus the
// published ratings were built from, and the only copy of it: Sackmann's repos are gone, and the ATP
// mirror has no separate qualifying files, so replayed against today's upstream 68 published ATP
// slams changed, by up to 265 points. Each run prints a fingerprint of the files it replayed; two
// runs with the same fingerprint and the same code give the same ratings.
//
// Don't write past years without reading what would change: run with --dry-run first.
//   pnpm backfill-elo                 # all years on disk
//   pnpm backfill-elo 2016 2017       # specific years
//   pnpm backfill-elo --dry-run       # report per file how many players would change and by how much; write nothing
//   ELO_OFFLINE=1 pnpm backfill-elo   # never touch the network: a season outside the cache is reported missing

/** The shared tourney_date for a (year, slam) in the corpus, or null if it has no such event (the
 *  current slam before upstream lists it, or a season the cache ends before) — that absence is the
 *  coverage gate, NOT a reason to write null elo. */
export function slamCutoff(rows: EloMatchRow[], slam: string, year: number): number | null {
  const names = new Set(TOURNEY[slam] ?? []);
  let cutoff: number | null = null;
  for (const r of rows) {
    if (Math.floor(r.tourneyDate / 10000) !== year) continue;
    if (!names.has(r.tourneyName.toLowerCase())) continue;
    // Every row in a Sackmann tournament shares its start date; take the earliest to be safe.
    cutoff = cutoff === null ? r.tourneyDate : Math.min(cutoff, r.tourneyDate);
  }
  return cutoff;
}

/** What a recompute did to one snapshot's ratings. */
export interface EloChange {
  matched: number;
  total: number;
  /** Players whose stored elo is no longer the same; none means the file needs no rewrite. */
  changed: number;
  /** The largest move of any one rating, overall or surface, among the changed players. */
  maxDelta: number;
}

const RATINGS = ["overall", "hard", "clay", "grass"] as const;

/** Join frozen ratings into a snapshot's players, in place, and measure what moved. */
export function applyRatings(snap: Snapshot, byName: ComputedRatings["byName"]): EloChange {
  const players = Object.values(snap.players);
  const before: (PlayerElo | null)[] = players.map((p) => p.elo ?? null);
  const { matched, unmatched } = applyHistoricalElo(snap.players, byName);
  let changed = 0;
  let maxDelta = 0;
  players.forEach((p, i) => {
    const was = before[i];
    const now = p.elo ?? null;
    // Compared as stored, so a rerun over the same corpus is a true no-op and leaves git clean.
    if (JSON.stringify(was) === JSON.stringify(now)) return;
    changed++;
    for (const key of RATINGS) {
      const a = was?.[key];
      const b = now?.[key];
      if (typeof a === "number" && typeof b === "number") maxDelta = Math.max(maxDelta, Math.abs(a - b));
    }
  });
  return { matched, total: matched + unmatched.length, changed, maxDelta };
}

export interface Backfill {
  /** Snapshot paths below the data dir. */
  files: string[];
  read: (file: string) => Promise<Snapshot>;
  write: (file: string, snap: Snapshot) => Promise<void>;
  /** A tour's corpus; asked once per tour, and only for a tour that has a snapshot in `files`. */
  corpus: (tour: Tour) => Promise<EloCorpus>;
  /** Compute and report, write nothing. */
  dryRun?: boolean;
}

/** Where each file ended up. `refused` is the one that fails the run. */
export interface BackfillResult {
  /** Rewritten, or in a dry run: would be. */
  changed: string[];
  unchanged: string[];
  /** The corpus has no rows for this slam, so the ratings it already had stay. */
  kept: string[];
  /** The tour's corpus is empty: nothing was computed for these, and nothing written. */
  refused: string[];
}

/**
 * Recompute the ratings of every snapshot in `files`. Per tour the history is replayed ONCE (twice when
 * the slams straddle the retirement era) and read out at each slam's start, instead of once per snapshot.
 */
export async function backfillElo({ files, read, write, corpus, dryRun = false }: Backfill): Promise<BackfillResult> {
  const result: BackfillResult = { changed: [], unchanged: [], kept: [], refused: [] };
  const byTour = new Map<Tour, { file: string; snap: Snapshot }[]>();
  for (const file of files) {
    const snap = await read(file);
    byTour.set(snap.tour, [...(byTour.get(snap.tour) ?? []), { file, snap }]);
  }

  for (const [tour, snapshots] of byTour) {
    const loaded = await corpus(tour);
    const { rows } = loaded;
    console.log(
      `${tour} corpus: ${loaded.files} season files, ${loaded.parsed} rows read, ${rows.length} replayed, ` +
        `to ${rows.at(-1)?.tourneyDate ?? "—"}, fingerprint ${loaded.fingerprint}`,
    );
    for (const warning of corpusWarnings(tour, loaded)) console.warn(warning);
    if (!rows.length) {
      // Not "kept existing": with no history at all the run can't tell a current slam from a lost corpus.
      console.error(`${tour} corpus is empty: ${snapshots.length} snapshots NOT recomputed, nothing written for them`);
      result.refused.push(...snapshots.map((s) => s.file));
      continue;
    }

    const atCutoff = new Map<number, { file: string; snap: Snapshot }[]>();
    for (const item of snapshots) {
      const { slam, year } = item.snap.tournament;
      const cutoff = slamCutoff(rows, slam, year);
      if (cutoff === null) {
        console.warn(`${item.file}: kept existing elo — no ${slam} ${year} rows in the ${tour} corpus, which ends ${rows.at(-1)!.tourneyDate}`);
        result.kept.push(item.file);
        continue;
      }
      atCutoff.set(cutoff, [...(atCutoff.get(cutoff) ?? []), item]);
    }

    for (const [cutoff, { byName }] of computeRatingsAtCutoffs(rows, atCutoff.keys(), ELO_CONFIG[tour])) {
      for (const { file, snap } of atCutoff.get(cutoff)!) {
        const { matched, total, changed, maxDelta } = applyRatings(snap, byName);
        if (changed === 0) {
          console.log(`${file}: matched=${matched}/${total} (no change — skipped)`);
          result.unchanged.push(file);
          continue;
        }
        const moved = `${changed} players, max |Δ| ${maxDelta.toFixed(1)}`;
        if (dryRun) {
          console.log(`${file}: cutoff=${cutoff} matched=${matched}/${total} would change ${moved} (dry run — not written)`);
        } else {
          await write(file, snap);
          console.log(`${file}: cutoff=${cutoff} matched=${matched}/${total} changed ${moved}`);
        }
        result.changed.push(file);
      }
    }
  }

  const { changed, unchanged, kept, refused } = result;
  console.log(
    `backfill-elo${dryRun ? " (dry run)" : ""}: ${changed.length} ${dryRun ? "would change" : "rewritten"}, ` +
      `${unchanged.length} unchanged, ${kept.length} kept (no rows), ${refused.length} refused (empty corpus)`,
  );
  return result;
}

async function main(): Promise<void> {
  const files = await listSnapshots(DATA_DIR, yearArgs());
  if (!files.length) return;
  const maxYear = Math.max(...files.map((f) => Number(f.split("/")[1])));
  const { refused } = await backfillElo({
    files,
    read: readSnapshot,
    write: writeSnapshot,
    corpus: (tour) => loadEloCorpus(tour, maxYear),
    dryRun: process.argv.includes("--dry-run"),
  });
  if (refused.length) process.exitCode = 1;
}

runMain(import.meta.url, main);

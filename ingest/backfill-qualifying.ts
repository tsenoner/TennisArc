import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { Tour } from "../src/model";
import { parseQualifyingCsv, qualifyingFor, qualifyingSummary, type QualifyingRow } from "./qualifying";
import { DATA_DIR, listSnapshots, readSnapshot, writeSnapshot, yearArgs } from "./snapshots";
import { fetchQualifyingCsv } from "./sources";

// Write the qualifying competition (#1) into the snapshots on disk, from the season files named in
// sources.ts. Offline w.r.t. SofaScore: the only network is one file per tour-year, fetched once and kept
// in ingest/.cache/qualifying (git-ignored; the sources forbid passing the raw files on). Safe to re-run:
// a draw's list is rebuilt whole from the file. A draw the file has nothing for keeps what it had, so a
// source that goes away or stops short (the women's ends in spring 2026) never takes data off a snapshot.
//   pnpm backfill-qualifying            # all years on disk
//   pnpm backfill-qualifying 2024 2025  # specific years
const CACHE_DIR = resolve(process.cwd(), "ingest/.cache/qualifying");
const seasons = new Map<string, Promise<QualifyingRow[] | null>>();

/** A past season's file no longer changes. This season's gains events as they are played, so a copy of it
 *  is good for a day: at most one request per tour and day, however often the script runs. */
const DAY_MS = 86_400_000;

async function seasonCsv(tour: Tour, year: number): Promise<string> {
  const path = resolve(CACHE_DIR, `${tour}_${year}.csv`);
  const age = await stat(path).then((f) => Date.now() - f.mtimeMs, () => null);
  const fresh = age != null && (year < new Date().getUTCFullYear() || age < DAY_MS);
  const cached = fresh ? await readFile(path, "utf8").catch(() => null) : null;
  if (cached) return cached;
  const csv = await fetchQualifyingCsv(tour, year);
  await mkdir(CACHE_DIR, { recursive: true });
  await writeFile(path, csv);
  return csv;
}

function seasonRows(tour: Tour, year: number): Promise<QualifyingRow[] | null> {
  const key = `${year} ${tour}`;
  let rows = seasons.get(key);
  if (!rows) {
    rows = seasonCsv(tour, year).then(parseQualifyingCsv).catch((err) => {
      console.warn(`${key}: qualifying file unavailable (${err instanceof Error ? err.message : err})`);
      return null;
    });
    seasons.set(key, rows);
  }
  return rows;
}

async function main(): Promise<void> {
  for (const file of await listSnapshots(DATA_DIR, yearArgs())) {
    const snap = await readSnapshot(file);
    const rows = await seasonRows(snap.tour, snap.tournament.year);
    const qualifying = rows ? qualifyingFor(rows, snap) : undefined;
    if (!qualifying) {
      console.log(`${file}: no qualifying in the source${snap.qualifying ? ", kept what it had" : ""}`);
      continue;
    }
    snap.qualifying = qualifying;
    await writeSnapshot(file, snap);
    console.log(`${file}: ${qualifyingSummary(qualifying)}`);
  }
}

main().catch((err) => { console.error(err); process.exitCode = 1; });

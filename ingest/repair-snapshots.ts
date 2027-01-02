import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import type { Snapshot, Tour } from "../src/model";
import { countriesElsewhere, faults, parseResultsCsv, repairSnapshot } from "./repair";
import { DATA_DIR, listSnapshots, readSnapshot, writeSnapshot, yearArgs } from "./snapshots";
import { fetchMatchesCsv } from "./sources";

// Repair the snapshots on disk (see repair.ts): rounds get the one set of names, and a result the next
// round contradicts is turned round once an independent record confirms it.
//   pnpm repair-snapshots              # repair, and say what changed and what was left
//   pnpm repair-snapshots --check      # change nothing; exit 1 if any snapshot has a fault
//   pnpm repair-snapshots 2019 2022    # either, for those years only
// `--check` is offline. A repair fetches one matches CSV per tour-year that has a contradicted result —
// from the hosts in sources.ts, once: it is kept in ingest/.cache/repair/ (git-ignored) and read from there after.
const CACHE = resolve(process.cwd(), "ingest/.cache/repair");

async function resultsCsv(tour: Tour, year: number): Promise<string | null> {
  const path = resolve(CACHE, `${tour.toLowerCase()}-${year}.csv`);
  try {
    return await readFile(path, "utf8");
  } catch { /* not cached yet */ }
  try {
    const csv = await fetchMatchesCsv(tour, year);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, csv);
    return csv;
  } catch (err) {
    console.warn(`${tour} ${year}: no independent record (${err}) — contradicted results stay as they are`);
    return null;
  }
}

async function main(): Promise<void> {
  const check = process.argv.includes("--check");
  const years = yearArgs();
  // Every snapshot is read, whatever the years asked for: a player's country is taken from the others.
  const snaps = new Map<string, Snapshot>();
  for (const file of await listSnapshots(DATA_DIR)) snaps.set(file, await readSnapshot(file));
  const elsewhere = countriesElsewhere(snaps);

  let faulty = 0, written = 0, leftOver = 0;
  for (const [file, snap] of snaps) {
    if (years.length && !years.includes(String(snap.tournament.year))) continue;
    const found = faults(snap);
    if (!found.length) continue;
    faulty++;
    if (check) {
      for (const f of found) console.log(`${file}: ${f}`);
      continue;
    }
    const contradicted = found.length > 1 || !found[0].startsWith("rounds named");
    const csv = contradicted ? await resultsCsv(snap.tour, snap.tournament.year) : null;
    const { snap: repaired, changed, left } = repairSnapshot(snap, {
      rows: csv ? parseResultsCsv(csv, snap.tournament.slam) : [],
      countryElsewhere: (id) => elsewhere(file, id),
    });
    for (const line of changed) console.log(`${file}: ${line}`);
    for (const line of left) console.warn(`${file}: LEFT ${line}`);
    leftOver += left.length;
    if (repaired !== snap) { await writeSnapshot(file, repaired); written++; }
  }

  if (check) {
    console.log(faulty ? `${faulty} snapshot(s) need repair: run \`pnpm repair-snapshots\`` : `${snaps.size} snapshots checked: nothing to repair`);
    if (faulty) process.exitCode = 1;
    return;
  }
  console.log(`${written} snapshot(s) repaired, ${leftOver} fault(s) left`);
  if (leftOver) process.exitCode = 1;
}

main().catch((err) => { console.error(err); process.exitCode = 1; });

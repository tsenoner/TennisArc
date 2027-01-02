// The published snapshot files: where they are, which exist, how to read and write one. Every script
// that touches them goes through here.
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
import type { Snapshot } from "../src/model";

export const DATA_DIR = resolve(process.cwd(), "public/data");

/** A snapshot's path below the data dir, as src/model.ts's `snapshotPath` builds it. The manifest and
 *  anything else lying at the root is deliberately excluded. */
const SNAPSHOT_FILE = /^slams\/(\d{4})\/(?:atp|wta)-[a-z0-9-]+\.json$/;

/** The snapshots on disk as `slams/{year}/{tour}-{slam}.json`, in name order; `years` narrows them. */
export async function listSnapshots(dir = DATA_DIR, years: string[] = []): Promise<string[]> {
  return (await readdir(dir, { recursive: true }))
    .map((f) => f.split(sep).join("/"))
    .filter((f) => {
      const year = SNAPSHOT_FILE.exec(f)?.[1];
      return year !== undefined && (!years.length || years.includes(year));
    })
    .sort();
}

export async function readSnapshot(file: string, dir = DATA_DIR): Promise<Snapshot> {
  return JSON.parse(await readFile(resolve(dir, file), "utf8")) as Snapshot;
}

export async function writeSnapshot(file: string, snap: Snapshot, dir = DATA_DIR): Promise<void> {
  const path = resolve(dir, file);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, JSON.stringify(snap));
}

/** A snapshot ingest/tour.ts built from a season's result rows, not one the SofaScore ingest wrote: every
 *  event below a Grand Slam. Every script that walks the snapshots asks this before treating one as a slam:
 *  such a draw has no slam window, no SofaScore ids, and its durations are already the result file's. */
export const builtFromResults = (snap: Snapshot): boolean =>
  snap.tournament.drawOrder === "rebuilt" && snap.tournament.sofaUniqueTournamentId === 0;

/** The years named on the command line (`pnpm backfill-durations 2024 2025`); none means all of them. */
export const yearArgs = (): string[] => process.argv.slice(2).filter((a) => /^\d{4}$/.test(a));

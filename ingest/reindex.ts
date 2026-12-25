import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { SlamIndex, Snapshot } from "../src/model";
import { availableSlamOf } from "./manifest";
import { runMain } from "./main-guard";
import { DATA_DIR, listSnapshots, readSnapshot } from "./snapshots";

/**
 * Rebuild the manifest from every per-slam snapshot on disk — no network, no scrape. The one way
 * index.json is ever made. `generatedAt` is the newest snapshot's stamp so the output is
 * deterministic (re-running on the same files yields a byte-identical index).
 */
export async function reindex(dir = DATA_DIR): Promise<SlamIndex> {
  const snaps: Snapshot[] = [];
  for (const file of await listSnapshots(dir)) snaps.push(await readSnapshot(file, dir));
  // Classify status against the wall clock advanced past any closed window, so a never-decided final
  // on the LATEST slam still degrades to `complete` once its event is over (issue #19; a file-stamp
  // clock pinned to the newest slam's own in-window generation time would keep it `live` forever).
  // `now` is at least the newest stamp (a slam mid-scrape classifies correctly) and at least real time.
  // Consequently `status` is NOT a pure function of the files — crossing a window boundary between two
  // runs can flip one — whereas `generatedAt` is, so same-instant rebuilds stay byte-identical.
  const stamp = snaps.reduce((max, s) => (s.generatedAt > max ? s.generatedAt : max), "");
  const now = new Date(Math.max(stamp ? Date.parse(stamp) : 0, Date.now()));
  const slams = snaps
    .map((snap) => availableSlamOf(snap, now))
    .sort((a, b) => b.year - a.year || a.slam.localeCompare(b.slam) || a.tour.localeCompare(b.tour));
  return { schemaVersion: 2, generatedAt: stamp, slams };
}

/** Rebuild index.json in the data dir. */
export async function writeManifest(): Promise<void> {
  const index = await reindex();
  await writeFile(resolve(DATA_DIR, "index.json"), JSON.stringify(index));
  console.log(`reindex: ${index.slams.length} slams → ${index.slams.map((s) => `${s.tour}/${s.year}/${s.slam}`).join(", ")}`);
}

runMain(import.meta.url, writeManifest, "reindex");

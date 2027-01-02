import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { snapshotPath, type Snapshot, type Tour } from "../src/model";
import { runMain } from "./main-guard";
import { isSlam } from "./config";
import { DATA_DIR, readSnapshot, writeSnapshot, yearArgs } from "./snapshots";
import { fetchText, HttpError, tourOngoingUrl, tourResultsUrl } from "./sources";
import { BracketError, buildBracket } from "./tour-bracket";
import { eventsOf, parseTourCsv, seasonOf, type TourEvent, type TourRow } from "./tour-rows";

// Build every finished ATP and WTA event of the 1000 / 500 / 250 tiers from the season result files, and
// write each as a snapshot beside the Grand Slams.
//   pnpm ingest:tour            # this UTC year and the one before
//   pnpm ingest:tour 2024 2025  # the seasons named
//
// The only network is the season files (one per tour and year, plus the two "ongoing" files for the
// current season), and most runs make no request at all: a file is kept in ingest/.cache/tour and asked
// for again only once its copy is older than TOUR_CSV_MAX_AGE_HOURS (the files change at most daily).
// TOUR_OFFLINE=1 never asks; TOUR_CACHE_DIR moves the cache.
//
// What it will not do: write a Grand Slam (those come from SofaScore), replace a snapshot it did not build
// itself, or build an event whose final has not been played (tour-bracket.ts says why).

const TOURS: readonly Tour[] = ["ATP", "WTA"];
const REQUEST_TIMEOUT_MS = 20_000; // six files at most, asked for together: a dead host costs the step 20 s

export interface CsvCache { dir: string; maxAgeMs: number; offline: boolean; now: number }

/**
 * A CSV by way of the cache: the copy on disk while it is fresh, else a download that replaces it. The
 * copy is named as the URL's file is, and its modification time is the freshness stamp. A download that
 * fails falls back to the copy however old (an old season file still builds every event it held); a 404,
 * or a failure with no copy, is null.
 *
 * A 404 is remembered too, as an empty `<name>.absent` beside the files, and believed for as long as a
 * copy would be: a season's file does not exist for the first weeks of January, and without the marker
 * every cycle would ask for it again.
 */
export async function cachedCsv(
  url: string, cache: CsvCache, fetcher: typeof fetchText = fetchText,
): Promise<string | null> {
  const name = url.slice(url.lastIndexOf("/") + 1);
  const path = resolve(cache.dir, name), absent = `${path}.absent`;
  const ageOf = (file: string): Promise<number | null> => stat(file).then((s) => cache.now - s.mtimeMs, () => null);
  const age = await ageOf(path);
  const local = (): Promise<string | null> => readFile(path, "utf8").catch(() => null);
  if (age !== null && (cache.offline || age < cache.maxAgeMs)) return local();
  if (cache.offline) return null;
  if (age === null && ((await ageOf(absent)) ?? Infinity) < cache.maxAgeMs) return null;
  await mkdir(cache.dir, { recursive: true });
  try {
    const csv = await fetcher(url, "results CSV", name, REQUEST_TIMEOUT_MS);
    await writeFile(path, csv);
    await rm(absent, { force: true });
    return csv;
  } catch (err) {
    if (err instanceof HttpError && err.status === 404) {
      console.log(`tour: ${name} is not published (404)`);
      await writeFile(absent, "");
      return age === null ? null : local(); // a file that was there once and is gone: keep building from the copy
    }
    const kept = await local();
    console.warn(`tour: could not download ${name} (${err instanceof Error ? err.message : String(err)})${kept ? " — using the cached copy" : ""}`);
    return kept;
  }
}

/** A snapshot this builder wrote from a season's result rows, not one the SofaScore ingest wrote: the only
 *  kind of file it may replace. */
export const builtFromResults = (snap: Snapshot): boolean =>
  snap.tournament.drawOrder === "rebuilt" && snap.tournament.sofaUniqueTournamentId === 0;

/** What the qualifying pass put on the file at `existing`, carried onto a rebuilt event: the qualifying, and
 *  the entry marks it proves where the result rows give a player none. That pass runs later in the same
 *  cycle, so without this every cycle would take both off and put them back. */
function withQualifying(snap: Snapshot, existing: Snapshot | null): Snapshot {
  if (!existing?.qualifying) return snap;
  const players = Object.fromEntries(Object.entries(snap.players).map(([id, p]) =>
    [id, { ...p, entry: p.entry ?? existing.players[id]?.entry ?? null }]));
  return { ...snap, players, qualifying: existing.qualifying };
}

/** The same snapshot but for its stamp: what decides whether a rebuilt event is worth writing again. The
 *  qualifying is left out because it sits elsewhere in the file, and `withQualifying` made it the same. */
const sameContent = (a: Snapshot, b: Snapshot): boolean => {
  const own = (s: Snapshot): string => JSON.stringify({ ...s, generatedAt: "", qualifying: undefined });
  return own(a) === own(b);
};

export type WriteOutcome = "written" | "unchanged" | "foreign" | "slam";

/**
 * Write a built event unless there is a reason not to: its slug is a Grand Slam's; the file there was not
 * built from results (whatever wrote it knows the real draw); or it already says the same thing, in
 * which case the old stamp stays and the published tree does not change.
 */
export async function writeEvent(built: Snapshot, stampIso: string, dir = DATA_DIR): Promise<WriteOutcome> {
  const { slam, year } = built.tournament;
  if (isSlam(slam)) return "slam";
  const file = snapshotPath(built.tour, year, slam);
  let existing: Snapshot | null;
  try {
    existing = await readSnapshot(file, dir);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") return "foreign"; // unreadable: not ours to overwrite
    existing = null;
  }
  if (existing && !builtFromResults(existing)) return "foreign"; // only what this builder wrote is its to replace
  const snap = withQualifying(built, existing);
  if (existing && sameContent(existing, snap)) return "unchanged";
  await writeSnapshot(file, { ...snap, generatedAt: stampIso }, dir);
  return "written";
}

export interface TourTally { built: number; written: number; unchanged: number; inProgress: number; failed: number; kept: number }

/** Build and write one tour-season's events. One event failing is logged and the rest go on. */
export async function ingestEvents(events: TourEvent[], stampIso: string, dir = DATA_DIR): Promise<TourTally> {
  const tally: TourTally = { built: 0, written: 0, unchanged: 0, inProgress: 0, failed: 0, kept: 0 };
  for (const ev of events) {
    const label = `${ev.tour} ${ev.year} ${ev.slug}`;
    try {
      const { snapshot, notes } = buildBracket(ev);
      tally.built++;
      const outcome = await writeEvent(snapshot, stampIso, dir);
      if (outcome === "written") {
        tally.written++;
        const byes = Object.values(snapshot.matches).filter((m) => m.status === "bye").length;
        console.log(`tour: wrote ${snapshotPath(ev.tour, ev.year, ev.slug)}: ${ev.tier}, sheet of ${snapshot.tournament.drawSize}, ${byes} byes${notes.length ? ` (${notes.join("; ")})` : ""}`);
      } else if (outcome === "unchanged") tally.unchanged++;
      else {
        tally.kept++;
        console.log(`tour: ${label}: kept the snapshot already there (${outcome === "slam" ? "a Grand Slam" : "not built from results"})`);
      }
    } catch (err) {
      if (err instanceof BracketError && err.kind === "in-progress") {
        tally.inProgress++;
        console.log(`tour: ${label}: still being played — skipped until its final is in`);
      } else {
        tally.failed++;
        console.warn(`tour: ${label}: not built (${err instanceof Error ? err.message : String(err)})`);
      }
    }
  }
  return tally;
}

/** The rows of a season, with the ongoing file's rows for that season added where the season file does not
 *  already hold them. */
export function mergeRows(season: TourRow[], ongoing: TourRow[], year: number): TourRow[] {
  const key = (r: TourRow): string => `${r.tourneyId}|${r.round}|${r.winner.id}|${r.loser.id}`;
  const have = new Set(season.map(key));
  return [...season, ...ongoing.filter((r) => seasonOf(r.tourneyId) === year && !have.has(key(r)))];
}

async function main(): Promise<void> {
  const now = new Date();
  const thisYear = now.getUTCFullYear();
  const named = yearArgs().map(Number);
  const years = named.length ? named : [thisYear, thisYear - 1];
  const hours = Number(process.env.TOUR_CSV_MAX_AGE_HOURS);
  const cache: CsvCache = {
    dir: process.env.TOUR_CACHE_DIR ? resolve(process.env.TOUR_CACHE_DIR) : resolve(process.cwd(), "ingest/.cache/tour"),
    maxAgeMs: (Number.isFinite(hours) && hours > 0 ? hours : 6) * 3_600_000,
    offline: !!process.env.TOUR_OFFLINE, now: now.getTime(),
  };

  let filesRead = 0;
  const total: TourTally = { built: 0, written: 0, unchanged: 0, inProgress: 0, failed: 0, kept: 0 };
  // The ongoing file is asked for once per tour and only when a season that can still be in play is wanted.
  // Every file is asked for at once: a host that does not answer then costs the step one timeout, not six.
  const wantsOngoing = years.some((y) => y >= thisYear);
  const urls = TOURS.flatMap((tour) => [...(wantsOngoing ? [tourOngoingUrl(tour)] : []), ...years.map((y) => tourResultsUrl(tour, y))]);
  const files = new Map(await Promise.all(urls.map(async (url) => [url, await cachedCsv(url, cache)] as const)));
  for (const tour of TOURS) {
    const ongoingCsv = files.get(tourOngoingUrl(tour)) ?? null;
    const ongoing = ongoingCsv ? parseTourCsv(ongoingCsv) : [];
    for (const year of years) {
      const csv = files.get(tourResultsUrl(tour, year)) ?? null;
      if (csv !== null) filesRead++;
      const rows = mergeRows(csv ? parseTourCsv(csv) : [], ongoing, year);
      if (!rows.length) continue;
      const { events, skipped, notes } = eventsOf(tour, rows);
      for (const note of notes) console.log(`tour: ${tour} ${year}: ${note}`);
      for (const s of skipped) console.log(`tour: ${tour} ${year} ${s.name}: skipped (${s.why})`);
      const t = await ingestEvents(events, now.toISOString());
      for (const k of Object.keys(total) as (keyof TourTally)[]) total[k] += t[k];
      console.log(`tour: ${tour} ${year}: ${t.built} events built (${t.written} written, ${t.unchanged} unchanged), ${t.inProgress} in progress, ${t.failed} failed`);
    }
  }
  if (!filesRead) throw new Error("no season file could be read, from the network or the cache");
  console.log(`tour: done — ${total.built} built, ${total.written} written, ${total.unchanged} unchanged, ${total.inProgress} in progress, ${total.failed} failed`);
}

runMain(import.meta.url, main, "ingest:tour");

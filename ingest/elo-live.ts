import type { Snapshot, Tour } from "../src/model";
import { slamCutoff } from "./backfill-elo";
import { ELO_CONFIG } from "./elo-config";
import {
  BUDGET_SPENT, cachedSeasons, dayNumber, LEFT_TO_TOP_UP, loadEloCorpus, MAX_QUIET_DAYS, OTHER_EDITION, withAliases, type EloCorpus,
} from "./elo-rows";
import { topUpOwns, topUpSeasons } from "./elo-topup";
import { computeRatingsAsOfSorted, type ComputedRatings } from "./historical-elo";

// The ratings of the tournament in play, from our own engine: the same replay backfill-elo runs for past
// editions, read out at the edition's first day. Nothing here may fail the ingest: whatever goes wrong
// comes back as `unusable` with the reason, and the caller keeps what was published.

/** A replay the field can be rated from, or why there is none. */
export type LiveReplay =
  | { byName: ComputedRatings["byName"]; cutoff: number; fingerprint: string }
  | { unusable: string };

const yyyymmdd = (date: Date): number => Number(date.toISOString().slice(0, 10).replaceAll("-", ""));

/** The edition's first day (YYYYMMDD, UTC): the day of its earliest scheduled match, or today while no
 *  match has a time yet. */
export function firstDay(snap: Snapshot, now: Date): number {
  const starts = Object.values(snap.matches).flatMap((m) => m.scheduledStart ?? []);
  return starts.length ? yyyymmdd(new Date(Math.min(...starts) * 1000)) : yyyymmdd(now);
}

/**
 * Ratings for an edition that the corpus does not list yet, frozen at `startDay`: every match dated before
 * it counts, so the cutoff is the day before the first ball. It is the rule `slamCutoff` applies to a past
 * edition (its start date in the corpus, rows strictly before it), and once the corpus lists this edition
 * that date is used, so backfill-elo later computes the same table from the same files.
 *
 * Unusable when the corpus can't vouch for the date: no rows, a season file still to be downloaded, a hole
 * before the cutoff, or a corpus that ends more than 60 days before it.
 */
export function replayAt(corpus: EloCorpus, tour: Tour, slam: string, year: number, startDay: number): LiveReplay {
  const { rows, gaps, holes, fingerprint } = corpus;
  if (!rows.length) return { unusable: "the corpus is empty" };
  const filling = gaps.filter((g) => g.reason === BUDGET_SPENT || (g.reason === LEFT_TO_TOP_UP && g.year !== year));
  if (filling.length) return { unusable: `the corpus is still filling (${filling.length} season files to go, next ${filling[0].file})` };
  const cutoff = slamCutoff(rows, slam, year) ?? startDay;
  // A file left out because its players could not be joined to the seasons before it takes its matches
  // with it: the field would be rated as of the day that file begins.
  const unjoined = gaps.find((g) => g.reason === OTHER_EDITION && g.year <= Math.floor(cutoff / 10000));
  if (unjoined) return { unusable: `the corpus is without ${unjoined.file}: ${unjoined.reason}` };
  const hole = holes.find(({ from }) => from < cutoff);
  if (hole) return { unusable: `the corpus has a hole before it, from ${hole.from} to ${hole.to}` };
  let last = 0;
  for (const r of rows) if (r.tourneyDate < cutoff) last = r.tourneyDate; else break;
  if (!last) return { unusable: `the corpus has no match before ${cutoff}` };
  const stale = dayNumber(cutoff) - dayNumber(last);
  // The same silence `corpusHoles` calls a hole.
  if (stale > MAX_QUIET_DAYS) return { unusable: `the corpus ends ${last}, ${stale} days before ${cutoff}` };
  return { byName: withAliases(computeRatingsAsOfSorted(rows, cutoff, ELO_CONFIG[tour]).byName, corpus.aliases), cutoff, fingerprint };
}

/** How many season files one run may download into an empty cache: a few hundred make a tour's history,
 *  so a cold cache is full after a handful of half-hourly runs, and no run waits long for it. */
const FILL_PER_RUN = 40;
/** And how long one run may spend on those downloads, per tour. */
const FILL_MS = 60_000;

/**
 * The live path's corpus: bring the two newest seasons up to date (one small request when nothing is
 * new), then read the cache, downloading at most FILL_PER_RUN older season files that it lacks, one at a
 * time with a pause. A failed top-up is a warning, and the replay is judged on what the cache holds.
 */
export async function loadLiveCorpus(tour: Tour, year: number, now: Date, warn: (m: string) => void = console.warn): Promise<EloCorpus> {
  if (process.env.ELO_OFFLINE !== "1") {
    try {
      const { fetched, created, replaced, toppedUp, deferred } = await topUpSeasons({ now, warn });
      if (fetched.length) {
        console.log(`Elo top-up: ${fetched.length} files fetched — ${created.length} new, ${replaced.length} replaced, ` +
          `${toppedUp.length} topped up, ${deferred.length} left for the next run`);
      }
    } catch (err) {
      warn(`Elo top-up failed, replaying what the cache holds: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  const read = cachedSeasons({ leftToTopUp: topUpOwns(now), budget: { left: FILL_PER_RUN, until: Date.now() + FILL_MS }, pauseMs: 300 });
  return loadEloCorpus(tour, year, read);
}

/** The live tournament's replay; never throws. */
export async function liveReplay(snap: Snapshot, now: Date, cutoff?: number): Promise<LiveReplay> {
  try {
    const { slam, year } = snap.tournament;
    const corpus = await loadLiveCorpus(snap.tour, year, now);
    return replayAt(corpus, snap.tour, slam, year, cutoff ?? firstDay(snap, now));
  } catch (err) {
    return { unusable: `the corpus could not be loaded: ${err instanceof Error ? err.message : String(err)}` };
  }
}

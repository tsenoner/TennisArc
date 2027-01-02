import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Snapshot, Tour } from "../src/model";
import { slamCutoff } from "./backfill-elo";
import { ELO_CONFIG } from "./elo-config";
import {
  BUDGET_SPENT, cachedSeasons, dayNumber, eloCacheDir, LEFT_TO_TOP_UP, loadEloCorpus, MAX_QUIET_DAYS, OTHER_EDITION, withAliases, type EloCorpus,
} from "./elo-rows";
import { lastTopUpWrite, pendingTopUps, topUpOwns, topUpSeasons } from "./elo-topup";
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
/** No download of a season file is begun later than this after the replay was asked for, per tour. */
const FILL_MS = 25_000;
/** Nor a download of the top-up later than this. */
const TOP_UP_MS = 15_000;
/** And the replay is given up (unusable, for this run) when it has no answer by then. A request gives up
 *  after 30 s (`fetchText`), so the last one begun ends before it. */
const REPLAY_MS = 60_000;
/** The question whether the top-up brought anything new is given up after this. With REPLAY_MS that is
 *  the most a tour's ratings can hold a run up: 90 s, plus the few seconds of reading the cache, which
 *  no timer interrupts. */
const NEWS_MS = 30_000;

/** `work`'s answer, or `late` when it has none after `ms`. The work is not stopped, only no longer waited for. */
async function within<T>(ms: number, work: Promise<T>, late: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([work, new Promise<T>((done) => { timer = setTimeout(() => done(late), ms); })]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The live path's corpus: bring the two newest seasons up to date (one small request when nothing is
 * new), then read the cache, downloading at most FILL_PER_RUN older season files that it lacks, one at a
 * time with a pause. A failed top-up is a warning, and the replay is judged on what the cache holds.
 */
export async function loadLiveCorpus(
  tour: Tour, year: number, now: Date, warn: (m: string) => void = console.warn, begun: number = Date.now(),
): Promise<EloCorpus> {
  if (process.env.ELO_OFFLINE !== "1") {
    try {
      const { fetched, created, replaced, toppedUp, deferred } = await topUpSeasons({ now, warn, until: begun + TOP_UP_MS });
      if (fetched.length) {
        console.log(`Elo top-up: ${fetched.length} files fetched — ${created.length} new, ${replaced.length} replaced, ` +
          `${toppedUp.length} topped up, ${deferred.length} left for the next run`);
      }
    } catch (err) {
      warn(`Elo top-up failed, replaying what the cache holds: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  const read = cachedSeasons({ leftToTopUp: topUpOwns(now), budget: { left: FILL_PER_RUN, until: begun + FILL_MS }, pauseMs: 300 });
  return loadEloCorpus(tour, year, read);
}

/** The season files of a tour whose top-up was begun and not finished, up to a season: a corpus read now
 *  has one feed topped up and another not, and a field rated from it would be rated from half the results. */
export const halfToppedUp = (tour: Tour, year: number, pending: string[]): string[] =>
  pending.filter((file) => file.startsWith(`${tour}_`) && Number(file.match(/_(\d{4})\.csv$/)?.[1]) <= year);

/** The live tournament's replay; never throws, and answers within REPLAY_MS. */
export async function liveReplay(
  snap: Snapshot, now: Date, cutoff?: number,
  { load = loadLiveCorpus, pending = pendingTopUps, maxMs = REPLAY_MS }: {
    load?: typeof loadLiveCorpus; pending?: () => string[]; maxMs?: number;
  } = {},
): Promise<LiveReplay> {
  const work = (async (): Promise<LiveReplay> => {
    try {
      const { slam, year } = snap.tournament;
      const corpus = await load(snap.tour, year, now, console.warn, Date.now());
      const half = halfToppedUp(snap.tour, year, pending());
      if (half.length) return { unusable: `the top-up of ${half.join(", ")} did not finish, the corpus is between two states` };
      return replayAt(corpus, snap.tour, slam, year, cutoff ?? firstDay(snap, now));
    } catch (err) {
      return { unusable: `the corpus could not be loaded: ${err instanceof Error ? err.message : String(err)}` };
    }
  })();
  return within(maxMs, work, { unusable: `it had no answer after ${maxMs / 1000} s` });
}

const LIVE_STATE = "live-state.json";
interface Attempt { asOf?: string | null; tried: string[]; at?: string }

/**
 * What `freezeElo` remembers between runs about one edition: the players a replay as of `asOf` was asked
 * about and did not list. A file beside the Elo cache, and no part of a snapshot. Nothing here throws: a
 * state that can't be read is an empty one, and one that can't be written costs the next run a replay.
 */
export function replayAttempts(snap: Snapshot, dir: string = eloCacheDir()): {
  get: (asOf?: string | null) => string[];
  set: (ids: string[], asOf?: string | null) => void;
  /** When the field was last rated from a replay (an ISO time), if this memory knows. */
  at: () => string | undefined;
} {
  const key = `${snap.tour}/${snap.tournament.slam}/${snap.tournament.year}`;
  const path = resolve(dir, LIVE_STATE);
  const read = (): Record<string, Attempt> => {
    try {
      const state: unknown = JSON.parse(readFileSync(path, "utf8"));
      return state && typeof state === "object" ? (state as Record<string, Attempt>) : {};
    } catch {
      return {};
    }
  };
  return {
    get: (asOf) => {
      const was = read()[key];
      return was && (was.asOf ?? null) === (asOf ?? null) && Array.isArray(was.tried) ? was.tried : [];
    },
    set: (ids, asOf) => {
      try {
        mkdirSync(dir, { recursive: true });
        writeFileSync(path, `${JSON.stringify({ ...read(), [key]: { asOf: asOf ?? null, tried: ids, at: new Date().toISOString() } }, null, 2)}\n`);
      } catch { /* see above */ }
    },
    at: () => {
      const at = read()[key]?.at;
      return typeof at === "string" ? at : undefined;
    },
  };
}

/**
 * Has the top-up given this tour new rows since `since` (an ISO time; always, when it is not known)? It
 * brings the newest seasons up to date first, which is one small request at most every three hours while
 * nothing is new. So the field is rated again, before its first match, on the day's later runs too when
 * they are the ones that bring the last results in. Never throws.
 */
export async function toppedUpSince(tour: Tour, now: Date, since: string | undefined, warn: (m: string) => void = console.warn): Promise<boolean> {
  const asked = (async (): Promise<boolean> => {
    try {
      if (process.env.ELO_OFFLINE !== "1") await topUpSeasons({ now, warn, until: Date.now() + TOP_UP_MS });
      const wrote = lastTopUpWrite(tour);
      return wrote !== undefined && (since === undefined || wrote > since);
    } catch (err) {
      warn(`Elo top-up failed, the ratings of today's replay stand: ${err instanceof Error ? err.message : String(err)}`);
      return false;
    }
  })();
  return within(NEWS_MS, asked, false);
}

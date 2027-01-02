import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Tour } from "../src/model";
import { fetchText, HttpError, matchesUrl, qualChallUrl } from "./sources";

// The match corpus the Elo engine replays: read season files, keep what Tennis Abstract (TA) counts, put it
// in play order.

/** Full Sackmann history. Tour-level exists 1968+ (Challengers only 2008+, qualifying 2011+, so the deep
 *  past is tour-level only). The deeper burn-in matures the rating scale; the entrant seeds are fitted for
 *  this start in elo-config.ts. ELO_START_YEAR overrides for experiments. */
const START_YEAR = Number(process.env.ELO_START_YEAR) || 1968;

/** A tour-season is two files: "main" (tour level) and "qual" (qualifying, Challengers, WTA ITF). */
export type SeasonFeed = "main" | "qual";
/** One season file as a reader found it: its text (`fetched` when it came from upstream and not from the
 *  cache), or the reason there is none. */
export type SeasonRead = { csv: string; fetched?: boolean } | { csv: null; missing: string };
export type SeasonReader = (tour: Tour, year: number, feed: SeasonFeed) => Promise<SeasonRead>;

/** Fetch one season file; it is missing when upstream hasn't published it: the current year before
 *  publication, or a qualifying file for a year before coverage. ANY other failure (429/5xx/network) must
 *  propagate: silently dropping a year would truncate the replayed history and shift every rating after it. */
export const fetchSeason: SeasonReader = async (tour, year, feed) => {
  const url = feed === "main" ? matchesUrl(tour, year) : qualChallUrl(tour, year);
  try {
    return { csv: await fetchText(url, `${feed} matches CSV`, `${tour} ${year}`) };
  } catch (err) {
    if (!(err instanceof HttpError && err.status === 404)) throw err;
    return { csv: null, missing: "not published upstream (404)" };
  }
};

/** Where the season files are kept between runs: `ingest/.cache/elo` under the working directory, or
 *  ELO_CACHE_DIR. Git-ignored, and NOT disposable: Sackmann's repos went 404 in July 2026, so the WTA
 *  files in it, and the ATP qualifying rows, can't be downloaded again. */
export const eloCacheDir = (): string => resolve(process.cwd(), process.env.ELO_CACHE_DIR || "ingest/.cache/elo");

/** A season file's name in the cache. */
export const seasonFileName = (tour: Tour, year: number, feed: SeasonFeed): string =>
  `${tour}_${feed === "qual" ? "qc_" : ""}${year}.csv`;

export interface SeasonCache {
  dir?: string;
  /** Never ask upstream: a season that isn't in the cache is missing. Default: ELO_OFFLINE=1. */
  offline?: boolean;
  fetch?: SeasonReader;
  /** The season still being played, which is fetched but not kept. Default: this UTC year. */
  openYear?: number;
}

/**
 * Season files from the cache, and from upstream only for one the cache doesn't hold. The cache is what
 * makes a replay repeatable: upstream is a moving mirror (today's ATP files lack the qualifying rows the
 * published ratings were built from, and the WTA ones are gone), a file on disk is the same on every run.
 *
 * A file in the cache is always the one read, and is never written over: that is the repeatability, and
 * the cached files can't be had again. A season the cache lacks is fetched, and written to the cache once
 * it is over and only if it reads as a season file (an error page answered with a 200 would otherwise be
 * that season for good). The season still being played is not kept, because a file frozen mid-season
 * would hide every later match from all runs to come; it is fetched again each time. Nor is a 404
 * recorded, since that season may be published tomorrow. An empty file an earlier version of this reader
 * left behind is read as it was meant, that season was unpublished, except for the season still being
 * played, where it is asked for again.
 */
export function cachedSeasons({
  dir = eloCacheDir(),
  offline = process.env.ELO_OFFLINE === "1",
  fetch = fetchSeason,
  openYear = new Date().getUTCFullYear(),
}: SeasonCache = {}): SeasonReader {
  return async (tour, year, feed) => {
    const path = resolve(dir, seasonFileName(tour, year, feed));
    if (existsSync(path)) {
      const csv = readFileSync(path, "utf8");
      if (csv) return { csv };
      if (offline || year < openYear) return { csv: null, missing: "recorded in the cache as unpublished" };
    } else if (offline) {
      return { csv: null, missing: "not in the cache, and the run is offline" };
    }
    const read = await fetch(tour, year, feed);
    if (read.csv === null) return read;
    if (year < openYear && isSeasonFile(read.csv)) {
      mkdirSync(dir, { recursive: true });
      writeFileSync(path, read.csv);
    }
    return { csv: read.csv, fetched: true };
  };
}

/** A header with every column the parser needs, and at least one row under it. */
const isSeasonFile = (csv: string): boolean => !missingEloColumns(csv).length && /\n./.test(csv);

/** A season file the corpus went without, though it should be there. */
export interface SeasonGap {
  file: string;
  /** The season it is the file of: every rating from that season on is computed without it. */
  year: number;
  reason: string;
}

/** A stretch of the corpus in which nothing was played, both ends a `tourneyDate`. */
export interface CorpusHole {
  from: number;
  to: number;
}

export interface EloCorpus {
  /** Every countable match, in replay order. */
  rows: EloMatchRow[];
  /** Season files read, and the rows in them before scope and de-duplication. */
  files: number;
  parsed: number;
  /** The season files that are missing. A qualifying file from before the tour's first one is not among
   *  them: the feed didn't exist yet, nothing is lost. (Unless no qualifying file was read at all.) */
  gaps: SeasonGap[];
  /** Where whole seasons are missing from `rows`: see `corpusHoles`. */
  holes: CorpusHole[];
  /** The season files that came from upstream and not from the cache. */
  fetched: string[];
  /** Names the exact files replayed: two runs with the same fingerprint read the same bytes. */
  fingerprint: string;
}

/**
 * A tour's corpus up to `maxYear`, with an account of what it is made of. Sorted once here, so that every
 * recompute can go through `computeRatingsAsOfSorted` or the sweep.
 *
 * Nothing degrades in silence: a season that is missing, or whose header lacks a column the parser needs
 * (it would parse to no rows at all), or that is of another edition than the seasons before it, is
 * returned as a gap with its reason, and a silence too long to be tennis resting as a hole.
 *
 * Editions: Sackmann's files name a player by a number, the ATP mirror by the ATP's own code ("CD85").
 * Replayed one after the other, every player of the later file is somebody new at the entrant seed, and
 * the ratings after it are those of the day the editions changed. So such a file is left out.
 */
export async function loadEloCorpus(tour: Tour, maxYear: number, read: SeasonReader = cachedSeasons()): Promise<EloCorpus> {
  const rows: EloMatchRow[] = [];
  const gaps: SeasonGap[] = [];
  /** Qualifying files missing before the first one read: from before the feed began, if it ever does. */
  const beforeQual: SeasonGap[] = [];
  const fetched: string[] = [];
  const hash = createHash("sha256");
  let files = 0;
  let qualSeen = false;
  let numericIds: boolean | undefined;
  for (let year = START_YEAR; year <= maxYear; year++) {
    for (const feed of ["main", "qual"] as const) {
      const file = seasonFileName(tour, year, feed);
      const season = await read(tour, year, feed);
      if (season.csv === null) {
        (feed === "main" || qualSeen ? gaps : beforeQual).push({ file, year, reason: season.missing });
        continue;
      }
      if (season.fetched) fetched.push(file);
      const lacking = missingEloColumns(season.csv);
      if (lacking.length) {
        gaps.push({ file, year, reason: `unreadable, no ${lacking.join(", ")} column` });
        continue;
      }
      const parsed = parseEloMatchesCsv(season.csv);
      if (parsed.length) {
        const numeric = parsed.every((r) => /^\d+$/.test(r.winnerId));
        numericIds ??= numeric;
        if (numeric !== numericIds) {
          gaps.push({ file, year, reason: "of another edition than the seasons before it (its player ids are of another kind)" });
          continue;
        }
      }
      if (feed === "qual") qualSeen = true;
      files++;
      hash.update(`${file}\n`).update(createHash("sha256").update(season.csv).digest());
      rows.push(...parsed);
    }
  }
  // With not one qualifying file, none of them is "from before the feed began": the feed is what is missing.
  if (!qualSeen) gaps.push(...beforeQual);
  const replayed = sortEloRows(dedupeEloRows(rows.filter(keepForEloRow)));
  return {
    rows: replayed,
    files,
    parsed: rows.length,
    gaps,
    holes: corpusHoles(replayed),
    fetched,
    fingerprint: hash.digest("hex").slice(0, 12),
  };
}

/** YYYYMMDD -> integer UTC day number, for gap arithmetic. */
export const dayNumber = (yyyymmdd: number): number =>
  Math.round(Date.UTC(Math.floor(yyyymmdd / 10000), (Math.floor(yyyymmdd / 100) % 100) - 1, yyyymmdd % 100) / 86_400_000);

/** The longest either tour has gone between two matches is an off-season of 44 days, but for the 2020
 *  shutdown. A longer silence is not tennis resting: it is seasons missing from the corpus. */
const MAX_QUIET_DAYS = 60;
/** March to August 2020, when COVID stopped both tours: the one real silence in the history. */
const SHUTDOWN_2020 = { from: 20200301, to: 20200831 };

/**
 * The stretches of a sorted corpus in which nothing was played, because the seasons in between are
 * missing: a cache that stops mid-year with a later season fetched on top of it, or a lost season file.
 * Every rating after a hole is wrong, and not by a little: the whole field seems to come back from a long
 * layoff and the best players are docked for it.
 */
export function corpusHoles(sortedRows: EloMatchRow[]): CorpusHole[] {
  const holes: CorpusHole[] = [];
  for (let i = 1; i < sortedRows.length; i++) {
    const from = sortedRows[i - 1].tourneyDate;
    const to = sortedRows[i].tourneyDate;
    if (to === from || dayNumber(to) - dayNumber(from) <= MAX_QUIET_DAYS) continue;
    if (from >= SHUTDOWN_2020.from && to <= SHUTDOWN_2020.to) continue;
    holes.push({ from, to });
  }
  return holes;
}

/** What a reader of the ratings has to know about a corpus, one line each: the season files that did not
 *  come from the cache, those that are missing, by reason, and the holes. */
export function corpusWarnings(tour: Tour, { gaps, holes, fetched }: Pick<EloCorpus, "gaps" | "holes" | "fetched">): string[] {
  const byReason = new Map<string, string[]>();
  if (fetched.length) byReason.set("came from upstream, not from the cache", fetched);
  for (const gap of gaps) byReason.set(gap.reason, [...(byReason.get(gap.reason) ?? []), gap.file]);
  return [
    ...[...byReason].map(([reason, files]) => {
      const named = files.length > 4 ? `${files.slice(0, 3).join(", ")} … ${files.at(-1)}` : files.join(", ");
      return `${tour} corpus: ${files.length} season file${files.length === 1 ? "" : "s"} ${reason}: ${named}`;
    }),
    ...holes.map(({ from, to }) => `${tour} corpus: nothing between ${from} and ${to}, the seasons in between are missing`),
  ];
}

/** Every countable match of a tour up to `maxYear`, in replay order; what is missing goes to the console. */
export async function loadEloRows(tour: Tour, maxYear: number, read?: SeasonReader): Promise<EloMatchRow[]> {
  const corpus = await loadEloCorpus(tour, maxYear, read);
  for (const warning of corpusWarnings(tour, corpus)) console.warn(warning);
  return corpus.rows;
}

export type EloSurface = "Hard" | "Clay" | "Grass";

export interface EloMatchRow {
  tourneyName: string;
  tourneyDate: number; // YYYYMMDD as a number, e.g. 20160523
  surface: EloSurface | null;
  winnerId: string;
  loserId: string;
  winnerName: string;
  loserName: string;
  round: string;
  level: string; // tourney_level (G grand slam, D Davis/team, F finals, M/A/etc.)
  score?: string; // raw score; used for walkover/retirement scope (omit-safe: treated as "games played")
}

const SURFACES: Record<string, EloSurface> = { Hard: "Hard", Clay: "Clay", Grass: "Grass" };

/** TA began counting RETIREMENTS in the full board at a one-time spring-2025 recompute (retroactive): a board
 *  frozen on/after this date counts RET for the WHOLE history; an earlier board excludes it. Walkovers are never
 *  counted. So RET inclusion is decided by the SNAPSHOT (cutoff) date, not the match date. */
export const RET_ELO_ERA_START = 20250418;
/** Contested but not finished: a retirement, default or abandonment (never a walkover). */
export const isRetirement = ({ score }: { score?: string }): boolean =>
  !!score && /\d/.test(score) && /\b(RET|DEF|ABD)\b/i.test(score);

/**
 * The scope of the corpus the shipped engine replays, reverse-engineered from TA's own boards
 * (docs/yelo-reproduction.md, docs/elo-investigation-findings.md).
 *
 * IN: every row of a season's two files that the two drops below leave. That is every tour-level match
 * (slams, Masters, 250/500, Finals, team ties `D`, and Olympics `O`, which TA's boards appear not to count),
 * the main draw of every Challenger / WTA-125 (level `C`) and of every WTA ITF event of $50K or more, and
 * the QUALIFYING rounds (Q1-Q4) of all of those, whatever the event's level.
 * OUT: a pure WALKOVER (no games played), and sub-$50K ITF, which WTA files tag by prize tier (a numeric
 * tourney_level < 50). ATP Futures are never read: they sit in files of their own. Re-listed rows go in
 * `dedupeEloRows`; retirements stay in, and the replay leaves them out of a board from before
 * `RET_ELO_ERA_START`.
 *
 * This function is shared with the research tools, and it is ALL they share. The season-yElo harness
 * (research/elo/yelo-fit.ts, `yeloScope`) puts a rule of its own on top: it drops a qualifying match unless
 * the event is tour level (ATP G/M/A/F; WTA G/PM/P/I/F/W) or a WTA-125, which takes out ATP Challenger
 * qualifying and WTA ITF qualifying. Production deliberately does NOT apply that rule: those rows (27,564
 * ATP and 11,401 WTA in the season files cached in June 2026) are replayed. The rule was fitted against the
 * win/loss columns of TA's yElo boards, which says what the SEASON board counts; nobody has shown that the
 * career board leaves the same rows out, and taking them out here would move every published rating (#34).
 *
 * `hasGames` is the only walkover discriminator; callers derive it from their own row shape.
 */
export function keepForEloScope(level: string, hasGames: boolean): boolean {
  if (!hasGames) return false; // walkover / no games played (W/O, Walkover, empty)
  const n = /^(\d+)/.exec(level)?.[1];
  if (n && Number(n) < 50) return false; // sub-$50K ITF
  return true;
}

/** Keep a row in the rating replay (scope above). Retirements are kept HERE; the replay era-gates them. */
export function keepForEloRow(r: EloMatchRow): boolean {
  // No score column at all counts as PLAYED; a present-but-gameless score ("W/O", "") is a walkover.
  return keepForEloScope(r.level, r.score === undefined || /\d/.test(r.score));
}

/** Drop exact-duplicate feed rows (Sackmann's WTA qualifying/Challenger feed re-lists every WTA-125 match
 *  twice). Keyed on date|round|winner|loser|score — a pair never legitimately collides on that key. */
export function dedupeEloRows(rows: EloMatchRow[]): EloMatchRow[] {
  const seen = new Set<string>();
  return rows.filter((m) => {
    const k = `${m.tourneyDate}|${m.round}|${m.winnerId}|${m.loserId}|${m.score ?? ""}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** The columns a row can't be replayed without; `surface` and `score` are optional. */
const REQUIRED_COLUMNS = [
  "tourney_name", "tourney_date", "winner_id", "loser_id", "winner_name", "loser_name", "round", "tourney_level",
];

/** The required columns a season file's header lacks. One is enough to make the whole file unreadable. */
export function missingEloColumns(csv: string): string[] {
  const end = csv.search(/\r?\n/);
  const header = (end === -1 ? csv : csv.slice(0, end)).split(",");
  return REQUIRED_COLUMNS.filter((column) => !header.includes(column));
}

/**
 * Parse a Sackmann yearly matches CSV into Elo rows. Header-index lookup; the bare-`,` split is safe
 * for Sackmann's quote-free schema. Rows with an empty winner/loser id or a non-numeric tourney_date
 * are skipped (can't be played into the engine). Unknown/empty surface maps to null (overall-only).
 */
export function parseEloMatchesCsv(csv: string): EloMatchRow[] {
  if (missingEloColumns(csv).length) return [];
  const lines = csv.split(/\r?\n/);
  const header = lines[0]?.split(",") ?? [];
  const col = (n: string): number => header.indexOf(n);
  const iName = col("tourney_name");
  const iSurf = col("surface");
  const iDate = col("tourney_date");
  const iWid = col("winner_id");
  const iLid = col("loser_id");
  const iWname = col("winner_name");
  const iLname = col("loser_name");
  const iRound = col("round");
  const iLevel = col("tourney_level");
  const iScore = col("score");

  const out: EloMatchRow[] = [];
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    const cols = line.split(",");
    const winnerId = cols[iWid] ?? "";
    const loserId = cols[iLid] ?? "";
    if (!winnerId || !loserId) continue;
    const date = Number(cols[iDate]);
    if (!Number.isFinite(date) || !cols[iDate]) continue;
    out.push({
      tourneyName: cols[iName] ?? "",
      tourneyDate: date,
      surface: SURFACES[cols[iSurf] ?? ""] ?? null,
      winnerId,
      loserId,
      winnerName: cols[iWname] ?? "",
      loserName: cols[iLname] ?? "",
      round: cols[iRound] ?? "",
      level: cols[iLevel] ?? "",
      score: iScore === -1 ? undefined : cols[iScore] ?? "",
    });
  }
  return out;
}

/** Chronological rank of a round WITHIN a tournament. Sackmann lists a tournament's matches FINAL-FIRST
 *  (the final has the highest match_num, R128 the lowest), so naive input order processes the final
 *  before its early rounds — letting a champion "beat" opponents still sitting at the entrant seed and
 *  collapsing every unbeaten run to one value. We must replay in PLAY order: qualifying → round-robin →
 *  R128 → … → F. Verified against TA's own boards (reverse-engineering, docs/yelo-reproduction.md): play
 *  order tightened the board-replay residual measurably. Unknown rounds sort at R16 (mid-draw). */
const ROUND_RANK: Record<string, number> = {
  Q1: 1, Q2: 2, Q3: 3, Q4: 4, RR: 5, // qualifying then round-robin group stage (before the knockout)
  R128: 10, R64: 11, R32: 12, R16: 13, QF: 14, SF: 15, BR: 16, F: 17,
};
export const roundRank = (round: string): number => ROUND_RANK[round] ?? 13;

/**
 * Sort rows into the deterministic replay PLAY order: (tourneyDate, round-within-event, original input
 * index). Returns a NEW array (input untouched). Sackmann shares one date across a whole tournament and
 * lists its matches final-first, so we order by round (qualifying→F) before falling back to input index;
 * a shuffled input must still yield byte-identical output.
 */
export function sortEloRows(rows: EloMatchRow[]): EloMatchRow[] {
  return rows
    .map((row, idx) => ({ row, idx }))
    .sort((a, b) => a.row.tourneyDate - b.row.tourneyDate || roundRank(a.row.round) - roundRank(b.row.round) || a.idx - b.idx)
    .map(({ row }) => row);
}

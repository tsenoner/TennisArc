import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Tour } from "../src/model";
import { fullKey as nameKey } from "../src/names";
import { fetchText, HttpError, matchesUrl, qualChallUrls } from "./sources";

// The match corpus the Elo engine replays: read season files, keep what Tennis Abstract (TA) counts, put it
// in play order.

/** Full Sackmann history. Tour-level exists 1968+ (Challengers only 2008+, qualifying 2011+, so the deep
 *  past is tour-level only). The deeper burn-in matures the rating scale; the entrant seeds are fitted for
 *  this start in elo-config.ts. ELO_START_YEAR overrides for experiments. */
const START_YEAR = Number(process.env.ELO_START_YEAR) || 1968;

/** A tour-season is two files: "main" (tour level) and "qual" (qualifying, Challengers, WTA ITF). */
export type SeasonFeed = "main" | "qual";
/** One season file as a reader found it: its text, or the reason there is none. */
export type SeasonRead =
  /** `more`: rows added beside the file, in files of their own (a top-up: see elo-topup.ts). */
  | { csv: string; more?: string[] }
  | { csv: null; missing: string };
export type SeasonReader = (tour: Tour, year: number, feed: SeasonFeed) => Promise<SeasonRead>;

/** The upstream files that make one season file: one for a main draw; none, one or two for the lower level. */
export const seasonUrls = (tour: Tour, year: number, feed: SeasonFeed): string[] =>
  feed === "main" ? [matchesUrl(tour, year)] : qualChallUrls(tour, year);
const NO_UPSTREAM = "no upstream publishes it";

/** Fetch one season file; it is missing when upstream hasn't published it: the current year before
 *  publication, or a qualifying file for a year before coverage. ANY other failure (429/5xx/network) must
 *  propagate: silently dropping a year would truncate the replayed history and shift every rating after it. */
export const fetchSeason: SeasonReader = async (tour, year, feed) => {
  const urls = seasonUrls(tour, year, feed);
  if (!urls.length) return { csv: null, missing: NO_UPSTREAM };
  const parts: string[] = [];
  for (const url of urls) {
    try {
      parts.push(await fetchText(url, `${feed} matches CSV`, `${tour} ${year}`));
    } catch (err) {
      if (!(err instanceof HttpError && err.status === 404)) throw err;
    }
  }
  return parts.length ? { csv: joinCsv(parts) } : { csv: null, missing: "not published upstream (404)" };
};

/** Several CSVs of the same kind as one: the first one's header, and every row under it. A part whose
 *  columns are in another order, or which has more or fewer, is put in the first one's columns by name. */
export function joinCsv(parts: string[]): string {
  const [first, ...rest] = parts.map((part) => part.replace(/^\uFEFF/, "").trimEnd());
  const header = first.split(/\r?\n/, 1)[0].split(",");
  const out = [first];
  for (const part of rest) {
    const [head, ...lines] = part.split(/\r?\n/);
    const cols = head.split(",");
    const same = cols.join() === header.join();
    const at = header.map((name) => cols.indexOf(name));
    for (const line of lines) {
      if (!line) continue;
      const cells = line.split(",");
      out.push(same ? line : at.map((i) => (i === -1 ? "" : cells[i] ?? "")).join(","));
    }
  }
  return `${out.join("\n")}\n`;
}

/** Where the season files are kept between runs: `ingest/.cache/elo` under the working directory, or
 *  ELO_CACHE_DIR. Git-ignored, and NOT disposable: Sackmann's repos went 404 in July 2026, so the WTA
 *  files in it, and the ATP qualifying rows, can't be downloaded again. */
export const eloCacheDir = (): string => resolve(process.cwd(), process.env.ELO_CACHE_DIR || "ingest/.cache/elo");

/** A season file's name in the cache. */
export const seasonFileName = (tour: Tour, year: number, feed: SeasonFeed): string =>
  `${tour}_${feed === "qual" ? "qc_" : ""}${year}.csv`;
/** The file beside a season file that holds the later rows a top-up added to it. */
export const topUpFileName = (seasonFile: string): string => seasonFile.replace(/\.csv$/, ".topup.csv");

export interface SeasonCache {
  dir?: string;
  /** Never ask upstream: a season that isn't in the cache is missing. Default: ELO_OFFLINE=1. */
  offline?: boolean;
  fetch?: SeasonReader;
  /** The season still being played, which is fetched but not kept. Default: this UTC year. */
  openYear?: number;
  /** Season files this reader must not download, because the top-up (elo-topup.ts) keeps them. */
  leftToTopUp?: (tour: Tour, year: number, feed: SeasonFeed) => boolean;
  /** How many season files this reader may still download; it counts down. Past it a season is missing for
   *  this run and fetched by a later one, so an empty cache fills over several runs. `until` (epoch ms)
   *  ends the downloads at a time, whatever is left. Default: no limit. */
  budget?: { left: number; until?: number };
  /** Wait this long before each download. */
  pauseMs?: number;
}

/** Why a season is missing when the download budget is spent; the live path reads it as "still filling". */
export const BUDGET_SPENT = "not downloaded yet: this run's download budget is spent";
/** Why a recent season is missing when only the top-up may fetch it. */
export const LEFT_TO_TOP_UP = "not in the cache, and the recent seasons are left to the top-up";

/**
 * Season files from the cache, and from upstream only for one the cache doesn't hold. The cache is what
 * makes a replay repeatable: upstream is a moving mirror (today's ATP files lack the qualifying rows the
 * published ratings were built from, and the WTA ones are gone), a file on disk is the same on every run.
 *
 * A fetched season is written to the cache once it is over. The one still being played is not, because a
 * file frozen mid-season would hide every later match from all runs to come; it is fetched again each time.
 * Nor is a 404 recorded, since that season may be published tomorrow. An empty file an earlier version of
 * this reader left behind is still read as it was meant: that season was unpublished.
 */
export function cachedSeasons({
  dir = eloCacheDir(),
  offline = process.env.ELO_OFFLINE === "1",
  fetch = fetchSeason,
  openYear = new Date().getUTCFullYear(),
  leftToTopUp = () => false,
  budget,
  pauseMs = 0,
}: SeasonCache = {}): SeasonReader {
  return async (tour, year, feed) => {
    const file = seasonFileName(tour, year, feed);
    const path = resolve(dir, file);
    if (existsSync(path)) {
      const csv = readFileSync(path, "utf8");
      if (!csv) return { csv: null, missing: "recorded in the cache as unpublished" };
      const topUp = resolve(dir, topUpFileName(file));
      return existsSync(topUp) ? { csv, more: [readFileSync(topUp, "utf8")] } : { csv };
    }
    if (offline) return { csv: null, missing: "not in the cache, and the run is offline" };
    if (leftToTopUp(tour, year, feed)) return { csv: null, missing: LEFT_TO_TOP_UP };
    // Nothing to ask for costs nothing: it must not use up the budget of a run, every run.
    if (budget && !seasonUrls(tour, year, feed).length) return { csv: null, missing: NO_UPSTREAM };
    if (budget && (budget.left <= 0 || (budget.until !== undefined && Date.now() >= budget.until))) return { csv: null, missing: BUDGET_SPENT };
    if (budget) budget.left--;
    if (pauseMs) await new Promise((done) => setTimeout(done, pauseMs));
    const read = await fetch(tour, year, feed);
    if (read.csv !== null && year < openYear) {
      mkdirSync(dir, { recursive: true });
      writeFileSync(path, read.csv);
    }
    return read;
  };
}

/** A season file the corpus went without. */
export interface SeasonGap {
  file: string;
  reason: string;
  /** A qualifying file from before the tour's first one: the feed didn't exist yet, nothing is lost. */
  preCoverage: boolean;
}

export interface EloCorpus {
  /** Every countable match, in replay order. */
  rows: EloMatchRow[];
  /** Season files read, and the rows in them before scope and de-duplication. */
  files: number;
  parsed: number;
  gaps: SeasonGap[];
  /** Names the exact files replayed: two runs with the same fingerprint read the same bytes. */
  fingerprint: string;
  /** A second spelling of a player's name (as `fullKey`) to the one the ratings are listed under: see
   *  `bridgeIds`. A snapshot may spell the player either way. */
  aliases?: Map<string, string>;
}

/**
 * A tour's corpus up to `maxYear`, with an account of what it is made of. Sorted once here, so that every
 * recompute can go through `computeRatingsAsOfSorted` or the sweep.
 *
 * Nothing degrades in silence: a season that is missing, or whose header lacks a column the parser needs
 * (it would parse to no rows at all), is returned as a gap with its reason.
 */
export async function loadEloCorpus(tour: Tour, maxYear: number, read: SeasonReader = cachedSeasons()): Promise<EloCorpus> {
  const rows: EloMatchRow[] = [];
  const gaps: SeasonGap[] = [];
  const hash = createHash("sha256");
  let files = 0;
  let qualSeen = false;
  for (let year = START_YEAR; year <= maxYear; year++) {
    for (const feed of ["main", "qual"] as const) {
      const file = seasonFileName(tour, year, feed);
      const season = await read(tour, year, feed);
      const lacking = season.csv === null ? [] : missingEloColumns(season.csv);
      if (season.csv === null || lacking.length) {
        const reason = season.csv === null ? season.missing : `unreadable, no ${lacking.join(", ")} column`;
        gaps.push({ file, reason, preCoverage: season.csv === null && feed === "qual" && !qualSeen });
        continue;
      }
      if (feed === "qual") qualSeen = true;
      files++;
      for (const csv of [season.csv, ...(season.more ?? [])]) {
        hash.update(`${file}\n`).update(createHash("sha256").update(csv).digest());
        rows.push(...parseEloMatchesCsv(csv));
      }
    }
  }
  const bridged = bridgeIds(rows.filter(keepForEloRow));
  return {
    aliases: bridged.aliases,
    rows: sortEloRows(dedupeEloRows(bridged.rows)),
    files,
    parsed: rows.length,
    gaps,
    fingerprint: hash.digest("hex").slice(0, 12),
  };
}

const isSackmannId = (id: string): boolean => /^\d+$/.test(id);

/**
 * One player, one id, across the two id spaces a men's corpus can hold. Sackmann's files name players by
 * his own numbers; TML's men's files use the ATP's codes (`S0AG`). A corpus of cached Sackmann seasons
 * with newer TML rows on top would otherwise split every player in two: a fresh entrant under the ATP
 * code, and the real one going stale. So a row under an ATP code takes the Sackmann number of the player
 * of that name, the one seen last when a name has had several. A name Sackmann never listed keeps the
 * code, and is a new player. A corpus in one id space (all the women's, or a cache filled from TML alone)
 * comes back as it is.
 */
export function bridgeIds(rows: EloMatchRow[]): { rows: EloMatchRow[]; aliases: Map<string, string> } {
  const spelt = new Map<string, string>();
  const sides = (r: EloMatchRow): [string, string][] => [[r.winnerId, r.winnerName], [r.loserId, r.loserName]];
  const known = new Map<string, { id: string; last: number }>();
  // A name is normalized once: a corpus has hundreds of thousands of rows and a few ten thousand names.
  const keys = new Map<string, string>();
  const fullKey = (name: string): string => {
    let key = keys.get(name);
    if (key === undefined) keys.set(name, (key = nameKey(name)));
    return key;
  };
  let foreign = false;
  for (const r of rows) {
    for (const [id, name] of sides(r)) {
      if (!isSackmannId(id)) { foreign = true; continue; }
      const key = fullKey(name);
      const cur = known.get(key);
      if (key && (!cur || r.tourneyDate >= cur.last)) known.set(key, { id, last: r.tourneyDate });
    }
  }
  if (!foreign || !known.size) return { rows, aliases: spelt };

  // The same player spelt two ways: TML drops a second surname or middle name, or turns the name round
  // ("Daniel Merida" for "Daniel Merida Aguilar", "Yunchaokete Bu" for "Bu Yunchaokete"). A name under an
  // ATP code that no Sackmann name equals takes the Sackmann player whose name has all its words, or whose
  // words are all in it, when there is exactly one such player among those seen in the three years before.
  const words = (name: string): string[] =>
    name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().split(/[^a-z]+/).filter(Boolean);
  const firstSeen = new Map<string, number>();
  for (const r of rows) {
    for (const [id, name] of sides(r)) {
      if (!isSackmannId(id) && !known.has(fullKey(name)) && !firstSeen.has(name)) firstSeen.set(name, r.tourneyDate);
    }
  }
  const aliases = new Map<string, string>();
  if (firstSeen.size) {
    const sackmann = new Map<string, { id: string; last: number; words: Set<string>; name: string }>();
    for (const r of rows) {
      for (const [id, name] of sides(r)) {
        if (isSackmannId(id) && !sackmann.has(name)) sackmann.set(name, { ...known.get(fullKey(name))!, words: new Set(words(name)), name });
      }
    }
    for (const [name, first] of firstSeen) {
      const mine = words(name);
      if (mine.length < 2) continue;
      const ids = new Map<string, string>();
      for (const candidate of sackmann.values()) {
        if (candidate.last < first - 30000) continue; // YYYYMMDD: three years
        const [few, many] = mine.length <= candidate.words.size ? [mine, candidate.words] : [[...candidate.words], new Set(mine)];
        if (few.length >= 2 && few.every((w) => many.has(w))) ids.set(candidate.id, candidate.name);
      }
      if (ids.size !== 1) continue;
      const [[id, listedAs]] = ids;
      aliases.set(name, id);
      spelt.set(fullKey(name), fullKey(listedAs));
    }
  }

  const idOf = (id: string, name: string): string =>
    isSackmannId(id) ? id : known.get(fullKey(name))?.id ?? aliases.get(name) ?? id;
  const bridged = rows.map((r) => {
    const winnerId = idOf(r.winnerId, r.winnerName);
    const loserId = idOf(r.loserId, r.loserName);
    return winnerId === r.winnerId && loserId === r.loserId ? r : { ...r, winnerId, loserId };
  });
  return { rows: bridged, aliases: spelt };
}

/** A ratings table that also answers to a player's second spelling, where nobody else has that name. */
export function withAliases<T>(byName: Map<string, T>, aliases: Map<string, string> | undefined): Map<string, T> {
  if (!aliases?.size) return byName;
  const out = new Map(byName);
  for (const [alias, listedAs] of aliases) {
    const rating = byName.get(listedAs);
    if (rating !== undefined && !out.has(alias)) out.set(alias, rating);
  }
  return out;
}

/** One warning per reason a season file is missing that should be there. */
export function corpusWarnings(tour: Tour, { gaps }: Pick<EloCorpus, "gaps">): string[] {
  const byReason = new Map<string, string[]>();
  for (const gap of gaps) {
    if (!gap.preCoverage) byReason.set(gap.reason, [...(byReason.get(gap.reason) ?? []), gap.file]);
  }
  return [...byReason].map(([reason, files]) => {
    const named = files.length > 4 ? `${files.slice(0, 3).join(", ")} … ${files.at(-1)}` : files.join(", ");
    return `${tour} corpus: ${files.length} season file${files.length === 1 ? "" : "s"} ${reason}: ${named}`;
  });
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

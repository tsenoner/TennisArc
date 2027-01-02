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
/** One season file as a reader found it: its text (`fetched` when it came from upstream and not from the
 *  cache; `more`: rows added beside the file, in files of their own, a top-up: see elo-topup.ts), or the
 *  reason there is none. */
export type SeasonRead = { csv: string; fetched?: boolean; more?: string[] } | { csv: null; missing: string };
export type SeasonReader = (tour: Tour, year: number, feed: SeasonFeed) => Promise<SeasonRead>;

/** The upstream files that make one season file: one for a main draw; none, one or two for the lower level. */
export const seasonUrls = (tour: Tour, year: number, feed: SeasonFeed): string[] =>
  feed === "main" ? [matchesUrl(tour, year)] : qualChallUrls(tour, year);
const NO_UPSTREAM = "no upstream publishes it";
const NOT_PUBLISHED = "not published upstream (404)";
/** Where a reader with a budget writes down the lower-level files upstream answered 404 for, and when. */
const UNPUBLISHED_FILE = "unpublished.json";
/** And how long it takes that answer for good before asking again. */
const ASK_AGAIN_MS = 7 * 86_400_000;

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
  return parts.length ? { csv: joinCsv(parts) } : { csv: null, missing: NOT_PUBLISHED };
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
const TOP_UP_SUFFIX = ".topup.csv";
export const topUpFileName = (seasonFile: string): string => seasonFile.replace(/\.csv$/, TOP_UP_SUFFIX);
/** A match listed by two upstreams can be dated up to this far apart: Sackmann dates a whole event by its
 *  Monday, TML's files date each match by its day, and a slam lasts two weeks. */
export const SAME_MATCH_DAYS = 21;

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
  leftToTopUp = () => false,
  budget,
  pauseMs = 0,
}: SeasonCache = {}): SeasonReader {
  const unpublished = (): Record<string, string> => {
    try {
      const listed: unknown = JSON.parse(readFileSync(resolve(dir, UNPUBLISHED_FILE), "utf8"));
      return listed && typeof listed === "object" ? (listed as Record<string, string>) : {};
    } catch {
      return {};
    }
  };
  return async (tour, year, feed) => {
    const file = seasonFileName(tour, year, feed);
    const path = resolve(dir, file);
    if (existsSync(path)) {
      const csv = readFileSync(path, "utf8");
      if (csv) {
        const topUp = resolve(dir, topUpFileName(file));
        return existsSync(topUp) ? { csv, more: [readFileSync(topUp, "utf8")] } : { csv };
      }
      if (offline || year < openYear) return { csv: null, missing: "recorded in the cache as unpublished" };
    } else if (offline) {
      return { csv: null, missing: "not in the cache, and the run is offline" };
    }
    if (leftToTopUp(tour, year, feed)) return { csv: null, missing: LEFT_TO_TOP_UP };
    // Nothing to ask for costs nothing: it must not use up the budget of a run, every run.
    if (budget && !seasonUrls(tour, year, feed).length) return { csv: null, missing: NO_UPSTREAM };
    if (budget && (budget.left <= 0 || (budget.until !== undefined && Date.now() >= budget.until))) return { csv: null, missing: BUDGET_SPENT };
    // A lower-level file of a season long over that upstream did not have last time (the years before the
    // feed began): asking for it again, every run, would spend the budget on the same 404s and the fill
    // would never get past them. The answer is kept for a week, not for good, and never for a tour-level
    // season, which is always published: a 404 there is upstream failing, and must be asked again.
    const closed = budget !== undefined && feed === "qual" && year < openYear - 1;
    if (closed && Date.now() - Date.parse(unpublished()[file] ?? "") < ASK_AGAIN_MS) return { csv: null, missing: NOT_PUBLISHED };
    if (budget) budget.left--;
    if (pauseMs) await new Promise((done) => setTimeout(done, pauseMs));
    const read = await fetch(tour, year, feed);
    if (read.csv === null) {
      if (closed && read.missing === NOT_PUBLISHED) {
        try {
          mkdirSync(dir, { recursive: true });
          writeFileSync(resolve(dir, UNPUBLISHED_FILE), `${JSON.stringify({ ...unpublished(), [file]: new Date().toISOString() }, null, 2)}\n`);
        } catch { /* not written down: it is asked again next run */ }
      }
      return read;
    }
    if (!isSeasonFile(read.csv)) {
      // An upstream that answers with something else than the file is not serving files: a filling cache
      // asks it for nothing more in this run, when it would have asked for dozens.
      if (budget) budget.left = 0;
    } else if (year < openYear) {
      mkdirSync(dir, { recursive: true });
      writeFileSync(path, read.csv);
    }
    return { csv: read.csv, fetched: true };
  };
}

/** A header with every column the parser needs, and at least one row under it. */
const isSeasonFile = (csv: string): boolean => !missingEloColumns(csv).length && /\n./.test(csv);

const isSackmannId = (id: string): boolean => /^\d+$/.test(id);
/** Why a file is left out when its player ids are of another kind than those of the seasons before it. */
export const OTHER_EDITION = "of another edition than the seasons before it (its player ids are of another kind)";
/** The share of a file's players, in ATP codes, that `bridgeIds` must find among the numbered ones for the
 *  file to be replayed on top of them: half, the share of a field `freezeElo` asks a table to know. The real
 *  top-ups join far above it (a few lower-level newcomers stay unjoined); a file that can't be joined is
 *  far below, its players being nobody the seasons before it have met. */
const BRIDGED_SHARE = 0.5;
/** The longest a career may pause for a name to still be the same player, in YYYYMMDD: five years. */
const JOIN_GAP = 50000;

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
  /** A second spelling of a player's name (as `fullKey`) to the one the ratings are listed under: see
   *  `bridgeIds`. A snapshot may spell the player either way. */
  aliases?: Map<string, string>;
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
  /** What was read, in replay order: a season file, or the top-up beside one. `coded`: in ATP codes, on top
   *  of seasons in Sackmann's numbers. */
  let read_: { file: string; year: number; csv: string; parsed: EloMatchRow[]; coded: boolean }[] = [];
  const gaps: SeasonGap[] = [];
  /** Qualifying files missing before the first one read: from before the feed began, if it ever does. */
  const beforeQual: SeasonGap[] = [];
  const fetched: string[] = [];
  const hash = createHash("sha256");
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
      // The season file, then the rows a top-up put beside it. Each is of one edition: numbers, or ATP codes.
      const parts = [season.csv, ...(season.more ?? [])].map((csv, i) => ({
        file: i === 0 ? file : topUpFileName(file), year, csv, parsed: parseEloMatchesCsv(csv), coded: false,
      }));
      for (const part of parts) {
        if (part.parsed.length) {
          const numeric = part.parsed.every((r) => isSackmannId(r.winnerId));
          numericIds ??= numeric;
          if (numeric !== numericIds) {
            // Numbers on top of codes can't be joined: out at once. Codes on top of numbers are judged
            // below, once `bridgeIds` has had the whole corpus to find their players in.
            if (numeric) { gaps.push({ file: part.file, year, reason: OTHER_EDITION }); continue; }
            part.coded = true;
          }
        }
        if (part.file === file && feed === "qual") qualSeen = true;
        read_.push(part);
      }
    }
  }
  // With not one qualifying file, none of them is "from before the feed began": the feed is what is missing.
  if (!qualSeen) gaps.push(...beforeQual);

  let inScope = read_.map((part) => part.parsed.filter(keepForEloRow));
  let bridged = bridgeIds(inScope.flat());
  if (read_.some((part) => part.coded)) {
    // A file in ATP codes stays only if its players were found among the numbered ones: bridged rows are in
    // the order they went in, so each file's are a stretch of them. One that mostly didn't join would be a
    // field of newcomers (see above), and is left out as the file of another edition it is.
    const refused = new Set<number>();
    let at = 0;
    read_.forEach((part, i) => {
      const own = bridged.rows.slice(at, (at += inScope[i].length));
      if (!part.coded || !own.length) return;
      const joined = own.reduce((n, r) => n + Number(isSackmannId(r.winnerId)) + Number(isSackmannId(r.loserId)), 0);
      if (joined >= BRIDGED_SHARE * own.length * 2) return;
      refused.add(i);
      gaps.push({ file: part.file, year: part.year, reason: OTHER_EDITION });
    });
    if (refused.size) {
      read_ = read_.filter((_, i) => !refused.has(i));
      inScope = inScope.filter((_, i) => !refused.has(i));
      bridged = bridgeIds(inScope.flat());
    }
  }
  for (const part of read_) hash.update(`${part.file}\n`).update(createHash("sha256").update(part.csv).digest());
  // A match a top-up added that a season file holds already: the two upstreams date it differently and may
  // spell a player differently, so it is only known for the same once both carry the same ids. Who beat
  // whom in which round is one match when it is at the same event within three weeks (Sackmann dates an
  // event by its Monday, "Heilbronn CH"; TML a match by its day, "Heilbronn"), or within the same week
  // whatever the event is called. The same two in the same round of the next event are another match.
  // The season file's row is the one kept.
  const matchKey = (r: EloMatchRow): string => `${r.winnerId}|${r.loserId}|${r.round}`;
  const eventKey = (r: EloMatchRow): string => r.tourneyName.toLowerCase().replace(/[^a-z]/g, "");
  const sameMatch = (a: { day: number; event: string }, r: EloMatchRow): boolean => {
    const apart = Math.abs(a.day - dayNumber(r.tourneyDate));
    const event = eventKey(r);
    return apart < 7 || (apart <= SAME_MATCH_DAYS && (event.startsWith(a.event) || a.event.startsWith(event)));
  };
  const held = new Map<string, { day: number; event: string }[]>();
  const added: boolean[] = [];
  read_.forEach((part, i) => {
    const topUp = part.file.endsWith(TOP_UP_SUFFIX);
    for (let n = 0; n < inScope[i].length; n++) added.push(topUp);
    if (topUp) return;
    const from = added.length - inScope[i].length;
    for (const r of bridged.rows.slice(from, added.length)) {
      held.set(matchKey(r), [...(held.get(matchKey(r)) ?? []), { day: dayNumber(r.tourneyDate), event: eventKey(r) }]);
    }
  });
  const once = !added.includes(true) ? bridged.rows : bridged.rows.filter((r, n) =>
    !added[n] || !(held.get(matchKey(r)) ?? []).some((a) => sameMatch(a, r)));
  const replayed = sortEloRows(dedupeEloRows(once));
  return {
    aliases: bridged.aliases,
    rows: replayed,
    files: read_.filter((part) => !part.file.endsWith(TOP_UP_SUFFIX)).length,
    parsed: read_.reduce((n, part) => n + part.parsed.length, 0),
    gaps,
    holes: corpusHoles(replayed),
    fetched,
    fingerprint: hash.digest("hex").slice(0, 12),
  };
}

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
  /** The first day each name is seen under an ATP code. */
  const codedFirst = new Map<string, number>();
  // A name is one player only while his career goes on: somebody under an ATP code whose name was last
  // seen under a number more than JOIN_GAP before is a namesake, and a newcomer. (The files replayed carry
  // no birth date to tell the two apart by.)
  const sameByName = (name: string): { id: string; last: number } | undefined => {
    const key = fullKey(name);
    const was = known.get(key);
    return was && (codedFirst.get(key) ?? 0) - was.last <= JOIN_GAP ? was : undefined;
  };
  for (const r of rows) {
    for (const [id, name] of sides(r)) {
      const key = fullKey(name);
      if (!isSackmannId(id)) {
        foreign = true;
        if (r.tourneyDate < (codedFirst.get(key) ?? Infinity)) codedFirst.set(key, r.tourneyDate);
        continue;
      }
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
  /** An initial is no word to know a player by: two of them fit half the tour. */
  const real = (ws: string[]): number => ws.filter((w) => w.length > 1).length;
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
      if (real(mine) < 2) continue;
      const ids = new Map<string, string>();
      for (const candidate of sackmann.values()) {
        if (candidate.last < first - 30000) continue; // YYYYMMDD: three years
        const [few, many] = mine.length <= candidate.words.size ? [mine, candidate.words] : [[...candidate.words], new Set(mine)];
        if (real(few) >= 2 && few.every((w) => many.has(w))) ids.set(candidate.id, candidate.name);
      }
      if (ids.size !== 1) continue;
      const [[id, listedAs]] = ids;
      aliases.set(name, id);
      spelt.set(fullKey(name), fullKey(listedAs));
    }
  }

  const idOf = (id: string, name: string): string =>
    isSackmannId(id) ? id : known.has(fullKey(name)) ? sameByName(name)?.id ?? id : aliases.get(name) ?? id;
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

/** YYYYMMDD -> integer UTC day number, for gap arithmetic. */
export const dayNumber = (yyyymmdd: number): number =>
  Math.round(Date.UTC(Math.floor(yyyymmdd / 10000), (Math.floor(yyyymmdd / 100) % 100) - 1, yyyymmdd % 100) / 86_400_000);

/** The longest either tour has gone between two matches is an off-season of 44 days, but for the 2020
 *  shutdown. A longer silence is not tennis resting: it is seasons missing from the corpus. */
export const MAX_QUIET_DAYS = 60;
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

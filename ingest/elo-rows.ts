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
export type SeasonReader = (tour: Tour, year: number, feed: SeasonFeed) => Promise<string | null>;

/** Fetch one season file, or null when upstream hasn't published it: the current year before publication,
 *  or a qualifying file for a year before coverage. ANY other failure (429/5xx/network) must propagate:
 *  silently dropping a year would truncate the replayed history and shift every rating after it. */
export const fetchSeason: SeasonReader = async (tour, year, feed) => {
  const url = feed === "main" ? matchesUrl(tour, year) : qualChallUrl(tour, year);
  try {
    return await fetchText(url, `${feed} matches CSV`, `${tour} ${year}`);
  } catch (err) {
    if (!(err instanceof HttpError && err.status === 404)) throw err;
    if (feed === "main") console.warn(`${tour} ${year} main: not published (404) — skipping`);
    return null;
  }
};

/** Every countable match of a tour up to `maxYear`, in replay order. Sorted once here so that each
 *  recompute can go through `computeRatingsAsOfSorted`. */
export async function loadEloRows(tour: Tour, maxYear: number, read: SeasonReader = fetchSeason): Promise<EloMatchRow[]> {
  const rows: EloMatchRow[] = [];
  for (let year = START_YEAR; year <= maxYear; year++) {
    for (const feed of ["main", "qual"] as const) {
      const csv = await read(tour, year, feed);
      if (csv) rows.push(...parseEloMatchesCsv(csv));
    }
  }
  return sortEloRows(dedupeEloRows(rows.filter(keepForEloRow)));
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

/** TA's inclusion scope, reverse-engineered from its own boards (docs/yelo-reproduction.md,
 *  docs/elo-investigation-findings.md) and shared with the research tools: drop a pure WALKOVER (no games
 *  played) and sub-$50K ITF, which WTA files tag by prize tier (a numeric tourney_level < 50). `hasGames`
 *  is the only walkover discriminator; callers derive it from their own row shape. */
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

/**
 * Parse a Sackmann yearly matches CSV into Elo rows. Header-index lookup; the bare-`,` split is safe
 * for Sackmann's quote-free schema. Rows with an empty winner/loser id or a non-numeric tourney_date
 * are skipped (can't be played into the engine). Unknown/empty surface maps to null (overall-only).
 */
export function parseEloMatchesCsv(csv: string): EloMatchRow[] {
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
  if ([iName, iDate, iWid, iLid, iWname, iLname, iRound, iLevel].includes(-1)) return [];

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

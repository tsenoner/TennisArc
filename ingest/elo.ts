import { eloProvenance } from "../src/derive/player";
import { isPlaceholderPlayer, type Player, type PlayerElo, type Snapshot, type Tour } from "../src/model";
import { fullKey } from "../src/names";
import { applyHistoricalElo, replayMeta, type ComputedRatings } from "./historical-elo";
import { anyMatchBegun } from "./draw-ready";
import { fetchText } from "./sources";

const ELO_URL: Record<Tour, string> = {
  ATP: "https://tennisabstract.com/reports/atp_elo_ratings.html",
  WTA: "https://tennisabstract.com/reports/wta_elo_ratings.html",
};

export interface EloEntry {
  name: string;
  elo: PlayerElo;
}

const numOrNull = (s: string): number | null => {
  const v = Number.parseFloat(s);
  return Number.isFinite(v) ? v : null;
};

/** The text of every `<td>`, row by row, of a Tennis Abstract report page (header rows have none). */
export function tableRows(html: string): string[][] {
  return (html.match(/<tr[^>]*>[\s\S]*?<\/tr>/g) ?? []).map((row) =>
    [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) =>
      m[1].replace(/<[^>]+>/g, "").replace(/&nbsp;|\u00a0/g, " ").trim()));
}

/** Parse a Tennis Abstract Elo ratings HTML table into a name→ratings map. */
export function parseEloTable(html: string): Map<string, EloEntry> {
  const out = new Map<string, EloEntry>();
  for (const cells of tableRows(html)) {
    if (cells.length < 11) continue;
    const name = cells[1];
    if (!name) continue;
    out.set(fullKey(name), {
      name,
      elo: {
        overall: numOrNull(cells[3]),
        hard: numOrNull(cells[6]),
        clay: numOrNull(cells[8]),
        grass: numOrNull(cells[10]),
      },
    });
  }
  return out;
}

const isRating = (v: number | null): v is number => v != null && Number.isFinite(v);

/** The board's row for a player, by normalized name — when the row carries a rating. One whose rating
 *  didn't parse is no listing: written over a player, it would blank the rating they had. */
function listing(board: Map<string, EloEntry>, p: Player): EloEntry | undefined {
  const entry = board.get(fullKey(p.name));
  return entry && isRating(entry.elo.overall) ? entry : undefined;
}

/**
 * Mutate `players`: attach ELO from `elo` by normalized name. A player the board doesn't list keeps the
 * rating they have: a name that stops matching must not blank a rating that was already published. With
 * `onlyMissing`, a player who has a rating keeps it whatever the board says, and is left out of the
 * counts. Returns match stats for logging/curation.
 */
export function applyElo(
  players: Record<string, Player>,
  elo: Map<string, EloEntry>,
  { onlyMissing = false }: { onlyMissing?: boolean } = {},
): { matched: number; unmatched: string[] } {
  let matched = 0;
  const unmatched: string[] = [];
  for (const p of Object.values(players)) {
    if (onlyMissing && p.elo != null) continue;
    const entry = listing(elo, p);
    if (entry) {
      p.elo = entry.elo;
      matched++;
    } else {
      unmatched.push(p.name);
    }
  }
  return { matched, unmatched };
}

/** Why a parsed board can't be the real weekly board, or null when it looks like one. The page is scraped
 *  with regular expressions, so a layout change shows up as a short table, shifted columns or numbers that
 *  are no ratings — and any of those would otherwise be published as the field's strength, and frozen for
 *  the tournament. The bounds are wide: the real boards list several hundred players between about 1000
 *  and 2400, every one of them rated on every surface.
 *
 *  Each surface column is held to the same test as the overall one, because the lists and the favourites
 *  go by the surface ratings. The overall column alone doesn't tell: the page's layout up to 2024 had it
 *  where it is today, with a blank cell where clay is now read and other numbers under hard and grass. */
export function validateBoard(board: Map<string, EloEntry>): string | null {
  if (board.size < 150) return `only ${board.size} rows (a weekly board has at least 150)`;
  for (const column of ["overall", "hard", "clay", "grass"] as const) {
    const a = column === "overall" ? "an" : "a";
    const rated = [...board.values()].map((e) => e.elo[column]).filter(isRating);
    if (rated.length < 0.8 * board.size) return `only ${rated.length} of ${board.size} rows have ${a} ${column} rating`;
    const off = rated.find((v) => v < 800 || v > 3000);
    if (off !== undefined) return `${a} ${column} rating of ${off} is outside 800–3000`;
    const top = Math.max(...rated);
    if (column === "overall" && (top < 1900 || top > 2800)) return `the top overall rating, ${top}, is outside 1900–2800`;
  }
  return null;
}

/** What the ingest's own replay offers the field: a table of ratings at a cutoff (YYYYMMDD), or why not. */
export type ReplayOffer = { byName: ComputedRatings["byName"]; cutoff: number } | { unusable: string };

export interface FreezeResult {
  /** Ratings copied from the previous snapshot. */
  carried: number;
  /** What became of our own replay, when one was on offer: written over the whole field, used for the
   *  unrated only, already done today, or not usable (then `replayReason` says why, and the ratings are
   *  whatever the rest of this function left). Absent when no replay was asked for. */
  replay?: "applied" | "filled" | "fresh" | "unusable";
  replayReason?: string;
  replayMatched?: number;
  /** What became of the board: never asked for, written over the whole field, used for the unrated only,
   *  or turned down. */
  board: "skipped" | "applied" | "filled" | "rejected";
  /** Why it was skipped or turned down; for the log. */
  reason?: string;
  /** Of the players the board was offered to, how many took a rating from it and how many it doesn't list. */
  matched: number;
  unmatched: number;
}

/**
 * Give a freshly scraped snapshot its ratings. Up to the first ball they are our own replay of the match
 * history (`loadReplay`; Tennis Abstract's weekly board only when there is no usable replay), and they are
 * frozen from then on: a rating computed again mid-tournament would step with no match to explain it. And no refresh may lose a rating that was published — whatever
 * goes wrong with the board, the previous snapshot's ratings stand.
 *
 * In order: every rating and its provenance is carried over from `prior` (so a re-scrape of a past edition
 * keeps what backfill-elo wrote). Outside the edition's own window that is all — the board is today's, and
 * belongs to no other tournament. Inside it, before any match has begun the board is written over the
 * whole field; once one has, only players who still have no rating take one (a late entrant, or a field
 * whose first board arrived late — which is then marked `afterStart`, being no pre-tournament board).
 */
export async function freezeElo(
  snap: Snapshot,
  prior: Snapshot | null,
  { now, inWindow, loadBoard, loadReplay, tried, newRows }: {
    now: Date;
    inWindow: boolean;
    loadBoard: () => Promise<Map<string, EloEntry>>;
    /** Our own replay of the field's ratings, at `cutoff` when given, else at the edition's first day. */
    loadReplay?: (cutoff?: number) => Promise<ReplayOffer>;
    /** Which players a replay as of `asOf` was already asked about and did not know, kept between runs
     *  outside the snapshot. With it, an entrant placed in the draw after the day's replay is rated in the
     *  next run, and a player the table will never list is asked about once. Lost, it costs one replay.
     *  Neither function may throw. */
    tried?: { get: (asOf?: string | null) => string[]; set: (ids: string[], asOf?: string | null) => void };
    /** Has the match history gained rows since the field was last rated? Asked only before the first
     *  match, when the day's replay would otherwise stand. */
    newRows?: () => Promise<boolean>;
  },
): Promise<FreezeResult> {
  let carried = 0;
  if (prior) {
    for (const p of Object.values(snap.players)) {
      const was = prior.players[p.id]?.elo;
      if (was) { p.elo = was; carried++; }
    }
    // Inferred for a snapshot from before `eloMeta`, and written down here because the inference leans on
    // `generatedAt`, which this refresh is about to replace.
    const meta = eloProvenance(prior);
    if (meta) snap.tournament.eloMeta = meta;
  }
  const own: Pick<FreezeResult, "replay" | "replayReason" | "replayMatched"> = {};
  const off = (board: "skipped" | "rejected", reason: string): FreezeResult =>
    ({ carried, board, reason, matched: 0, unmatched: 0, ...own });

  if (!inWindow) return off("skipped", "outside the tournament's window");
  const started = anyMatchBegun(snap);
  const real = Object.values(snap.players).filter((p) => !isPlaceholderPlayer(p));

  // Our own replay comes first. Before the first ball it is written over the whole field, once a day, so
  // the last results before the tournament are in; after it only a player with no rating takes one, from
  // the same table (the cutoff the field was rated at). It is never mixed into a field rated from the
  // board. When it can't be used the rest of this function stands in, exactly as it did before.
  const meta = snap.tournament.eloMeta;
  const today = now.toISOString().slice(0, 10);
  if (loadReplay) {
    const unrated = real.filter((p) => p.elo == null);
    const replayed = meta?.source === "replay";
    // A player nobody has asked the table about yet: an entrant placed in the draw since the last replay.
    // One it was asked about and doesn't list is not asked about again, run after run.
    const asked = tried && new Set(tried.get(meta?.asOf));
    const unasked = unrated.some((p) => !asked?.has(p.id));
    const brought = async (): Promise<boolean> => {
      try { return (await newRows?.()) ?? false; } catch { return false; }
    };
    if (!started && replayed && meta.computed === today && !(asked && unasked) && !(await brought())) {
      own.replay = "fresh";
    } else if (!started || (unasked && (replayed || !meta))) {
      const at = started && replayed && meta.asOf ? Number(meta.asOf.replaceAll("-", "")) : undefined;
      let offer: ReplayOffer;
      try {
        offer = await loadReplay(at);
      } catch (err) {
        offer = { unusable: `the replay failed: ${err instanceof Error ? err.message : String(err)}` };
      }
      if ("unusable" in offer) {
        own.replay = "unusable";
        own.replayReason = offer.unusable;
      } else {
        const pool = started ? Object.fromEntries(unrated.map((p) => [p.id, p])) : snap.players;
        const rated = Object.fromEntries(Object.entries(pool).map(([id, p]) => [id, { ...p }]));
        const { matched } = applyHistoricalElo(rated, offer.byName);
        // Most of a whole field missing from the table means the names no longer join: keep what stands.
        if (!started && matched * 2 < real.length) {
          own.replay = "unusable";
          own.replayReason = `only ${matched} of ${real.length} players are in the replay`;
        } else {
          for (const [id, p] of Object.entries(rated)) if (p.elo != null) snap.players[id].elo = p.elo;
          own.replay = started ? "filled" : "applied";
          own.replayMatched = matched;
          if (!started) snap.tournament.eloMeta = { ...replayMeta(offer.cutoff), computed: today };
          else if (!meta && matched) snap.tournament.eloMeta = replayMeta(offer.cutoff);
          tried?.set(real.filter((p) => p.elo == null).map((p) => p.id), snap.tournament.eloMeta?.asOf);
        }
      }
    }
    if (own.replay && own.replay !== "unusable") return off("skipped", "the ratings are our own replay");
  }

  // A replay is of another day and made another way; the board is never mixed into one.
  if (snap.tournament.eloMeta?.source === "replay") return off("skipped", "the ratings are a replay");
  if (started && real.every((p) => p.elo != null)) return off("skipped", "frozen since the first match");

  let board: Map<string, EloEntry>;
  try {
    board = await loadBoard();
  } catch (err) {
    return off("rejected", `the board could not be read: ${err instanceof Error ? err.message : String(err)}`);
  }
  const invalid = validateBoard(board);
  if (invalid) return off("rejected", invalid);

  // Does this board date the field — is it written over everybody, or the field's first? If most names
  // miss such a board, the page or the name matching has changed, and half a rated field is worse than the
  // one already published.
  const dates = !started || !snap.tournament.eloMeta;
  const listed = real.filter((p) => listing(board, p)).length;
  if (dates && listed * 2 < real.length) return off("rejected", `only ${listed} of ${real.length} players are on the board`);

  const { matched, unmatched } = applyElo(snap.players, board, { onlyMissing: started });
  if (dates && matched) {
    snap.tournament.eloMeta = { source: "ta-board", asOf: now.toISOString().slice(0, 10), ...(started && { afterStart: true as const }) };
  }
  return { carried, board: started ? "filled" : "applied", matched, unmatched: unmatched.length, ...own };
}

/** Fetch + parse the current Tennis Abstract Elo table for a tour (plain HTTPS, no Cloudflare). */
export async function fetchElo(tour: Tour): Promise<Map<string, EloEntry>> {
  return parseEloTable(await fetchText(ELO_URL[tour], "elo", tour));
}

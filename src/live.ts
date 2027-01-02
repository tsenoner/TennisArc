import { isPlaceholderPlayer } from "./model";
import type { CurrentGame, LiveRecord, Match, SetScore, Snapshot, Tour } from "./model";
import { tryFetch } from "./api";
import { flashNameMatch, parseFlashName, parseFullName } from "./names";
import { bestOfForTour, isTiebreak, setsToWin } from "./points";

/** Fetch the same-origin live overlay for a view. Null on any failure (dev server has no function,
 *  network error, non-JSON, or an answer that names an `upstream` failure) → the caller applies no
 *  overlay, and counts the miss (controllers/data.ts). Always same-origin (the Vercel
 *  function is co-deployed) — NOT VITE_DATA_BASE_URL, which points at the data branch. `no-store`
 *  because live scores must bypass the browser HTTP cache (the function's own s-maxage coalesces upstream). */
export async function fetchLive(tour: Tour, slam: string): Promise<LiveRecord[] | null> {
  const url = `/api/live?tour=${tour.toLowerCase()}&slam=${encodeURIComponent(slam)}`;
  const data = await tryFetch<{ matches: LiveRecord[]; upstream?: unknown }>(url, (d) => Array.isArray(d?.matches), "no-store");
  // `upstream` is the function saying its own source failed (a status, or "error"): the empty list beside
  // it is not "nothing in play", and joining it would wipe the scores on screen. It counts as no answer.
  return data && data.upstream == null ? data.matches : null;
}

/** The selected live match's current-game points, from the same-origin /api/pbp proxy.
 *  Null on any failure or when there is no current game ({} body) — the caller keeps
 *  showing its last value and retries on the next tick. `no-store` for the same reason
 *  as fetchLive: the function's own s-maxage does the coalescing. */
export async function fetchPbp(mid: string): Promise<CurrentGame | null> {
  return tryFetch<CurrentGame>(
    `/api/pbp?mid=${encodeURIComponent(mid)}`,
    (d) => typeof d?.home === "string" && typeof d?.away === "string",
    "no-store",
  );
}

/** A feed record that is in play or over (stage 2/3) and was NOT joined onto the draw. */
export interface UnjoinedRecord {
  id: string;
  stage: 2 | 3;
  home: string;
  away: string;
  /** `unknown-player`: a side answers to nobody in the draw. `no-pairing`: both sides are in the
   *  draw but no match that could be this one holds the two (a snapshot older than the round,
   *  typically). `ambiguous`: more than one match, or both orientations of one, fit — joined to none. */
  reason: "unknown-player" | "no-pairing" | "ambiguous";
}

export interface LiveJoin {
  patch: Record<string, Partial<Match>>; // matchId → live overlay
  unjoined: UnjoinedRecord[];
}

/**
 * Join Flashscore live records onto snapshot matches. A match is two players, so the join is made on
 * the PAIR: each side of a record is graded against every player of the draw (flashNameMatch — it
 * tolerates two initials, compound surnames, particles, and a player known by a later given name),
 * a name stands for the players at its BEST grade, and a record lands on the match whose two players
 * answer to its two names. Where several matches fit, or one match fits both ways round, the record
 * is joined to NOTHING and reported `ambiguous` — a live score on the wrong arc is worse than a stale
 * one. Namesakes are settled by who is across the net, or not at all.
 *
 * The snapshot can be a round behind the feed, so the match a record belongs to may not be paired
 * yet. Two rules keep such a record off another match: a weaker reading of a name never stands in
 * for a better one (the player it really names is in the draw, just not across that net yet), and
 * a match in play never lands on one the snapshot has already decided.
 *
 * Returns the patch (matchId → Partial<Match>) for LIVE (stage 2) and stage-3 records, the latter
 * splitting into FINISHED and — where the record is flagged `interrupted` — SUSPENDED (paused
 * mid-play and held over: partial score, no result), plus every stage-2/3 record that found no
 * match, with why. Orientation (which Flashscore side is p1) is resolved per record. Winner is set
 * on a FINISHED match ONLY when a side reached the sets-to-win threshold (ATP best-of-5 → 3, WTA
 * best-of-3 → 2); otherwise it is left to the snapshot (the retirement/walkover shape). A suspended
 * record never awards one, and carries its RESUME slot (Flashscore AD) onto the match when that
 * slot is still ahead. `nowSec` is the wall-clock reference for that one guard.
 */
export function joinLive(
  snap: Snapshot, records: LiveRecord[], nowSec = Math.floor(Date.now() / 1000),
): LiveJoin {
  const names = Object.values(snap.players).filter((p) => !isPlaceholderPlayer(p))
    .map((p) => [p.id, parseFullName(p.name)] as const);
  /** The players a Flashscore name could be: everyone at its best grade. A player is in the feed
   *  once per round played, so a name is graded against the draw once. */
  const read = new Map<string, Set<string>>();
  const candidates = (raw: string): Set<string> => {
    let out = read.get(raw);
    if (out) return out;
    read.set(raw, out = new Set());
    const flash = parseFlashName(raw);
    let top = 0;
    if (flash) for (const [id, full] of names) {
      const g = flashNameMatch(flash, full);
      if (g > top) { top = g; out.clear(); }
      if (g && g === top) out.add(id);
    }
    return out;
  };
  const pairs = Object.values(snap.matches).filter((m) => m.p1 && m.p2);

  const toWin = setsToWin(bestOfForTour(snap.tour));
  const out: Record<string, Partial<Match>> = {};
  const unjoined: UnjoinedRecord[] = [];
  for (const r of records) {
    if (r.stage !== 2 && r.stage !== 3) continue;
    const miss = (reason: UnjoinedRecord["reason"]): void => {
      unjoined.push({ id: r.id, stage: r.stage as 2 | 3, home: r.home, away: r.away, reason });
    };
    const H = candidates(r.home), A = candidates(r.away);
    if (!H.size || !A.size) { miss("unknown-player"); continue; }

    const fits: Array<{ m: Match; homeIsP1: boolean }> = [];
    for (const m of pairs) {
      if (r.stage === 2 && m.winner != null) continue; // decided: whatever is in play, it is not this
      if (H.has(m.p1!) && A.has(m.p2!)) fits.push({ m, homeIsP1: true });
      if (H.has(m.p2!) && A.has(m.p1!)) fits.push({ m, homeIsP1: false });
    }
    if (fits.length !== 1) { miss(fits.length ? "ambiguous" : "no-pairing"); continue; }
    const { m, homeIsP1 } = fits[0];

    const score: SetScore[] = r.sets.map(([h, a]) => (homeIsP1 ? { p1: h, p2: a } : { p1: a, p2: h }));
    // `interrupted` (see LiveRecord) is a match paused mid-play and held over: a partial score, no
    // result, so it overlays as SUSPENDED — never as a winnerless "finished" that blanks the arc.
    // Guarded on the snapshot not having DECIDED the match already — same invariant enrich.ts holds
    // ("a match with a decided winner is never suspended"), so a stale interrupted record cannot drag
    // a settled match back into the in-progress tier (amber arc, "N in progress", provisional totals)
    // and pair a ✓ winner with a partial score. Decide the status once here; the winner block below
    // reads it back rather than re-deriving.
    const status: Match["status"] =
      r.stage === 2 ? "live" : r.interrupted && m.winner == null ? "suspended" : "finished";
    const patch: Partial<Match> = { status, score: score.length ? score : null };
    if (status === "suspended" && r.resumesAt != null && r.resumesAt > nowSec) {
      // The resume slot rides on the record that reported the stoppage (see LiveRecord.resumesAt),
      // which is the only source for it on a match SofaScore itself calls suspended — the ingest
      // stamps scheduledStart for UPCOMING matches only, so that snapshot arrives with no slot.
      // FUTURE-ONLY, deliberately: a resume time is by definition ahead, so this can only ever add
      // a slot or replace a stale one — never overwrite a good SofaScore stamp with a past value.
      patch.scheduledStart = r.resumesAt;
      patch.scheduledPrecise = true; // a published order-of-play slot, not a nominal round-day default
    }
    if (r.stage === 2) {
      patch.flash = { id: r.id, homeIsP1 };
      // Tiebreak (last set reads e.g. 6-6, or the rare 12-12+): CX (r.srv) rotates every two
      // points, far faster than the overlay poll, so each tick would produce a differing patch and
      // defeat samePatch. Omit `serving` instead, which leaves the match card without a serve dot.
      const last = r.sets[r.sets.length - 1];
      const inTb = last != null && isTiebreak(last[0], last[1]);
      if (r.srv && !inTb) {
        patch.serving = (r.srv === 1) === homeIsP1 ? "p1" : "p2";
      }
    }
    if (status === "finished") {
      const [p1Won, p2Won] = homeIsP1 ? r.setsWon : [r.setsWon[1], r.setsWon[0]];
      if (p1Won >= toWin) patch.winner = "p1";
      else if (p2Won >= toWin) patch.winner = "p2";
      // else: leave winner to the snapshot (retirement/walkover)
    }
    out[m.id] = patch;
  }
  return { patch: out, unjoined };
}

/** Order-insensitive equality of two live-patch maps. Flashscore can reorder matches between polls
 *  with no score change; JSON.stringify would read that as different and trigger a redraw that wipes
 *  panel scroll / focus. Compare by sorted match id + per-match value (joinLive builds each
 *  Partial<Match> with a fixed key order, so JSON.stringify of a value is stable for its content). */
export function samePatch(a: Record<string, Partial<Match>>, b: Record<string, Partial<Match>>): boolean {
  const ka = Object.keys(a).sort(), kb = Object.keys(b).sort();
  if (ka.length !== kb.length) return false;
  return ka.every((k, i) => k === kb[i] && JSON.stringify(a[k]) === JSON.stringify(b[k]));
}

/** A new snapshot with `patch` merged over its matches; the original is never mutated. Returns the
 *  same object (no clone) when there is nothing to apply. */
export function applyLivePatch(snap: Snapshot, patch: Record<string, Partial<Match>> | undefined): Snapshot {
  if (!patch || Object.keys(patch).length === 0) return snap;
  const matches: Record<string, Match> = {};
  for (const [id, m] of Object.entries(snap.matches)) matches[id] = patch[id] ? { ...m, ...patch[id] } : m;
  return { ...snap, matches };
}

// Tournament-wide tallies folded from the match list: court time, seeds, nations, who is out.
import type { Match, Player, Snapshot } from "../model";
import { isInProgress, isPlaceholderPlayer, isPlayed, loserId, winnerId } from "../model";
import { eloFavourite, nationOf, surfaceElo, surname } from "./player";

export interface PlayerTime {
  sec: number;
  provisional: boolean;
  complete: boolean;          // every counted match had a duration — totals are comparable
}

/** Whether a match's on-court time should be counted, and whether it's provisional. */
export function countsTime(m: Match): { count: boolean; provisional: boolean } {
  // A finished match's time is measured — UNLESS its duration is a locally-healed suspension estimate
  // (durationProvisional), which ranks with a `*` until Sackmann's exact minutes backfill it.
  if (isPlayed(m.status)) return { count: true, provisional: m.durationProvisional };
  if (isInProgress(m.status)) return { count: true, provisional: true };
  return { count: false, provisional: false }; // walkover / bye / scheduled / notstarted
}

/** Every drawn player's deepest round index; winning a match counts as reaching the next round. */
function roundsReached(s: Snapshot): Map<string, number> {
  const out = new Map<string, number>();
  for (const m of Object.values(s.matches)) {
    for (const side of ["p1", "p2"] as const) {
      const pid = m[side];
      if (!pid) continue;
      const reached = winnerId(m) === pid ? m.roundIndex + 1 : m.roundIndex;
      if (reached > (out.get(pid) ?? -1)) out.set(pid, reached);
    }
  }
  return out;
}

/** Cumulative time-on-court per player across the tournament. */
export function timeOnCourt(s: Snapshot): Map<string, PlayerTime> {
  const out = new Map<string, PlayerTime>();
  for (const m of Object.values(s.matches)) {
    const { count, provisional } = countsTime(m);
    for (const side of ["p1", "p2"] as const) {
      const pid = m[side];
      if (!pid) continue;
      let v = out.get(pid);
      if (!v) out.set(pid, v = { sec: 0, provisional: false, complete: true });
      if (count && m.durationSec != null) {
        v.sec += m.durationSec;
        if (provisional) v.provisional = true;
      } else if (count && provisional) {
        // An in-progress (live/suspended) match whose current on-court time is still unknown — resumed
        // after an overnight suspension, or paused mid-play. Its time simply isn't counted yet, so flag
        // the running total provisional (the `*`) rather than dropping the player off the board — and
        // with them the prior rounds they HAVE completed — for the whole time the match hangs.
        v.provisional = true;
      } else if (count) {
        v.complete = false; // a FINISHED match with unknown duration — the total genuinely undercounts
      }
    }
  }
  return out;
}

export interface CumulativeTime {
  /** Cumulative on-court seconds a player had accrued *through* the given round index (inclusive). */
  through(playerId: string, round: number): number;
  /** On-court seconds of the ONE match a player played in the given round; 0 where there was none, or none
   *  with a time (a walkover, a match not played yet, a duration the sources don't have). */
  inRound(playerId: string, round: number): number;
  /** Whether the time through that round leans on a figure that isn't final: a match still in play, or a
   *  duration that is an estimate (countsTime's `provisional`). */
  provisional(playerId: string, round: number): boolean;
  /** Whether the time through that round is short of the truth: a match played by then has no duration on
   *  record, so the sum undercounts (what PlayerTime's `complete` says of the whole tournament). */
  partial(playerId: string, round: number): boolean;
  max: number; // largest end-of-tournament total, for the colour domain
}

/**
 * Running cumulative on-court time per player, by round — for the Time lens, where each ring shows
 * the time a player had spent *so far* by the time they reached that round (R128 arc = their first
 * match; deeper arcs add each subsequent match), rather than one flat per-player total.
 */
export function cumulativeOnCourt(s: Snapshot): CumulativeTime {
  const numRounds = s.rounds.length;
  const perRound = new Map<string, number[]>(); // playerId → seconds of the match played in each round
  const prefix = new Map<string, number[]>();   // playerId → the same, summed up to and including each round
  // playerId → the first round whose match makes every later sum provisional, or short
  const provisionalFrom = new Map<string, number>(), partialFrom = new Map<string, number>();
  const ensure = (pid: string): number[] => {
    let a = perRound.get(pid);
    if (!a) { a = new Array(Math.max(1, numRounds)).fill(0); perRound.set(pid, a); }
    return a;
  };
  const from = (first: Map<string, number>, pid: string, round: number): void => {
    if (round < (first.get(pid) ?? Infinity)) first.set(pid, round);
  };
  for (const m of Object.values(s.matches)) {
    const { count, provisional } = countsTime(m);
    if (!count) continue;
    if (m.roundIndex < 0 || m.roundIndex >= numRounds) continue;
    for (const side of ["p1", "p2"] as const) {
      const pid = m[side];
      if (!pid) continue;
      if (m.durationSec != null) ensure(pid)[m.roundIndex] += m.durationSec; // ≤ 1 match per player per round
      // the same three cases timeOnCourt tells apart, kept per round
      if (provisional) from(provisionalFrom, pid, m.roundIndex);
      else if (m.durationSec == null) from(partialFrom, pid, m.roundIndex);
    }
  }
  let max = 1;
  for (const [pid, rounds] of perRound) {
    const arr = rounds.slice();
    for (let r = 1; r < arr.length; r++) arr[r] += arr[r - 1]; // prefix sum
    prefix.set(pid, arr);
    if (arr[arr.length - 1] > max) max = arr[arr.length - 1];
  }
  // a ring past the last round (the centre, which the champion holds) reads as the final
  const at = (arr: number[] | undefined, round: number): number =>
    arr ? arr[Math.max(0, Math.min(round, arr.length - 1))] : 0;
  return {
    through: (pid, round) => at(prefix.get(pid), round),
    inRound: (pid, round) => at(perRound.get(pid), round),
    provisional: (pid, round) => (provisionalFrom.get(pid) ?? Infinity) <= round,
    partial: (pid, round) => (partialFrom.get(pid) ?? Infinity) <= round,
    max,
  };
}

export interface LeaderRow {
  playerId: string;
  name: string;
  short: string;          // the family name, for a line the whole name doesn't fit
  country: string;
  sec: number;
  provisional: boolean;
}

/** Players who lost a decided (finished/retired/walkover) match. A bye has no loser. */
export function eliminatedSet(s: Snapshot): Set<string> {
  const out = new Set<string>();
  for (const m of Object.values(s.matches)) {
    const loser = loserId(m);
    if (loser) out.add(loser);
  }
  return out;
}

export type SeedSort = "seed" | "elo";
/** What the Court time lens shows: each player's time summed so far, or the length of each single match. */
export type TimeMode = "total" | "match";

export interface SeedRow {
  rank: number;           // the badge number: seed# (seed sort) or ELO position 1..32 (elo sort)
  seed: number | null;    // tournament seed (null = unseeded; only reachable under the elo sort)
  playerId: string; name: string; short: string;
  elo: number | null;     // surface ELO for the slam surface
  roundReached: number;   // deepest round index reached (winner → roundIndex + 1)
  alive: boolean;         // still in the draw
  upset: boolean;         // went out to a lower surface-ELO opponent
}
/** `top` is how many the Elo sort lists (eloTop): what its headings say. Absent = a Grand Slam's 32. */
export interface SeedProgress { mode: SeedSort; total: number; remaining: number; rows: SeedRow[]; top?: number; }

/** How many of a draw the Elo sort lists and lights: as many as the draw seeded, so the two sorts compare like
 *  with like. 32 on a full sheet of 128; on a smaller one the seeds it has (8 of 32, 16 of 64), or a quarter
 *  of its lines where nobody is seeded. */
export const eloTop = (s: Pick<Snapshot, "tournament" | "players">): number => {
  const lines = s.tournament.drawSize;
  if (!(lines < 128)) return 32;
  const seeds = Object.values(s.players).filter((p) => p.seed != null).length;
  return Math.min(32, seeds || Math.max(1, Math.round(lines / 4)));
};

/** Players ranked by surface ELO, strongest first → pid → 1-based rank. Only players with an ELO, and of
 *  those only the first `top` where one is given: the list and the wheel cut at the same place (eloTop). */
export function eloRank(s: Snapshot, top = Infinity): Map<string, number> {
  const surface = s.tournament.surface;
  const ranked = Object.values(s.players)
    .map((p) => ({ id: p.id, e: surfaceElo(p, surface) }))
    .filter((x): x is { id: string; e: number } => x.e != null)
    .sort((a, b) => b.e - a.e || a.id.localeCompare(b.id)); // id tie-break → deterministic across snapshots
  return new Map(ranked.slice(0, top).map((x, i) => [x.id, i + 1]));
}

/**
 * The draw's strongest 32 (of a smaller sheet, as many as it seeds: eloTop) and how far each got — by tournament seed, or by surface ELO.
 * "seed" sort lists the seeds in seed order; "elo" sort lists the top 32 by surface ELO
 * (which can include unseeded players), strongest first — the same set the wheel lights up.
 * `upset` flags a player beaten by a lower surface-ELO opponent, so the fall is shown
 * without naming the giant-killer.
 */
export function seedProgress(s: Snapshot, sort: SeedSort = "seed"): SeedProgress {
  const out = eliminatedSet(s);
  const surface = s.tournament.surface;
  const reached = roundsReached(s);
  const upsetLosers = new Set<string>();
  for (const m of Object.values(s.matches)) {
    const winner = s.players[winnerId(m) ?? ""], loser = s.players[loserId(m) ?? ""];
    if (!winner || !loser) continue;
    if (eloFavourite(winner, loser, surface)?.side === "p2") upsetLosers.add(loser.id); // the loser was
  }

  let pool: Player[];
  let badge: (p: Player) => number;
  const top = eloTop(s);
  if (sort === "elo") {
    const rank = eloRank(s, top);
    pool = Object.values(s.players)
      .filter((p) => rank.has(p.id))
      .sort((a, b) => rank.get(a.id)! - rank.get(b.id)!);
    badge = (p) => rank.get(p.id)!;
  } else {
    pool = Object.values(s.players).filter((p) => p.seed != null).sort((a, b) => a.seed! - b.seed!);
    badge = (p) => p.seed!;
  }

  const rows: SeedRow[] = pool.map((p) => ({
    rank: badge(p), seed: p.seed ?? null,
    playerId: p.id, name: p.name, short: surname(p), elo: surfaceElo(p, surface),
    roundReached: reached.get(p.id) ?? 0, alive: !out.has(p.id), upset: upsetLosers.has(p.id),
  }));
  return { mode: sort, total: rows.length, remaining: rows.filter((r) => r.alive).length, rows, top };
}

export interface NationPlayer { id: string; name: string; short: string; roundReached: number; alive: boolean; }
export interface NationRow { country: string; entrants: number; stillIn: number; players: NationPlayer[]; }

/** Per-country breakdown: entrants, players still in, and each player's furthest round. */
export function countryBreakdown(s: Snapshot): NationRow[] {
  const out = eliminatedSet(s);
  const reached = roundsReached(s);
  // SofaScore seeds the players map with synthetic future-slot "teams" (R16P1, Qf1, …) for the
  // still-undecided later-round slots; they aren't real people. Drop those outright. A real draw
  // entrant always leaves a fingerprint — a first-round (round-0) slot, or a country / seed /
  // ranking — even when the source data drops their first-round block (older snapshots can list a
  // real player only from round 1 on, e.g. Federer at 2014 Roland Garros); keep anyone with such a
  // fingerprint. Together this avoids a phantom "—" nation for the unresolved bracket while never
  // dropping a real entrant, including placeholders that a malformed payload embedded into a
  // round-0 slot (e.g. the R64Pn teams in the 2023 Australian Open snapshot).
  const firstRound = new Set(
    Object.values(s.matches).filter((m) => m.roundIndex === 0).flatMap((m) => [m.p1, m.p2]),
  );
  const isEntrant = (p: Player) =>
    !isPlaceholderPlayer(p) && (firstRound.has(p.id) || !!p.country || p.seed != null || p.ranking != null);
  const byCountry = new Map<string, NationRow>();
  for (const p of Object.values(s.players)) {
    if (!isEntrant(p)) continue; // skip synthetic future-slot placeholders (not draw entrants)
    const c = nationOf(p.country);
    let row = byCountry.get(c);
    if (!row) { row = { country: c, entrants: 0, stillIn: 0, players: [] }; byCountry.set(c, row); }
    const alive = !out.has(p.id);
    row.entrants++;
    if (alive) row.stillIn++;
    row.players.push({ id: p.id, name: p.name, short: surname(p), roundReached: reached.get(p.id) ?? 0, alive });
  }
  for (const row of byCountry.values()) row.players.sort((a, b) => b.roundReached - a.roundReached);
  return [...byCountry.values()].sort(
    (a, b) => b.stillIn - a.stillIn || b.entrants - a.entrants || a.country.localeCompare(b.country),
  );
}

/** Players ranked by cumulative time on court (descending); zero-time and partially-covered
 *  players excluded — an undercounted total ranked among complete ones is a lie, not a stat. */
export function timeLeaderboard(s: Snapshot, time: Map<string, PlayerTime>, limit = 10): LeaderRow[] {
  return [...time.entries()]
    .filter(([, v]) => v.sec > 0 && v.complete)
    .map(([id, v]) => {
      const p = s.players[id];
      return {
        playerId: id,
        name: p?.name ?? id,
        short: p ? surname(p) : id,
        country: p?.country ?? "",
        sec: v.sec,
        provisional: v.provisional,
      };
    })
    .sort((a, b) => b.sec - a.sec)
    .slice(0, limit);
}

export interface LongMatchRow {
  matchId: string;
  roundIndex: number;
  /** The two family names, in the draw's order (player 1, player 2). */
  names: [string, string];
  sec: number;
  provisional: boolean;
}

/** The draw's longest matches, longest first: every match played (to its end or to a retirement) whose
 *  duration is on record. A walkover has no time, a match in play has no final one, and a match the sources
 *  didn't time can't be placed, so none of those is listed. */
export function longestMatches(s: Snapshot, limit = 10): LongMatchRow[] {
  const name = (id: string | null): string => {
    const p = s.players[id ?? ""];
    return p ? surname(p) : id ?? "";
  };
  return Object.values(s.matches)
    .filter((m) => isPlayed(m.status) && m.durationSec != null && m.durationSec > 0)
    .sort((a, b) => b.durationSec! - a.durationSec! || b.roundIndex - a.roundIndex || a.slot - b.slot)
    .slice(0, limit)
    .map((m) => ({
      matchId: m.id, roundIndex: m.roundIndex, names: [name(m.p1), name(m.p2)],
      sec: m.durationSec!, provisional: m.durationProvisional,
    }));
}

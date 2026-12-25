// One match, explained: the score, the ratings' favourite, and what stood out — for the match card.
import {
  isInProgress, isPlayed, otherSide, setTiebreak, setWinner, winnerId,
  type Match, type MatchStatus, type Player, type SetScore, type Side, type Snapshot,
} from "../model";
import { eloFavourite } from "./player";
import { scheduledInfo, type ScheduledInfo } from "./schedule";

/** A score read from one side: "6-4 6-7(5) 7-5". The bracketed number is the tiebreak loser's points. */
export const scoreLine = (score: SetScore[] | null, side: Side): string =>
  (score ?? []).map((set, i, all) => {
    const loser = setTiebreak(all, i)?.loser;
    return `${set[side]}-${set[otherSide(side)]}${loser != null ? `(${loser})` : ""}`;
  }).join(" ");

/** One match from one player's side: whom they met, and how it went (`won` is null while undecided). */
export interface MatchSide { rival: Player | undefined; won: boolean | null; score: string; slot: ScheduledInfo | null; }
/** With no player the score reads from player 1's side and there is no rival to name. */
export function fromSide(s: Snapshot, m: Match, playerId: string | null, nowSec: number): MatchSide {
  const me: Side = playerId && m.p2 === playerId ? "p2" : "p1";
  return {
    rival: playerId ? s.players[m[otherSide(me)] ?? ""] : undefined,
    won: winnerId(m) === null ? null : m.winner === me,
    score: scoreLine(m.score, me),
    slot: scheduledInfo(m, nowSec, s.tournament.slam),
  };
}

export interface InsightSide {
  id: string | null; name: string; country: string;
  seed: number | null;
}

export interface MatchInsight {
  roundName: string; surface: string;
  status: MatchStatus; winner: Side | null;
  score: SetScore[] | null; durationSec: number | null; durationProvisional: boolean;
  p1: InsightSide; p2: InsightSide;
  /** See eloFavourite. */
  favourite: { side: Side; pct: number } | null;
  upset: boolean; badges: string[];
  aces: [number, number] | null; doubleFaults: [number, number] | null;
  scheduled: ScheduledInfo | null;
  /** Present only while the match is live AND the Flashscore overlay joined it: the card then shows
   *  the current-game slot (filled by the point-by-point tick) and marks who serves. */
  live: { serving?: Side } | null;
}

function insightSide(s: Snapshot, pid: string | null): InsightSide {
  const p = pid ? s.players[pid] : null;
  return {
    id: p ? pid : null, name: p?.name ?? "To be decided", country: p?.country ?? "",
    seed: p?.seed ?? null,
  };
}

/** Derive a rich, narrative match insight (the ratings' favourite, what stood out) for one match.
 *  `nowSec` is deliberately required: the one-wall-clock-capture-per-draw() invariant is enforced
 *  by the signature, not by caller discipline — a defaulted Date.now() here would let a second,
 *  drifting clock sneak into a render pass unnoticed. */
export function matchInsight(s: Snapshot, m: Match, nowSec: number): MatchInsight {
  const surface = s.tournament.surface;
  const badges: string[] = [];
  const favourite = eloFavourite(s.players[m.p1 ?? ""], s.players[m.p2 ?? ""], surface);
  const upset = !!(m.winner && favourite && m.winner !== favourite.side);
  if (m.winner && m.score?.length) {
    const took = m.score.map(setWinner); // a set cut short is nobody's
    if (took[0] === otherSide(m.winner)) badges.push("From a set down");
    if (took.every((side) => side === m.winner)) badges.push("Straight sets");
    const tb = m.score.filter((_, i, all) => setTiebreak(all, i)).length;
    if (tb) badges.push(`${tb} tiebreak${tb > 1 ? "s" : ""}`);
  }
  // Marathon/Quick describe a measured final duration — skip them while the value is provisional (a live
  // elapsed, or a suspension-healed estimate), so an estimate can't mint "Marathon" until it's confirmed.
  if (m.durationSec != null && !m.durationProvisional) {
    if (m.durationSec >= 10800) badges.push("Marathon");
    else if (m.status === "finished" && m.durationSec < 5400) badges.push("Quick");
  }
  // A completed match that spanned a stoppage: surface the persisted flag so its duration (a per-set
  // estimate until Sackmann's minutes land) reads in context rather than as a bare number.
  if (m.wasSuspended && isPlayed(m.status)) badges.push("Suspended");

  return {
    roundName: s.rounds[m.roundIndex]?.name ?? "", surface,
    // a decided winner beats a status that lags behind it (the rule isUndecidedInPlay states)
    status: m.winner && isInProgress(m.status) ? "finished" : m.status, winner: m.winner, score: m.score,
    durationSec: m.durationSec, durationProvisional: m.durationProvisional,
    p1: insightSide(s, m.p1), p2: insightSide(s, m.p2), favourite, upset, badges,
    aces: m.stats?.aces ?? null, doubleFaults: m.stats?.doubleFaults ?? null,
    scheduled: scheduledInfo(m, nowSec, s.tournament.slam),
    live: m.status === "live" && !m.winner && m.flash != null ? { serving: m.serving } : null,
  };
}

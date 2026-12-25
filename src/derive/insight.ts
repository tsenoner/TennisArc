// One match, explained: the score, the ratings' favourite, and what stood out — for the match card.
import { isPlayed, setTiebreak, type MatchStatus, type SetScore, type Snapshot } from "../model";
import { surfaceElo, winProbability } from "./player";
import { scheduledInfo, type ScheduledInfo } from "./schedule";

/** A score read from one side: "6-4 6-7(5) 7-5". The bracketed number is the tiebreak loser's points. */
export const scoreLine = (score: SetScore[] | null, side: "p1" | "p2"): string =>
  (score ?? []).map((s) => {
    const [mine, theirs] = side === "p1" ? [s.p1, s.p2] : [s.p2, s.p1];
    const loser = setTiebreak(s)?.loser;
    return `${mine}-${theirs}${loser != null ? `(${loser})` : ""}`;
  }).join(" ");

export interface InsightSide {
  id: string | null; name: string; country: string;
  seed: number | null; elo: number | null;
}

export interface MatchInsight {
  roundName: string; surface: string;
  status: MatchStatus; winner: "p1" | "p2" | null;
  score: SetScore[] | null; durationSec: number | null; durationProvisional: boolean;
  p1: InsightSide; p2: InsightSide;
  /** Who the surface Elo ratings expected to win, and how strongly; null when either is unrated. */
  favourite: { side: "p1" | "p2"; pct: number } | null;
  upset: boolean; badges: string[];
  aces: [number, number] | null; doubleFaults: [number, number] | null;
  scheduled: ScheduledInfo | null;
  /** Present only while the match is live AND the Flashscore overlay joined it: the card then shows
   *  the current-game slot (filled by the point-by-point tick) and marks who serves. */
  live: { serving?: "p1" | "p2" } | null;
}

function insightSide(s: Snapshot, pid: string | null): InsightSide {
  const p = pid ? s.players[pid] : null;
  return {
    id: p ? pid : null, name: p?.name ?? "To be decided", country: p?.country ?? "",
    seed: p?.seed ?? null, elo: p ? surfaceElo(p, s.tournament.surface) : null,
  };
}

/** Derive a rich, narrative match insight (the ratings' favourite, what stood out) for one match.
 *  `nowSec` is deliberately required: the one-wall-clock-capture-per-draw() invariant is enforced
 *  by the signature, not by caller discipline — a defaulted Date.now() here would let a second,
 *  drifting clock sneak into a render pass unnoticed. */
export function matchInsight(s: Snapshot, matchId: string, nowSec: number): MatchInsight | null {
  const m = s.matches[matchId];
  if (!m) return null;
  const surface = s.tournament.surface;
  const p1 = insightSide(s, m.p1), p2 = insightSide(s, m.p2);
  const badges: string[] = [];
  let favourite: MatchInsight["favourite"] = null;
  if (p1.elo != null && p2.elo != null) {
    const side = p1.elo >= p2.elo ? "p1" : "p2";
    const [fav, oth] = side === "p1" ? [p1.elo, p2.elo] : [p2.elo, p1.elo];
    favourite = { side, pct: Math.round(winProbability(fav, oth) * 100) };
  }
  const upset = !!(m.winner && favourite && m.winner !== favourite.side);
  if (m.winner && m.score && m.score.length) {
    const won = (set: SetScore) => (m.winner === "p1" ? set.p1 > set.p2 : set.p2 > set.p1);
    if (!won(m.score[0])) badges.push("From a set down");
    if (m.score.every(won)) badges.push("Straight sets");
    const tb = m.score.filter(setTiebreak).length;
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
    status: m.status, winner: m.winner, score: m.score,
    durationSec: m.durationSec, durationProvisional: m.durationProvisional,
    p1, p2, favourite, upset, badges,
    aces: m.stats?.aces ?? null, doubleFaults: m.stats?.doubleFaults ?? null,
    scheduled: scheduledInfo(m, nowSec, s.tournament.slam),
    live: m.status === "live" && m.flash != null ? { serving: m.serving } : null,
  };
}

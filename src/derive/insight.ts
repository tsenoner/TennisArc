// One match, explained: badges, ELO context and per-player path for the strip and detail tier.
import type { MatchStatus, SetScore, Snapshot } from "../model";
import { birthFacts, surfaceElo, winProbability, type BirthFacts } from "./player";
import { scheduledInfo, type ScheduledInfo } from "./schedule";
import type { PlayerTime } from "./standings";

export interface InsightSide extends BirthFacts {
  name: string; country: string;
  seed: number | null; ranking: number | null;
  elo: number | null; roundReached: number;
}

export interface MatchInsight {
  roundName: string; surface: string;
  status: MatchStatus; winner: "p1" | "p2" | null;
  score: SetScore[] | null; durationSec: number | null; durationProvisional: boolean;
  p1: InsightSide; p2: InsightSide;
  badges: string[]; upset: boolean; eloLine: string;
  aces: [number, number] | null; doubleFaults: [number, number] | null;
  scheduled: ScheduledInfo | null;
  /** Present only while the match is live AND the Flashscore overlay joined it: the strip then shows
   *  the current-game slot (filled by the point-by-point tick) and marks who serves. */
  live: { serving?: "p1" | "p2" } | null;
}

function insightSide(s: Snapshot, pid: string | null, surface: string, time: Map<string, PlayerTime>, ref: string): InsightSide {
  const p = pid ? s.players[pid] : null;
  const t = pid ? time.get(pid) : undefined;
  return {
    name: p?.name ?? "TBD", country: p?.country ?? "",
    seed: p?.seed ?? null, ranking: p?.ranking ?? null,
    elo: p ? surfaceElo(p, surface) : null,
    roundReached: t?.roundReached ?? 0,
    ...birthFacts(p?.birthdate ?? null, ref),
  };
}

/** Derive a rich, narrative match insight (badges, ELO context, per-player path) for one match.
 *  `nowSec` is deliberately required: the one-wall-clock-capture-per-draw() invariant is enforced
 *  by the signature, not by caller discipline — a defaulted Date.now() here would let a second,
 *  drifting clock sneak into a render pass unnoticed. */
export function matchInsight(
  s: Snapshot, matchId: string, time: Map<string, PlayerTime>, nowSec: number,
): MatchInsight | null {
  const m = s.matches[matchId];
  if (!m) return null;
  const surface = s.tournament.surface;
  const ref = s.generatedAt ?? new Date().toISOString(); // ages/birthdays reference only — never gates scheduled display
  const p1 = insightSide(s, m.p1, surface, time, ref);
  const p2 = insightSide(s, m.p2, surface, time, ref);
  const badges: string[] = [];
  let upset = false;
  let eloLine = "";

  const e1 = p1.elo, e2 = p2.elo; // locals so the null check narrows through the fav/oth indirection
  if (e1 != null && e2 != null) {
    // ONE favourite decision — side, name and numbers all destructure from the same branch,
    // so a future tiebreak change can't desync the label from the pct/diff it carries.
    const [favSide, fav, favElo, othElo] = e1 >= e2
      ? (["p1", p1, e1, e2] as const)
      : (["p2", p2, e2, e1] as const);
    const pct = Math.round(winProbability(favElo, othElo) * 100);
    const diff = Math.round(favElo - othElo);
    eloLine = `${surface}-ELO favoured ${fav.name} ${pct}% (+${diff})`;
    if (m.winner && m.winner !== favSide) { upset = true; badges.push("Upset"); }
  }
  if (m.winner && m.score && m.score.length) {
    const won = (set: SetScore) => (m.winner === "p1" ? set.p1 > set.p2 : set.p2 > set.p1);
    if (!won(m.score[0])) badges.push("From a set down");
    if (m.score.every(won)) badges.push("Straight sets");
    const tb = m.score.filter((set) => set.tb != null).length;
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
  if (m.wasSuspended && (m.status === "finished" || m.status === "retired")) badges.push("Suspended");

  return {
    roundName: s.rounds[m.roundIndex]?.name ?? "", surface,
    status: m.status, winner: m.winner, score: m.score,
    durationSec: m.durationSec, durationProvisional: m.durationProvisional,
    p1, p2, badges, upset, eloLine,
    aces: m.stats?.aces ?? null, doubleFaults: m.stats?.doubleFaults ?? null,
    scheduled: scheduledInfo(m, nowSec, s.tournament.slam),
    live: m.status === "live" && m.flash != null ? { serving: m.serving } : null,
  };
}

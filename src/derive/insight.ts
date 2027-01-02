// One match, explained: the score, the ratings' favourite, and what stood out — for the match card.
import {
  isBye, isInProgress, isPlayed, isUpcoming, otherSide, setTiebreak, setWinner, winnerId,
  type EntryType, type Match, type MatchStatus, type Player, type SetScore, type Side, type Snapshot,
} from "../model";
import { eloFavourite, surname } from "./player";
import { scheduledInfo, type ScheduledInfo } from "./schedule";
import type { CumulativeTime } from "./standings";

/** A score read from one side: "6-4 6-7(5) 7-5". The bracketed number is the tiebreak loser's points. */
export const scoreLine = (score: SetScore[] | null, side: Side): string =>
  (score ?? []).map((set, i, all) => {
    const loser = setTiebreak(all, i)?.loser;
    return `${set[side]}-${set[otherSide(side)]}${loser != null ? `(${loser})` : ""}`;
  }).join(" ");

/** What a feed writes where it has nobody to name: a bracket code ("R64P3", "QF2", "WSF1") or a stand-in word. */
const STAND_IN_NAME = /^(?:w?(?:r\d+p\d+|[qs]f\d+|f\d+)|qualifier|lucky loser|bye|tb[adc]|to be (?:decided|determined|announced|confirmed))$/i;

/** The person in a slot, or null while there is none: an empty slot, an id the draw doesn't know, or a
 *  stand-in. A stand-in has such a name AND nothing else that makes a player (country, seed, ranking,
 *  rating), so a real person is never dropped for their name. Every place that prints a name asks here. */
export function knownPlayer(s: Snapshot, id: string | null | undefined): Player | null {
  const p = id ? s.players[id] : undefined;
  if (!p) return null;
  const standIn = STAND_IN_NAME.test(p.name.trim()) && p.country === "" && p.seed == null && p.ranking == null && p.elo == null;
  return standIn ? null : p;
}

/** What a slot reads when nothing is known about who will fill it. */
export const OPEN_SLOT = "To be decided";
/** What the empty side of a bye reads: nobody will fill it. */
export const BYE_SLOT = "Bye";

/** The match whose winner comes into `side` of `m`. A match's feeders are the matches that name it as their
 *  next, in slot order: the first feeds player 1, the second player 2. (A lone feeder goes by its slot.) */
function feeder(s: Snapshot, m: Match, side: Side): Match | undefined {
  const into = Object.values(s.matches).filter((f) => f.nextMatchId === m.id).sort((a, b) => a.slot - b.slot);
  return into.length === 2 ? into[side === "p1" ? 0 : 1] : into.find((f) => (f.slot % 2 === 0) === (side === "p1"));
}

/** What to call a slot nobody holds yet: where its player comes from, as far as that is known. "Winner of
 *  Zverev v Fritz", "Winner of Zverev v to be decided", or only "To be decided". The match card and a
 *  player's road both read it here, so they say the same. */
export function openSlotName(s: Snapshot, m: Match, side: Side): string {
  if (isBye(m)) return BYE_SLOT;
  const from = feeder(s, m, side);
  const names = [from?.p1, from?.p2].map((id) => knownPlayer(s, id)).filter((p) => p !== null).map((p) => surname(p));
  return names.length ? `Winner of ${names[0]} v ${names[1] ?? "to be decided"}` : OPEN_SLOT;
}

/** One match from one player's side: whom they met, and how it went (`won` is null while undecided). */
export interface MatchSide { rival: Player | undefined; won: boolean | null; score: string; slot: ScheduledInfo | null; }
/** With no player the score reads from player 1's side and there is no rival to name. */
export function fromSide(s: Snapshot, m: Match, playerId: string | null, nowSec: number): MatchSide {
  const me: Side = playerId && m.p2 === playerId ? "p2" : "p1";
  return {
    rival: (playerId && knownPlayer(s, m[otherSide(me)])) || undefined,
    // a bye is nobody's win: it is not undecided either, so ask isBye before reading `won` as a result
    won: winnerId(m) === null || isBye(m) ? null : m.winner === me,
    score: scoreLine(m.score, me),
    slot: scheduledInfo(m, nowSec, s.tournament.slam),
  };
}

/** One side of the card. `id` is null while nobody holds the slot; `name` then says where its player
 *  comes from (openSlotName), never a stand-in's code. */
export interface InsightSide {
  id: string | null; name: string; country: string;
  seed: number | null; entry: EntryType;
  /** The family name alone, for where the whole name has no room; the same as `name` for an open slot. */
  short: string;
}

/** One player's time on court around a match; `provisional` as countsTime has it. */
export interface CourtTime { sec: number; provisional: boolean; }

export interface MatchInsight {
  roundName: string; surface: string;
  status: MatchStatus; winner: Side | null;
  score: SetScore[] | null; durationSec: number | null; durationProvisional: boolean;
  /** How long each set took, one figure per set of `score`, or null where that isn't known for every set
   *  (or a stoppage may sit inside one: then a set's clock says more than its play). */
  setSec: number[] | null;
  /** Each side's time on court in the whole draw, up to this match: through it once it is in play or
   *  over, and before it (`before`) while it is still to come. A side is null when it has none to show:
   *  nobody in the slot, no time yet, or a sum that would undercount. Null when neither side has one. */
  courtTime: { before: boolean; p1: CourtTime | null; p2: CourtTime | null } | null;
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

function insightSide(s: Snapshot, m: Match, side: Side): InsightSide {
  const p = knownPlayer(s, m[side]);
  if (p) return { id: m[side], name: p.name, short: surname(p), country: p.country, seed: p.seed, entry: p.entry };
  const name = openSlotName(s, m, side);
  return { id: null, name, short: name, country: "", seed: null, entry: null };
}

/** The sets' times, for a match that was played and has one for every set on the board: see
 *  MatchInsight.setSec. (A walkover has no sets, whatever the feed sent along.) */
function setTimes(m: Match, status: MatchStatus): number[] | null {
  const sets = isPlayed(status) ? m.score?.length ?? 0 : 0;
  return sets > 0 && m.setSec?.length === sets && !m.wasSuspended ? m.setSec : null;
}

/** See MatchInsight.courtTime. */
function courtTimes(m: Match, status: MatchStatus, cum: CumulativeTime): MatchInsight["courtTime"] {
  const before = isUpcoming(status);
  const round = before ? m.roundIndex - 1 : m.roundIndex;
  const of = (id: string | null): CourtTime | null => {
    // before the first round nobody has played; a sum with a match missing from it is left unsaid
    if (!id || round < 0 || cum.partial(id, round)) return null;
    const sec = cum.through(id, round);
    return sec > 0 ? { sec, provisional: cum.provisional(id, round) } : null;
  };
  const p1 = of(m.p1), p2 = of(m.p2);
  return p1 || p2 ? { before, p1, p2 } : null;
}

/** Derive a rich, narrative match insight (the ratings' favourite, what stood out) for one match.
 *  `nowSec` is deliberately required: the one-wall-clock-capture-per-draw() invariant is enforced
 *  by the signature, not by caller discipline — a defaulted Date.now() here would let a second,
 *  drifting clock sneak into a render pass unnoticed. `cum` is the draw's court-time table
 *  (cumulativeOnCourt), made once by the caller; without it the insight has no court time to give. */
export function matchInsight(s: Snapshot, m: Match, nowSec: number, cum?: CumulativeTime): MatchInsight {
  // Nobody won a bye and nothing was played in it, whatever a feed wrote beside it: read as such, it has
  // no favourite (one player), no badge (no sets, no time) and no court time (countsTime leaves it out).
  if (isBye(m)) m = { ...m, winner: null, score: null, durationSec: null };
  const surface = s.tournament.surface;
  const badges: string[] = [];
  const favourite = eloFavourite(s.players[m.p1 ?? ""], s.players[m.p2 ?? ""], surface);
  // a decided winner beats a status that lags behind it (the rule isUndecidedInPlay states)
  const status: MatchStatus = m.winner && isInProgress(m.status) ? "finished" : m.status;
  // Only a match played to its end says anything about how it was won: a retirement or a walkover is no
  // upset, no comeback and no straight-sets win, whatever the sets read when it stopped.
  const playedOut = status === "finished";
  const upset = !!(playedOut && m.winner && favourite && m.winner !== favourite.side);
  if (m.winner && m.score?.length) {
    const took = m.score.map(setWinner); // a set cut short is nobody's
    if (playedOut && took[0] === otherSide(m.winner)) badges.push("From a set down");
    if (playedOut && took.every((side) => side === m.winner)) badges.push("Straight sets");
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
    status, winner: m.winner, score: m.score,
    durationSec: m.durationSec, durationProvisional: m.durationProvisional,
    setSec: setTimes(m, status), courtTime: cum ? courtTimes(m, status, cum) : null,
    p1: insightSide(s, m, "p1"), p2: insightSide(s, m, "p2"), favourite, upset, badges,
    aces: m.stats?.aces ?? null, doubleFaults: m.stats?.doubleFaults ?? null,
    scheduled: scheduledInfo(m, nowSec, s.tournament.slam),
    live: m.status === "live" && !m.winner && m.flash != null ? { serving: m.serving } : null,
  };
}

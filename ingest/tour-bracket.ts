import { roundNames, type Match, type MatchStatus, type Player, type Round, type SetScore, type Side, type Snapshot } from "../src/model";
import { MAX_SANE_SEC } from "./durations";
import { isRetirement } from "./elo-rows";
import { iocToIso3 } from "./ioc";
import { KNOCKOUT_ROUNDS, type TourEvent, type TourRow, type TourSide } from "./tour-rows";

// One event's result rows → a Snapshot.
//
// The files list results, not draw positions: `match_num` is a running number inside a round (in one
// 32-draw, second-round match 17 was between the winners of first-round matches 9 and 1). So the bracket is
// rebuilt from the chain of results — the final's two players, the match each won the round before, and so
// on down — which makes who met whom in every round exact. What it cannot give is the order of the lines
// on the sheet, so that is a reconstruction (`drawOrder: "rebuilt"`): seeds go where the rules put them.
//
// The chain starts at the final, so an event that is still being played cannot be built: nothing says
// which two quarter-finals feed a semi-final until it has been played.

/** Why an event's rows give no draw. `in-progress`: no final yet. `broken`: the chain of results has a hole
 *  that is not a first-round bye. */
export class BracketError extends Error {
  constructor(readonly kind: "in-progress" | "broken", message: string) { super(message); }
}

type Anchor = "top" | "bottom";

/** A match of the rebuilt tree. A first-round node holds its row (two players) or a bye (one); every other
 *  node holds its row and the two nodes its players came out of. */
interface Node {
  row: TourRow | null;
  out: TourSide;               // who came out of it
  kids: [Node, Node] | null;
  best: number;                // the best (lowest) seed anywhere below, Infinity when there is none
  anchor: Anchor;
}

const iso = (d: number): string => `${String(d).slice(0, 4)}-${String(d).slice(4, 6)}-${String(d).slice(6, 8)}`;
const addDays = (isoDay: string, days: number): string =>
  new Date(Date.parse(`${isoDay}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** A score string as sets, from the side of `winner`: the files write it from the winner's side
 *  ("6-4 3-6 7-6(5)"), and a tiebreak's bracket holds the points of whoever LOST that set. The winner of a
 *  tiebreak is given the points the rules imply (7, or two more than the loser past 6-all). A match
 *  tiebreak ("[10-7]") is written as a set whose games are its points. Words (RET, W/O, DEF) are skipped. */
export function parseScore(score: string, winner: Side): SetScore[] | null {
  const sets: SetScore[] = [];
  for (const token of score.trim().split(/\s+/)) {
    const m = /^(\d+)-(\d+)(?:\((\d+)\))?$/.exec(token) ?? /^\[(\d+)-(\d+)\]$/.exec(token);
    if (!m) continue;
    const w = Number(m[1]), l = Number(m[2]);
    let tbW: number | undefined, tbL: number | undefined;
    if (m[3] !== undefined) {
      const lost = Number(m[3]), won = Math.max(7, lost + 2);
      [tbW, tbL] = w > l ? [won, lost] : [lost, won];
    }
    const [p1, p2, tb, tb2] = winner === "p1" ? [w, l, tbW, tbL] : [l, w, tbL, tbW];
    sets.push({ p1, p2, ...(tb !== undefined && { tb }), ...(tb2 !== undefined && { tb2 }) });
  }
  return sets.length ? sets : null;
}

/** How a row ended: no games at all is a walkover, games and a word (RET, DEF, ABD) a retirement. */
const statusOf = (score: string): MatchStatus =>
  !/\d/.test(score) ? "walkover" : isRetirement({ score }) ? "retired" : "finished";

/** `a` before `b`: the better seed first, then something stable where neither subtree holds a seed — the
 *  name of whoever came out of it. Plain code-unit order, never a locale's: the order must be the same on
 *  every machine that builds the file. */
function better(a: Node, b: Node): boolean {
  if (a.best !== b.best) return a.best < b.best;
  if (a.out.name !== b.out.name) return a.out.name < b.out.name;
  return a.out.id <= b.out.id;
}

/**
 * Put every node's two children in sheet order.
 *
 * At the root, the half holding the best seed is first with anchor top, the other second with anchor
 * bottom. A half splits into quarters that both keep the half's anchor: under top the quarter with the
 * better best-seed comes first, under bottom it comes last. Below quarters, the child with the better
 * best-seed sits on the anchor side and keeps the anchor, and its sibling takes the opposite one.
 *
 * That is how a draw is seeded: 1 on the first line and 2 on the last, 3-4 on top of the second quarter
 * and at the bottom of the third, 5-8 at the far end of each quarter from its top seed, and so on down.
 * Which of 3 and 4 (or of 5-8) got which of those lines was a drawing of lots, and so was every unseeded
 * line, so those are placed but not recovered.
 */
function arrange(node: Node, anchor: Anchor, level: number): void {
  node.anchor = anchor;
  if (!node.kids) return;
  const [x, y] = node.kids;
  const [hi, lo] = better(x, y) ? [x, y] : [y, x];
  const order: [Node, Anchor][] =
    level === 0 ? [[hi, "top"], [lo, "bottom"]]
    : level === 1 ? (anchor === "top" ? [[hi, "top"], [lo, "top"]] : [[lo, "bottom"], [hi, "bottom"]])
    : (anchor === "top" ? [[hi, "top"], [lo, "bottom"]] : [[lo, "top"], [hi, "bottom"]]);
  node.kids = [order[0][0], order[1][0]];
  for (const [kid, a] of order) arrange(kid, a, level + 1);
}

export interface BuiltBracket {
  snapshot: Snapshot;
  /** What the rows did not say cleanly: rows that belong to no place in the draw, and the like. */
  notes: string[];
}

/**
 * Build one event's Snapshot from its rows. Pure: `generatedAt` is left empty for the writer to stamp.
 *
 * The sheet is the power of two the first round played implies: a draw of 28 whose first round is R32 sits
 * on 32 lines. A player whose first match is in the second round gets a first-round `bye`. A hole anywhere
 * else throws, since a draw with a missing branch would be invented, not rebuilt.
 */
export function buildBracket(ev: TourEvent): BuiltBracket {
  const notes: string[] = [];
  const idx = (r: TourRow): number => KNOCKOUT_ROUNDS.indexOf(r.round);
  const seen = new Set<string>();
  const rows = ev.rows.filter((r) => {
    const key = `${r.round}|${r.winner.id}|${r.loser.id}`;
    if (idx(r) < 0 || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const lastIdx = KNOCKOUT_ROUNDS.length - 1;
  const finals = rows.filter((r) => idx(r) === lastIdx);
  if (!finals.length) throw new BracketError("in-progress", "the final has not been played");
  if (finals.length > 1) throw new BracketError("broken", `${finals.length} finals`);

  const firstIdx = Math.min(...rows.map(idx));
  const nRounds = lastIdx - firstIdx + 1;
  // The match each player won in each round, keyed by round then winner.
  const wins: Map<string, TourRow>[] = Array.from({ length: nRounds }, () => new Map());
  for (const r of rows) {
    const won = wins[idx(r) - firstIdx];
    if (!won.has(r.winner.id)) won.set(r.winner.id, r);
  }

  // Seed and entry are per player, not per row: take the first row that says.
  const seedOf = new Map<string, number>();
  for (const r of rows) for (const s of [r.winner, r.loser]) if (s.seed !== null && !seedOf.has(s.id)) seedOf.set(s.id, s.seed);
  const seed = (s: TourSide): number => seedOf.get(s.id) ?? Infinity;

  const used = new Set<TourRow>();
  const build = (row: TourRow, round: number): Node => {
    used.add(row);
    if (round === 0) return { row, out: row.winner, kids: null, best: Math.min(seed(row.winner), seed(row.loser)), anchor: "top" };
    const feeder = (p: TourSide): Node => {
      const won = wins[round - 1].get(p.id);
      if (won) return build(won, round - 1);
      if (round - 1 === 0) return { row: null, out: p, kids: null, best: seed(p), anchor: "top" };
      throw new BracketError("broken",
        `${p.name} is in ${KNOCKOUT_ROUNDS[firstIdx + round]} with no win in ${KNOCKOUT_ROUNDS[firstIdx + round - 1]}`);
    };
    const kids: [Node, Node] = [feeder(row.winner), feeder(row.loser)];
    return { row, out: row.winner, kids, best: Math.min(kids[0].best, kids[1].best), anchor: "top" };
  };
  const root = build(finals[0], nRounds - 1);
  arrange(root, "top", 0);
  const stray = rows.length - used.size;
  if (stray) notes.push(`${stray} row(s) lead nowhere in the draw and were left out`);

  const players: Record<string, Player> = {};
  const enter = (s: TourSide): string => {
    const p = (players[s.id] ??= {
      id: s.id, name: s.name, country: iocToIso3(s.ioc), seed: seedOf.get(s.id) ?? null, entry: null,
      ranking: null, sofaSlug: null, elo: null, birthdate: null,
    });
    if (p.entry === null && p.seed === null) p.entry = s.entry;
    if (p.ranking === null) p.ranking = s.rank;
    return s.id;
  };

  const matches: Record<string, Match>[] = Array.from({ length: nRounds }, () => ({}));
  const tail = { durationProvisional: false, sofaEventId: null, sofaCustomId: null } as const;
  const place = (node: Node, round: number, slot: number): void => {
    const id = `${round}-${slot}`;
    const nextMatchId = round < nRounds - 1 ? `${round + 1}-${Math.floor(slot / 2)}` : null;
    const { row } = node;
    if (node.kids) {
      place(node.kids[0], round - 1, slot * 2);
      place(node.kids[1], round - 1, slot * 2 + 1);
    }
    if (!row) {
      matches[round][id] = {
        id, roundIndex: round, slot, nextMatchId, p1: enter(node.out), p2: null, status: "bye", winner: "p1",
        score: null, live: null, durationSec: null, ...tail, stats: null,
      };
      return;
    }
    // Who is on the upper line: above the first round, whoever came out of the upper child; in it, the
    // better seed on the anchor's side.
    let upper: TourSide;
    if (node.kids) upper = node.kids[0].out.id === row.winner.id ? row.winner : row.loser;
    else {
      const winnerFirst = seed(row.winner) !== seed(row.loser) ? seed(row.winner) < seed(row.loser) : row.winner.name <= row.loser.name;
      const [hi, lo] = winnerFirst ? [row.winner, row.loser] : [row.loser, row.winner];
      upper = node.anchor === "top" ? hi : lo;
    }
    const lower = upper === row.winner ? row.loser : row.winner;
    const winner: Side = upper === row.winner ? "p1" : "p2";
    const status = statusOf(row.score);
    const played = status !== "walkover";
    const sec = played && row.minutes !== null ? Math.round(row.minutes * 60) : null;
    const orient = (v: [number, number] | null): [number, number] | null => (v && winner === "p2" ? [v[1], v[0]] : v);
    const aces = played ? orient(row.aces) : null, doubleFaults = played ? orient(row.doubleFaults) : null;
    matches[round][id] = {
      id, roundIndex: round, slot, nextMatchId, p1: enter(upper), p2: enter(lower), status, winner,
      score: played ? parseScore(row.score, winner) : null, live: null,
      durationSec: sec !== null && sec <= MAX_SANE_SEC ? sec : null, ...tail,
      stats: aces || doubleFaults ? { ...(aces && { aces }), ...(doubleFaults && { doubleFaults }) } : null,
    };
  };
  place(root, nRounds - 1, 0);

  const all: Record<string, Match> = {};
  const rounds: Round[] = [];
  matches.forEach((round, index) => {
    const ids = Object.keys(round).sort((a, b) => Number(a.split("-")[1]) - Number(b.split("-")[1]));
    for (const id of ids) all[id] = round[id];
    rounds.push({ index, name: "", size: ids.length * 2, matchIds: ids });
  });

  // Dates from the rows that made the draw (a stray row can carry another event's week). Where a file
  // dates every row with the event's first day, the last day is that plus the length the draw implies:
  // six more days for a week-long event, eleven for the 96-player events played over twelve.
  const days = [...used].map((r) => r.date);
  const start = iso(Math.min(...days));
  const end = Math.max(...days) > Math.min(...days) ? iso(Math.max(...days)) : addDays(start, nRounds >= 7 ? 11 : 6);
  const first = finals[0];
  const fives = [...used].filter((r) => r.bestOf === 5).length;
  const bestOf: 3 | 5 = fives * 2 > used.size ? 5 : 3;

  const snapshot: Snapshot = {
    schemaVersion: 2, generatedAt: "", tour: ev.tour,
    tournament: {
      slam: ev.slug, name: ev.name, year: ev.year, surface: first.surface,
      sofaUniqueTournamentId: 0, sofaSeasonId: 0, drawSize: 2 ** nRounds,
      tier: ev.tier, bestOf, start, end, ...(first.indoor !== null && { indoor: first.indoor }), drawOrder: "rebuilt",
    },
    players, matches: all, rounds: roundNames(rounds),
  };
  return { snapshot, notes };
}

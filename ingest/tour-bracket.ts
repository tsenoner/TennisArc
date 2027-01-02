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
//
// A player whose first result is in the second round had a first-round bye — or the file has lost a row.
// The two look the same from here, so a bye is claimed only for as many players as the draw had byes
// (`byesOf`); anyone past that number is shown as what the rows do say: through the first round, opponent
// and score unknown.

/** Why an event's rows give no draw. `in-progress`: no final yet. `broken`: the chain of results has a hole
 *  that is not in the first round, the first round has more holes than can be explained, or the rows and
 *  the draw size the file states do not fit one sheet. */
export class BracketError extends Error {
  constructor(readonly kind: "in-progress" | "broken", message: string) { super(message); }
}

type Anchor = "top" | "bottom";

/** A match of the rebuilt tree. A first-round node holds its row (two players) or, without one, the one
 *  player who came through it: by a bye, or (`lost`) by a match whose row the file does not hold. Every
 *  other node holds its row and the two nodes its players came out of. */
interface Node {
  row: TourRow | null;
  lost?: true;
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

/** `a` before `b`: the better seed first, then something stable where neither holds a seed — the name,
 *  then the id. Plain code-unit order, never a locale's: the order must be the same on every machine that
 *  builds the file. Used for two subtrees (best seed below, whoever came out) and for the two players of a
 *  first-round match. */
function before(seedA: number, a: TourSide, seedB: number, b: TourSide): boolean {
  if (seedA !== seedB) return seedA < seedB;
  if (a.name !== b.name) return a.name < b.name;
  return a.id <= b.id;
}

/**
 * Whether `x`, not `y`, is the child that holds its parent's top seed. A section `level` halvings down
 * from the whole draw is led by one of the seeds 1 … 2^level, and its other half by one of the next
 * 2^level (the draw by 1 and its other half by 2; a half by 1-2 and its other quarter by 3-4). So the child
 * whose best seed is among the first 2^level leads. Where neither is — the top seed withdrew after the
 * draw was made, or the file gives him no seed — the child led by one of the NEXT 2^level is the other
 * one: a draw whose best seed is 2 has him on the last line, not the first. That holds only while the draw
 * has that many seeds (`seeds`): past them a number stands in for a withdrawn seed (33 on the line of one
 * of 17-32) and says nothing of the kind. Failing both, the better seed.
 */
function leads(x: Node, y: Node, level: number, seeds: number): boolean {
  const top = 2 ** level;
  if ((x.best <= top) !== (y.best <= top)) return x.best <= top;
  if (2 * top <= seeds && x.best > top && (x.best <= 2 * top) !== (y.best <= 2 * top)) return y.best <= 2 * top;
  return before(x.best, x.out, y.best, y.out);
}

/**
 * Put every node's two children in sheet order.
 *
 * A half splits into quarters that both keep the half's anchor: under top the quarter that leads (`leads`)
 * comes first, under bottom it comes last. Everywhere else — the root, whose anchor is top, and below
 * quarters — the child that leads sits on the anchor side and keeps the anchor, and its sibling takes the
 * opposite one.
 *
 * That is how a draw is seeded: 1 on the first line and 2 on the last, 3-4 on top of the second quarter
 * and at the bottom of the third, 5-8 at the far end of each quarter from its top seed, and so on down.
 * Which of 3 and 4 (or of 5-8) got which of those lines was a drawing of lots, and so was every unseeded
 * line, so those are placed but not recovered.
 */
function arrange(node: Node, anchor: Anchor, level: number, seeds: number): void {
  node.anchor = anchor;
  if (!node.kids) return;
  const [x, y] = node.kids;
  const [hi, lo] = leads(x, y, level, seeds) ? [x, y] : [y, x];
  const order: [Node, Anchor][] =
    level === 1 ? (anchor === "top" ? [[hi, "top"], [lo, "top"]] : [[lo, "bottom"], [hi, "bottom"]])
    : (anchor === "top" ? [[hi, "top"], [lo, "bottom"]] : [[lo, "top"], [hi, "bottom"]]);
  node.kids = [order[0][0], order[1][0]];
  for (const [kid, a] of order) arrange(kid, a, level + 1, seeds);
}

export interface BuiltBracket {
  snapshot: Snapshot;
  /** What the rows did not say cleanly: rows that belong to no place in the draw, a first-round result the
   *  file does not hold, a player with no country. */
  notes: string[];
}

/** More first-round results missing than this and the event is not built: one lost row is an accident, a
 *  handful is a file that is not ready to be read. */
const MAX_LOST_ROWS = 2;

/** The value most of `values` are, or null when there is none. */
function commonest(values: number[]): number | null {
  const count = new Map<number, number>();
  for (const v of values) count.set(v, (count.get(v) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? null;
}

/**
 * How many first-round byes the draw had, given `open` players who came through the first round without a
 * result. `draw_size` decides where it names the players in the draw (28 on a sheet of 32: four byes). In
 * many rows it names the sheet instead (32 for those same 28), and then says nothing: there the byes are
 * the largest power of two that fits, which is every field the tours play (2, 4, 8, 16 or 32 byes) and
 * never a single one.
 */
function byesOf(sheet: number, stated: number | null, open: number): number {
  if (stated !== null && stated < sheet) return sheet - stated;
  return open < 2 ? 0 : 2 ** Math.floor(Math.log2(open));
}

/**
 * Build one event's Snapshot from its rows. Pure: `generatedAt` is left empty for the writer to stamp.
 *
 * The first round is the earliest one the chain of results reaches from the final, and the sheet is the
 * power of two it implies: a draw of 28 whose first round is R32 sits on 32 lines. A player whose first
 * result is in the second round gets a first-round `bye` while the draw has byes to give (`byesOf`): the
 * seeds first, then a lucky loser or alternate (who stands on a withdrawn seed's line), then by ranking.
 * One past that number did not have a bye: the file has lost his first-round row, and his slot says what
 * is known — `finished`, he is its winner, no opponent, no score — with a note. A hole anywhere else
 * throws, and so do more than `MAX_LOST_ROWS` lost rows and a sheet that `draw_size` contradicts (a whole
 * round missing, or a stray row that reaches below the first round): such a draw would be invented, not
 * rebuilt.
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

  // The match each player won in each round, keyed by round then winner.
  const wonIn: Map<string, TourRow>[] = KNOCKOUT_ROUNDS.map(() => new Map());
  for (const r of rows) if (!wonIn[idx(r)].has(r.winner.id)) wonIn[idx(r)].set(r.winner.id, r);
  // The first round is as far down as the chain reaches from the final, not the earliest round any row
  // names: a row that leads nowhere must not put the draw on a bigger sheet.
  let firstIdx = lastIdx;
  const reach = (row: TourRow, at: number): void => {
    firstIdx = Math.min(firstIdx, at);
    if (at === 0) return;
    for (const p of [row.winner, row.loser]) {
      const won = wonIn[at - 1].get(p.id);
      if (won) reach(won, at - 1);
    }
  };
  reach(finals[0], lastIdx);
  const nRounds = lastIdx - firstIdx + 1, sheet = 2 ** nRounds;
  const wins = wonIn.slice(firstIdx);

  // Seed and entry are per player, not per row: take the first row that says.
  const seedOf = new Map<string, number>();
  for (const r of rows) for (const s of [r.winner, r.loser]) if (s.seed !== null && !seedOf.has(s.id)) seedOf.set(s.id, s.seed);
  const seed = (s: TourSide): number => seedOf.get(s.id) ?? Infinity;

  const used = new Set<TourRow>();
  const open: Node[] = []; // first-round slots with one player and no result: byes, or lost rows
  const build = (row: TourRow, round: number): Node => {
    used.add(row);
    if (round === 0) return { row, out: row.winner, kids: null, best: Math.min(seed(row.winner), seed(row.loser)), anchor: "top" };
    const feeder = (p: TourSide): Node => {
      const won = wins[round - 1].get(p.id);
      if (won) return build(won, round - 1);
      if (round - 1 === 0) {
        const node: Node = { row: null, out: p, kids: null, best: seed(p), anchor: "top" };
        open.push(node);
        return node;
      }
      throw new BracketError("broken",
        `${p.name} is in ${KNOCKOUT_ROUNDS[firstIdx + round]} with no win in ${KNOCKOUT_ROUNDS[firstIdx + round - 1]}`);
    };
    const kids: [Node, Node] = [feeder(row.winner), feeder(row.loser)];
    return { row, out: row.winner, kids, best: Math.min(kids[0].best, kids[1].best), anchor: "top" };
  };
  const root = build(finals[0], nRounds - 1);
  // How many seeds the draw has: the power of two the highest number fits (33 is a 32-seed draw's stand-in).
  const seeds = seedOf.size ? 2 ** Math.floor(Math.log2(Math.max(...seedOf.values()))) : 0;
  arrange(root, "top", 0, seeds);
  const stray = rows.filter((r) => !used.has(r));
  if (stray.length) notes.push(`${stray.length} row(s) lead nowhere in the draw and were left out`);
  // A row left out is harmless while it is about other people. One that a player of this draw WON in a
  // round below the first the chain reached is a round the chain should have passed through: a hole.
  const inDraw = new Set([...used].flatMap((r) => [r.winner.id, r.loser.id]));
  const below = stray.find((r) => idx(r) < firstIdx && inDraw.has(r.winner.id));
  if (below) {
    throw new BracketError("broken",
      `${below.winner.name} won in ${below.round} and the results from the final down stop at ${KNOCKOUT_ROUNDS[firstIdx]}`);
  }

  // What the file says the draw's size is must fit the sheet the rows make, whichever of the two things it
  // names: more than the sheet is a first round the file does not hold, half of it or less is a row that
  // reaches below the real first round.
  const stated = commonest([...used].flatMap((r) => (r.drawSize === null ? [] : [r.drawSize])));
  if (stated !== null && (stated > sheet || stated * 2 <= sheet)) {
    throw new BracketError("broken", `the file gives a draw of ${stated} and its rows make a sheet of ${sheet}`);
  }
  // Who a bye goes to first: a seed (the better the sooner), then a lucky loser or alternate, who stands on
  // a withdrawn seed's line, then the better ranked. Whoever is left once the byes are gone has a lost row.
  const claim = (n: Node): number[] => [
    n.best !== Infinity ? 0 : n.out.entry === "LL" || n.out.entry === "ALT" ? 1 : 2,
    n.best !== Infinity ? n.best : 0,
    n.out.rank ?? Number.MAX_SAFE_INTEGER,
  ];
  const byClaim = (a: Node, b: Node): number => {
    const x = claim(a), y = claim(b);
    return x[0] - y[0] || x[1] - y[1] || x[2] - y[2] || (before(0, a.out, 0, b.out) ? -1 : 1);
  };
  const byes = byesOf(sheet, stated, open.length);
  const lost = [...open].sort(byClaim).slice(byes);
  if (lost.length > MAX_LOST_ROWS) {
    throw new BracketError("broken",
      `${open.length} players reach ${KNOCKOUT_ROUNDS[firstIdx + 1]} with no ${KNOCKOUT_ROUNDS[firstIdx]} result and the draw had ${byes} byes: too many rows are missing`);
  }
  for (const node of lost) node.lost = true;
  if (lost.length) {
    notes.push(`no ${KNOCKOUT_ROUNDS[firstIdx]} result for ${lost.map((n) => n.out.name).join(", ")}, and the draw's ${byes} byes are taken: shown as through the round with opponent and score unknown, not as a bye`);
  }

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
      // A bye and a lost row hold the same things: the one player known, as the slot's winner. Only the
      // status differs: nothing happened in a bye; a lost row was a match, and that is all that is known.
      matches[round][id] = {
        id, roundIndex: round, slot, nextMatchId, p1: enter(node.out), p2: null, status: node.lost ? "finished" : "bye",
        winner: "p1", score: null, live: null, durationSec: null, ...tail, stats: null,
      };
      return;
    }
    // Who is on the upper line: above the first round, whoever came out of the upper child; in it, the
    // better seed on the anchor's side.
    let upper: TourSide;
    if (node.kids) upper = node.kids[0].out.id === row.winner.id ? row.winner : row.loser;
    else {
      const winnerFirst = before(seed(row.winner), row.winner, seed(row.loser), row.loser);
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
      sofaUniqueTournamentId: 0, sofaSeasonId: 0, drawSize: sheet,
      tier: ev.tier, bestOf, start, end, ...(first.indoor !== null && { indoor: first.indoor }), drawOrder: "rebuilt",
    },
    players, matches: all, rounds: roundNames(rounds),
  };
  const stateless = Object.values(players).filter((pl) => !pl.country).map((pl) => pl.name);
  if (stateless.length) notes.push(`no country in the file for ${stateless.join(", ")}`);
  return { snapshot, notes };
}

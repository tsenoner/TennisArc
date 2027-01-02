// A draw that is no Grand Slam's: a sheet of 32 or 64 lines, first-round byes, best of three for the men.
// Every derivation has to hold for it, and a bye must never pass for a match. The draws come from
// makeSyntheticTourSnapshot; what is expected is read off them, never written down (one seeded stream).
import { describe, expect, it } from "vitest";
import { colorScale, MATCH_TIME_BANDS, NEUTRAL, TIME_BANDS, TIME_STEPS, timeBandsOf, timeStep } from "./color";
import { buildSunburst, labelAnchors, matchNodeId, nodeAt, quarterOwners, roundAbbrev, sectionName, sectionOf, type SunNode } from "./derive/bracket";
import { fromSide, matchInsight, openSlotName } from "./derive/insight";
import {
  countryBreakdown, countsTime, cumulativeOnCourt, eliminatedSet, eloRank, eloTop, longestMatches, seedProgress, timeLeaderboard, timeOnCourt,
} from "./derive/standings";
import { match as entityMatch, player as entity } from "./fixtures/entities";
import { makeSyntheticSnapshot, makeSyntheticTourSnapshot } from "./fixtures/synthetic";
import { layout, ringEdges } from "./layout";
import { joinLive } from "./live";
import { pointState } from "./points";
import {
  bestOfSets, isBye, isInProgress, isPlayed, isUpcoming, loserId, setWinner, showsScheduledSlot, winnerId, type Match, type Snapshot,
} from "./model";
import { renderSunburst } from "./render/sunburst";

const NOW = Date.UTC(2026, 1, 9, 12) / 1000;
const sheet32 = () => makeSyntheticTourSnapshot({ tour: "ATP", drawSize: 32, byes: 4 });
const sheet64 = () => makeSyntheticTourSnapshot({ tour: "ATP", drawSize: 64, byes: 8, tier: "500" });
const byesOf = (s: Snapshot): Match[] => Object.values(s.matches).filter(isBye);
const leaves = (n: SunNode): SunNode[] => (n.children.length ? n.children.flatMap(leaves) : [n]);

describe("a bye, by the helpers every status check goes through", () => {
  it("is not played, not in progress, not upcoming, and shows no slot", () => {
    expect([isPlayed("bye"), isInProgress("bye"), isUpcoming("bye"), showsScheduledSlot("bye")]).toEqual([false, false, false, false]);
    expect(isBye({ status: "bye" })).toBe(true);
    expect(["notstarted", "scheduled", "live", "suspended", "finished", "retired", "walkover"].some((status) => isBye({ status } as Match))).toBe(false);
  });
  it("has the player it holds as its winner and nobody as its loser", () => {
    const bye = entityMatch({ p1: "a", p2: null, status: "bye", winner: "p1" });
    expect(winnerId(bye)).toBe("a");
    expect(loserId(bye)).toBeNull();
  });
  it("counts no time on court", () => {
    expect(countsTime(entityMatch({ p2: null, status: "bye", winner: "p1", durationSec: 3600 }))).toEqual({ count: false, provisional: false });
  });
  it("is read the same with its player on the other side, with no winner written, or with a rival written in", () => {
    for (const bye of [
      entityMatch({ p1: null, p2: "a", status: "bye", winner: "p2" }),
      entityMatch({ p1: null, p2: "a", status: "bye", winner: null }),
      entityMatch({ p1: "a", p2: null, status: "bye", winner: null }),
      entityMatch({ p1: "a", p2: "b", status: "bye", winner: "p1" }),
    ]) expect([winnerId(bye), loserId(bye)]).toEqual(["a", null]);
  });
});

describe("a bye as another source might write it: the player second, no winner, a time and a score beside it", () => {
  const plain = sheet32();
  const odd: Snapshot = {
    ...plain,
    matches: Object.fromEntries(Object.entries(plain.matches).map(([id, m]) => [id, isBye(m)
      ? { ...m, p1: null, p2: m.p1, winner: null, durationSec: 5400, score: [{ p1: 6, p2: 0 }, { p1: 6, p2: 0 }], setSec: [2700, 2700] }
      : m])),
  };
  const tree = buildSunburst(odd), cum = cumulativeOnCourt(odd);

  it("draws the empty line on the side nobody is on, and the player decided beside it", () => {
    for (const m of byesOf(odd)) {
      const node = nodeAt(tree, matchNodeId(tree, m.id))!;
      const [ghost, own] = node.children;
      expect([ghost.occupant, ghost.bye, own.occupant, own.bye]).toEqual([null, m.p2, m.p2, undefined]);
      expect([node.occupant, node.projected]).toEqual([m.p2, false]);
      for (const dim of ["time", "seed", "country"] as const) {
        expect([colorScale(dim, odd).pending(own), colorScale(dim, odd).pending(ghost)]).toEqual([false, false]);
      }
    }
  });
  it("counts who is out, how far everyone got and every time exactly as the draw written the plain way", () => {
    expect(eliminatedSet(odd)).toEqual(eliminatedSet(plain));
    expect(seedProgress(odd)).toEqual(seedProgress(plain));
    expect(seedProgress(odd, "elo")).toEqual(seedProgress(plain, "elo"));
    expect(countryBreakdown(odd)).toEqual(countryBreakdown(plain));
    expect(timeOnCourt(odd)).toEqual(timeOnCourt(plain));
    expect(timeLeaderboard(odd, timeOnCourt(odd), 100)).toEqual(timeLeaderboard(plain, timeOnCourt(plain), 100));
  });
  it("gives it no time of any kind: not a match's, not a set's, not on court, and not among the longest matches", () => {
    expect(longestMatches(odd, 1000)).toEqual(longestMatches(plain, 1000));
    for (const m of byesOf(odd)) {
      expect(longestMatches(odd, 1000).some((row) => row.matchId === m.id)).toBe(false);
      expect([cum.inRound(m.p2!, 0), cum.through(m.p2!, 0), cum.partial(m.p2!, 0), cum.provisional(m.p2!, 0)]).toEqual([0, 0, false, false]);
      expect(matchInsight(odd, m, NOW)).toMatchObject({
        status: "bye", winner: null, score: null, durationSec: null, setSec: null, courtTime: null, badges: [], p1: { id: null, name: "Bye" },
      });
    }
  });
});

describe("sets a match runs to", () => {
  it("is five only for the men at a Grand Slam, unless the draw says otherwise", () => {
    expect(bestOfSets(makeSyntheticSnapshot({ tour: "ATP", drawSize: 8 }))).toBe(5);
    expect(bestOfSets(makeSyntheticSnapshot({ tour: "WTA", drawSize: 8 }))).toBe(3);
    expect(bestOfSets(sheet32())).toBe(3);
    expect(bestOfSets(makeSyntheticTourSnapshot({ tour: "ATP", drawSize: 32, bestOf: 5 }))).toBe(5);
  });
  it("decides whose hours the lens of court time reads by", () => {
    expect(timeBandsOf(makeSyntheticSnapshot({ tour: "ATP", drawSize: 8 }))).toBe("ATP");
    expect(timeBandsOf(makeSyntheticSnapshot({ tour: "WTA", drawSize: 8 }))).toBe("WTA");
    expect(timeBandsOf(sheet32())).toBe("WTA");
    expect(timeBandsOf(makeSyntheticTourSnapshot({ tour: "WTA", drawSize: 32, bestOf: 5 }))).toBe("ATP");
  });
  it("paints a men's best-of-three draw by the best-of-three hours", () => {
    const s = sheet32(), cum = cumulativeOnCourt(s);
    // someone whose first match took between two and three hours: the second step by these bands, the first by a slam's
    const m = Object.values(s.matches).find((x) => x.roundIndex === 0 && x.durationSec != null && x.durationSec >= TIME_BANDS.WTA[0] * 3600 && x.durationSec < TIME_BANDS.ATP[0] * 3600);
    expect(m, "a first-round match of two to three hours in the fixture").toBeDefined();
    const arc = { occupant: m!.p1, depth: s.rounds.length, projected: false };
    expect(timeStep(cum.through(m!.p1!, 0), "ATP")).toBe(0);
    expect(colorScale("time", s)(arc)).toBe(TIME_STEPS.dark[1]);
  });
  it("paints each single match of a men's best-of-three draw by the best-of-three bands too", () => {
    const s = sheet32();
    // a first-round match of an hour to an hour and a half: the second step by these bands, the first by a slam's
    const m = Object.values(s.matches).find((x) => x.roundIndex === 0 && x.durationSec != null &&
      x.durationSec >= MATCH_TIME_BANDS.WTA[0] * 3600 && x.durationSec < MATCH_TIME_BANDS.ATP[0] * 3600);
    expect(m, "a first-round match of 1h to 1h30 in the fixture").toBeDefined();
    const arc = { occupant: m!.p1, depth: s.rounds.length, projected: false };
    expect(timeStep(m!.durationSec!, "ATP", "match")).toBe(0);
    expect(colorScale("time", s, undefined, "seed", "dark", "match")(arc)).toBe(TIME_STEPS.dark[1]);
    // a men's Grand Slam keeps its own: the same length is its lowest step
    const slam = { ...s, tournament: { ...s.tournament, tier: "slam" as const, bestOf: undefined } };
    expect(colorScale("time", slam, undefined, "seed", "dark", "match")(arc)).toBe(TIME_STEPS.dark[0]);
  });
  it("calls match point in a deciding-set tiebreak at 6-4 where it is played to seven, and only at 9 where to ten", () => {
    const decider = { serving: "p1" as const, games: { p1: 6, p2: 6 }, sets: { p1: 1, p2: 1 }, bestOf: 3 as const };
    expect(pointState({ ...decider, pts: { p1: "6", p2: "4" }, finalSetTiebreak: 7 })).toEqual({ chip: "MP", side: "p1" });
    expect(pointState({ ...decider, pts: { p1: "6", p2: "4" } })).toBeNull(); // a Grand Slam's: to ten
    expect(pointState({ ...decider, pts: { p1: "9", p2: "4" } })).toEqual({ chip: "MP", side: "p1" });
  });
  it("awards a live result at two sets in a men's best-of-three event, at three in a slam", () => {
    const players = [entity("a", { name: "Rafael Nadal" }), entity("b", { name: "Novak Djokovic" })];
    const draw = (tournament: Partial<Snapshot["tournament"]>): Snapshot => ({
      schemaVersion: 1, generatedAt: "2026-02-08T00:00:00Z", tour: "ATP",
      tournament: { slam: "x", name: "X", year: 2026, surface: "hard", sofaUniqueTournamentId: 0, sofaSeasonId: 0, drawSize: 32, ...tournament },
      players: Object.fromEntries(players.map((p) => [p.id, p])), rounds: [], matches: { "0-0": entityMatch({ p1: "a", p2: "b" }) },
    });
    const over = [{ id: "x", stage: 3 as const, home: "Nadal R.", away: "Djokovic N.", setsWon: [2, 0] as [number, number], sets: [] }];
    expect(joinLive(draw({ tier: "250" }), over).patch["0-0"].winner).toBe("p1");
    expect(joinLive(draw({}), over).patch["0-0"].winner).toBeUndefined(); // a slam: two sets are not the match
  });
});

describe.each([["32 lines, 4 byes", sheet32, 32, 4], ["64 lines, 8 byes", sheet64, 64, 8]] as const)("a sheet of %s", (_, make, lines, byes) => {
  const s = make(), tree = buildSunburst(s), rounds = Math.log2(lines);

  it("is a full, balanced wheel: every line a leaf, every round a ring", () => {
    expect(s.tournament.drawSize).toBe(lines);
    expect(s.rounds).toHaveLength(rounds);
    expect(Object.keys(s.players)).toHaveLength(lines - byes);
    expect(leaves(tree)).toHaveLength(lines);
    expect(leaves(tree).every((leaf) => leaf.depth === rounds)).toBe(true);
    expect(layout(tree, 340)).toHaveLength(2 * lines - 1);
  });

  it("names its rounds for their own sizes", () => {
    expect(s.rounds.map((r) => roundAbbrev(r.index, s.rounds))).toEqual([...(lines === 64 ? ["R64"] : []), "R32", "R16", "QF", "SF", "F"]);
    expect(roundAbbrev(rounds, s.rounds)).toBe("Champion");
  });

  it("gives each bye one empty line beside its player, and only there", () => {
    const empty = leaves(tree).filter((leaf) => leaf.bye);
    expect(byesOf(s)).toHaveLength(byes);
    expect(empty).toHaveLength(byes);
    for (const m of byesOf(s)) {
      expect([m.roundIndex, m.p2, m.winner, m.score, m.durationSec]).toEqual([0, null, "p1", null, null]);
      const [own, ghost] = nodeAt(tree, matchNodeId(tree, m.id))!.children;
      expect([own.occupant, own.bye]).toEqual([m.p1, undefined]); // the player is in the draw, on a line of their own
      expect([ghost.occupant, ghost.bye, ghost.projected]).toEqual([null, m.p1, false]);
      // the player is through, decided, not a projection
      expect(nodeAt(tree, matchNodeId(tree, m.id))).toMatchObject({ occupant: m.p1, projected: false, live: false });
    }
    expect(leaves(tree).filter((leaf) => !leaf.bye).every((leaf) => leaf.occupant)).toBe(true);
    const anchors = labelAnchors(tree);
    expect(empty.some((leaf) => anchors.has(leaf.id))).toBe(false);
  });

  it("has four quarters named for their top seeds, and a section to zoom into for any match", () => {
    expect(quarterOwners(s, tree).map((q) => q.seed).sort()).toEqual([1, 2, 3, 4]);
    const first = s.rounds[0].matchIds[0];
    // the eight around a first-round match: a quarter of 32, an eighth of 64
    expect(leaves(nodeAt(tree, sectionOf(s, tree, first))!)).toHaveLength(8);
    expect(sectionOf(s, tree, s.rounds[rounds - 1].matchIds[0])).toBe("r");
    expect(sectionName(s, tree, "r.0")).toEqual({ title: "Top half", short: "Top half" });
    expect(sectionName(s, tree, "r.0.0.0").title).toBe(`${roundAbbrev(rounds - 4, s.rounds)} section`);
    // zoomed into a quarter the wheel is that part alone, again to its rim
    const arcs = layout(tree, 340, "r.0.0");
    expect(arcs).toHaveLength(lines / 2 - 1);
    expect(Math.max(...arcs.map((a) => a.y1))).toBe(340);
  });

  it("counts a bye as no match: nobody out, no time, no win over anybody", () => {
    // a finished draw: everyone but the champion lost exactly once, and no bye put anyone out
    expect(eliminatedSet(s).size).toBe(lines - byes - 1);
    expect(eliminatedSet(s).has(null as unknown as string)).toBe(false);
    const time = timeOnCourt(s), cum = cumulativeOnCourt(s);
    for (const m of byesOf(s)) {
      const played = Object.values(s.matches).filter((x) => !isBye(x) && (x.p1 === m.p1 || x.p2 === m.p1));
      expect(time.get(m.p1!)).toEqual({ sec: played.reduce((sum, x) => sum + x.durationSec!, 0), provisional: false, complete: true });
      expect(cum.through(m.p1!, 0)).toBe(0);
      expect(cum.through(m.p1!, 1)).toBe(played.find((x) => x.roundIndex === 1)!.durationSec);
    }
    expect(countryBreakdown(s).reduce((sum, row) => sum + row.entrants, 0)).toBe(lines - byes);
    expect(timeLeaderboard(s, time, 999).every((row) => s.players[row.playerId])).toBe(true);
  });

  it("puts a seed with a bye in the next round, and flags no upset for the bye", () => {
    const seeds = seedProgress(s);
    expect(seeds.total).toBe(lines / 4);
    for (const m of byesOf(s)) expect(seeds.rows.find((r) => r.playerId === m.p1)!.roundReached).toBeGreaterThanOrEqual(1);
    // an upset is a loss to a lower rating: everyone flagged did lose a match that was played
    const lost = new Set(Object.values(s.matches).filter((x) => !isBye(x)).map(loserId));
    expect(seeds.rows.filter((r) => r.upset).every((r) => lost.has(r.playerId))).toBe(true);
  });

  it("lists and lights as many by Elo as the draw seeded, not 32", () => {
    expect(eloTop(s)).toBe(lines / 4);
    const byElo = seedProgress(s, "elo");
    expect([byElo.top, byElo.total]).toEqual([lines / 4, lines / 4]);
    const rank = eloRank(s), paint = colorScale("seed", s, undefined, "elo");
    const at = (place: number) => ({ occupant: [...rank].find(([, r]) => r === place)![0], depth: rounds, projected: false });
    expect(paint(at(lines / 4))).not.toBe(NEUTRAL.dark);
    expect(paint(at(lines / 4 + 1))).toBe(NEUTRAL.dark);
  });

  it("plays every match over at most three sets, won by whoever took two", () => {
    for (const m of Object.values(s.matches).filter((x) => !isBye(x))) {
      const took = m.score!.map(setWinner);
      expect(took.length).toBeLessThanOrEqual(3);
      expect(took.filter((side) => side === m.winner)).toHaveLength(2);
    }
  });

  it("calls neither of a bye's two lines pending, in any lens, and paints the player's own without a time", () => {
    for (const m of byesOf(s)) {
      const [own, ghost] = nodeAt(tree, matchNodeId(tree, m.id))!.children;
      for (const dim of ["time", "seed", "country"] as const) {
        const paint = colorScale(dim, s);
        expect([paint.pending(own), paint.pending(ghost)]).toEqual([false, false]);
      }
      expect(colorScale("time", s)(own)).toBe(NEUTRAL.dark); // no time in a round that was not played
    }
    // and an open slot of a draw under way still is
    const early = makeSyntheticTourSnapshot({ tour: "ATP", drawSize: lines, byes, completedRounds: 1 });
    expect(colorScale("seed", early).pending(buildSunburst(early))).toBe(true);
  });

  it("explains a bye as no match at all, should anything ask", () => {
    const m = byesOf(s)[0];
    expect(matchInsight(s, m, NOW)).toMatchObject({
      status: "bye", winner: null, score: null, durationSec: null, favourite: null, upset: false, badges: [], scheduled: null, live: null,
      p2: { id: null, name: "Bye" },
    });
    expect(openSlotName(s, m, "p2")).toBe("Bye");
    expect(fromSide(s, m, m.p1, NOW)).toMatchObject({ rival: undefined, won: null, score: "", slot: null });
  });

  it("draws the empty line with no colour, no name and no match to open, and says how many there are", () => {
    const arcs = layout(tree, 340);
    const svg = renderSunburst(arcs, colorScale("time", s), 684, { labels: { anchors: labelAnchors(tree), forms: (id) => [[id]] } });
    const empty = svg.match(/<path class="arc bye[^>]*>/g) ?? [];
    expect(empty).toHaveLength(byes);
    for (const path of empty) {
      expect(path).toContain('fill="none"');
      expect(path).toContain('data-occupant=""');
      expect(path).toMatch(/data-bye="t\d+"/);
      expect(path).not.toContain("projected");
    }
    expect(svg).toContain(`${byes} byes in the first round`);
    // the word, where it fits: never under the 11px floor
    const words = [...svg.matchAll(/<text class="arc-label arc-bye-word" font-size="([\d.]+)"[^>]*>(?:<textPath[^>]*>)?Bye</g)];
    expect(words.length).toBeGreaterThan(0);
    expect(words.every(([, size]) => Number(size) >= 11)).toBe(true);
    // a Grand Slam's wheel says nothing of byes
    const slam = makeSyntheticSnapshot({ tour: "ATP", drawSize: 16 });
    expect(renderSunburst(layout(buildSunburst(slam), 340), colorScale("time", slam), 684)).not.toMatch(/bye/i);
  });
});

describe("the rings of a smaller sheet", () => {
  it.each([[6, 160], [6, 340], [7, 160], [7, 340], [7, 520]])("%i rings in a radius of %i: every ring has depth, and they end at the rim", (levels, radius) => {
    const edges = ringEdges(levels, radius);
    expect(edges).toHaveLength(levels + 1);
    expect(edges[levels]).toBe(radius);
    for (let i = 1; i < edges.length; i++) expect(edges[i] - edges[i - 1]).toBeGreaterThan(0);
  });
  it("gives a sheet of 32 rings of names all the way out on a laptop, where a slam's outermost are ticks on a phone", () => {
    const depths = (levels: number, radius: number) => { const e = ringEdges(levels, radius); return e.slice(1).map((y, i) => y - e[i]); };
    expect(Math.min(...depths(6, 340))).toBeGreaterThanOrEqual(40);   // every ring can hold a name
    expect(Math.min(...depths(6, 180).slice(4))).toBeGreaterThanOrEqual(40); // on a phone the two outer rings still can
  });
});

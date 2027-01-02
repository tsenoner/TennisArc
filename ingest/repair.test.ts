import { describe, expect, it } from "vitest";
import type { Match, MatchStatus, Player, Snapshot } from "../src/model";
import { roundNames, setTiebreak } from "../src/model";
import {
  confirmFlip, contradictions, countriesElsewhere, coversSlam, faults, flipResult, parseGames, parseResultsCsv,
  renameRounds, repairSnapshot, type ResultRow,
} from "./repair";

const player = (id: string, name: string, country: string): Player =>
  ({ id, name, country, seed: null, entry: null, ranking: null, sofaSlug: null, elo: null, birthdate: null });

const match = (id: string, p1: string | null, p2: string | null, over: Partial<Match> = {}): Match => {
  const [roundIndex, slot] = id.split("-").map(Number);
  return {
    id, roundIndex, slot, nextMatchId: null, p1, p2, status: "finished" as MatchStatus, winner: null, score: null,
    live: null, durationSec: null, durationProvisional: false, sofaEventId: null, sofaCustomId: null, stats: null, ...over,
  };
};

/** A four-player draw in the fractions era: two semifinals feeding a final. The first semifinal is written
 *  facing the wrong way — Millman "beats" Nadal 6-3 7-6(5), and it is Nadal who plays the final. */
const draw = (semi: Partial<Match> = {}): Snapshot => ({
  schemaVersion: 2, generatedAt: "2026-06-12T12:49:09.380Z", tour: "ATP",
  tournament: { slam: "us-open", name: "US Open", year: 2019, surface: "Hard", sofaUniqueTournamentId: 1, sofaSeasonId: 1, drawSize: 4 },
  players: {
    1: player("1", "Rafael Nadal", "ESP"), 2: player("2", "John Millman", "ESP"),
    3: player("3", "Roger Federer", "CHE"), 4: player("4", "Sumit Nagal", "IND"),
  },
  matches: {
    "0-0": match("0-0", "1", "2", {
      nextMatchId: "1-0", winner: "p2", score: [{ p1: 3, p2: 6 }, { p1: 6, p2: 7, tb: 5 }],
      stats: { aces: [4, 6], breakPointsConverted: ["0/3", "2/5"] }, ...semi,
    }),
    "0-1": match("0-1", "3", "4", { nextMatchId: "1-0", winner: "p1", score: [{ p1: 6, p2: 1 }, { p1: 6, p2: 2 }] }),
    "1-0": match("1-0", "1", "3", { winner: "p1", score: [{ p1: 6, p2: 4 }, { p1: 6, p2: 4 }] }),
  },
  rounds: [
    { index: 0, name: "1/2", size: 4, matchIds: ["0-0", "0-1"] },
    { index: 1, name: "Final", size: 2, matchIds: ["1-0"] },
  ],
});

const row = (winnerName: string, loserName: string, score: string, roundIndex = 0, loserIoc = ""): ResultRow =>
  ({ roundIndex, winnerName, loserName, winnerIoc: "", loserIoc, score, games: parseGames(score) });
const NADAL = row("Rafael Nadal", "John Millman", "6-3 7-6(5)", 0, "AUS");
const evidence = (rows: ResultRow[], countries: Record<string, string> = {}) =>
  ({ rows, countryElsewhere: (id: string) => countries[id] ?? null });

describe("contradictions", () => {
  it("finds the match whose recorded loser plays the next round", () => {
    expect(contradictions(draw())).toEqual([{ matchId: "0-0", nextMatchId: "1-0", kind: "loser-advanced" }]);
  });

  it("finds nothing when every winner is in the match it feeds", () => {
    expect(contradictions(draw({ winner: "p1" }))).toEqual([]);
  });

  it("does not mind which side of the next match the winner took", () => {
    const s = draw({ winner: "p1" });
    s.matches["1-0"] = { ...s.matches["1-0"], p1: "3", p2: "1", winner: "p2" };
    expect(contradictions(s)).toEqual([]);
  });

  it("lets a next round that has not been filled in yet pass", () => {
    const s = draw();
    s.matches["1-0"] = { ...s.matches["1-0"], p1: null, p2: "3", winner: null, status: "scheduled" };
    expect(contradictions(s)).toEqual([]);
  });

  it("ignores a match with no winner, and the final, which feeds nothing", () => {
    expect(contradictions(draw({ winner: null, status: "live" }))).toEqual([]);
  });

  it("reports a full next match that holds neither player, as a different kind", () => {
    const s = draw();
    s.players[5] = player("5", "Somebody Else", "FRA");
    s.matches["1-0"] = { ...s.matches["1-0"], p1: "5" };
    expect(contradictions(s)).toEqual([{ matchId: "0-0", nextMatchId: "1-0", kind: "stranger-advanced" }]);
  });
});

describe("the independent record", () => {
  it("reads the sets of a score as the winner quotes them, whatever follows", () => {
    expect(parseGames("6-7(5) 6-3 6-2 6-4")).toEqual([[6, 7], [6, 3], [6, 2], [6, 4]]);
    expect(parseGames("4-6 4-6 7-6(3) 4-0 RET")).toEqual([[4, 6], [4, 6], [7, 6], [4, 0]]);
    expect(parseGames("W/O")).toEqual([]);
    expect(parseGames("")).toEqual([]);
  });

  it("keeps one slam's main-draw rows of a yearly CSV", () => {
    const csv = [
      "tourney_id,tourney_name,tourney_level,winner_name,winner_ioc,loser_name,loser_ioc,score,round",
      "2019-560,US Open,G,Rafael Nadal,ESP,John Millman,AUS,6-3 6-2 6-2,R128",
      "2019-560,US Open,G,Someone Qualifying,USA,Someone Else,USA,6-1 6-1,Q1",
      "2019-580,Australian Open,G,Novak Djokovic,SRB,Rafael Nadal,ESP,6-3 6-2 6-3,F",
      "2019-999,US Open,A,Not A Slam,USA,Same Name,USA,6-1 6-1,R32",
    ].join("\n");
    expect(parseResultsCsv(csv, "us-open")).toEqual([{
      roundIndex: 0, winnerName: "Rafael Nadal", loserName: "John Millman", winnerIoc: "ESP", loserIoc: "AUS",
      score: "6-3 6-2 6-2", games: [[6, 3], [6, 2], [6, 2]],
    }]);
    expect(parseResultsCsv("tourney_name,round\nUS Open,R128", "us-open")).toEqual([]); // a CSV without the columns
  });

  it("confirms a mirrored match: the other player won, by these sets the other way round", () => {
    const s = draw();
    expect(confirmFlip(s, s.matches["0-0"], [NADAL])).toEqual({ verdict: "mirrored", row: NADAL });
  });

  it("joins the snapshot's spelling to the record's", () => {
    const s = draw();
    s.players[1].name = "R. Nadal";
    expect(confirmFlip(s, s.matches["0-0"], [NADAL]).verdict).toBe("mirrored");
  });

  it("confirms a wrong winner over sets that already face the right way — a retirement", () => {
    // Lopez trails 4-6 4-6, takes the third, leads 4-0, and Mannarino retires: the winner went to the wrong man.
    const s = draw({ status: "retired", winner: "p2", score: [{ p1: 4, p2: 6 }, { p1: 4, p2: 6 }, { p1: 7, p2: 6, tb: 7 }, { p1: 4, p2: 0 }], stats: null });
    const lopez = row("Rafael Nadal", "John Millman", "4-6 4-6 7-6(3) 4-0 RET");
    expect(confirmFlip(s, s.matches["0-0"], [lopez])).toEqual({ verdict: "winner-only", row: lopez });
  });

  it("confirms a walkover, which has no sets to face either way", () => {
    const s = draw({ status: "walkover", score: null, stats: null });
    const wo = row("Rafael Nadal", "John Millman", "W/O");
    expect(confirmFlip(s, s.matches["0-0"], [wo])).toEqual({ verdict: "winner-only", row: wo });
  });

  it.each([
    ["the record agrees with the snapshot", [row("John Millman", "Rafael Nadal", "6-3 7-6(5)")], /agrees with the snapshot/],
    ["there is no record of the pair", [row("Rafael Nadal", "Somebody Else", "6-3 7-6(5)")], /no record of this pair/],
    ["the record is of another round", [row("Rafael Nadal", "John Millman", "6-3 7-6(5)", 1)], /no record of this pair/],
    ["the score is another match's", [row("Rafael Nadal", "John Millman", "6-1 6-1")], /not this match's in either orientation/],
    ["two records fit", [NADAL, NADAL], /more than one record/],
    ["there is no record at all", [], /no record of this pair/],
  ])("does not confirm when %s", (_, rows, reason) => {
    const s = draw();
    const got = confirmFlip(s, s.matches["0-0"], rows);
    expect(got.verdict).toBe("unconfirmed");
    expect(got.verdict === "unconfirmed" && got.reason).toMatch(reason);
  });

  it("does not guess which way the stats face when the sets read the same both ways", () => {
    const s = draw({ status: "retired", score: [{ p1: 2, p2: 2 }] });
    expect(confirmFlip(s, s.matches["0-0"], [row("Rafael Nadal", "John Millman", "2-2 RET")]).verdict).toBe("unconfirmed");
  });
});

describe("flipResult", () => {
  it("turns a mirrored match round: winner, sets, tiebreak points and stats change sides", () => {
    const m = draw().matches["0-0"];
    const flipped = flipResult(m, true);
    expect(flipped.winner).toBe("p1");
    expect(flipped.score).toEqual([{ p1: 6, p2: 3 }, { p1: 7, p2: 6, tb2: 5 }]);
    expect(flipped.stats).toEqual({ aces: [6, 4], breakPointsConverted: ["2/5", "0/3"] });
    expect(m.winner).toBe("p2"); // the match handed in is left as it was
  });

  it("turns a mirrored retirement round, the unfinished set included", () => {
    const m = match("0-0", "1", "2", { status: "retired", winner: "p2", score: [{ p1: 1, p2: 6 }, { p1: 1, p2: 4 }], stats: { aces: [0, 9] } });
    expect(flipResult(m, true)).toMatchObject({ status: "retired", winner: "p1", score: [{ p1: 6, p2: 1 }, { p1: 4, p2: 1 }], stats: { aces: [9, 0] } });
  });

  it("turns a walkover round: there is only the winner to change", () => {
    const m = match("0-0", "1", "2", { status: "walkover", winner: "p2" });
    expect(flipResult(m, true)).toEqual({ ...m, winner: "p1" });
  });

  it("changes the winner alone when the sets already face the right way", () => {
    const m = draw().matches["0-0"];
    expect(flipResult(m, false)).toEqual({ ...m, winner: "p1" });
  });

  it("carries both players' tiebreak points across, and the server of a match in play", () => {
    const m = match("0-0", "1", "2", { winner: "p1", score: [{ p1: 7, p2: 6, tb: 7, tb2: 3 }], live: { set: 2, game: "30-15", server: "p1" } });
    expect(flipResult(m, true)).toMatchObject({ score: [{ p1: 6, p2: 7, tb: 3, tb2: 7 }], live: { server: "p2" } });
  });

  it("leaves every tiebreak reading as it did, when only one player's points were stored", () => {
    // an old snapshot: player 1's points alone, in a set they won past 7 and in one they lost
    const m = match("0-0", "1", "2", { winner: "p1", score: [{ p1: 7, p2: 6, tb: 10 }, { p1: 6, p2: 7, tb: 4 }, { p1: 6, p2: 2 }] });
    const flipped = flipResult(m, true);
    expect(flipped.score).toEqual([{ p1: 6, p2: 7, tb2: 10 }, { p1: 7, p2: 6, tb2: 4 }, { p1: 2, p2: 6 }]);
    expect(m.score!.map((_, i, all) => setTiebreak(all, i))).toEqual([{ loser: 8 }, { loser: 4 }, null]);
    expect(flipped.score!.map((_, i, all) => setTiebreak(all, i))).toEqual([{ loser: 8 }, { loser: 4 }, null]);
  });

  it("keeps every key where it was, so a rewritten file differs in the repaired fields alone", () => {
    const m = draw().matches["0-0"];
    const flipped = flipResult(m, true);
    expect(Object.keys(flipped)).toEqual(Object.keys(m));
    expect(Object.keys(flipped.stats!)).toEqual(Object.keys(m.stats!));
    expect(Object.keys(flipped.score![0])).toEqual(["p1", "p2"]);
  });

  it("is its own inverse, and leaves an undecided match alone", () => {
    const m = draw().matches["0-0"];
    expect(flipResult(flipResult(m, true), true)).toEqual(m);
    const open = match("0-0", "1", "2", { status: "live" });
    expect(flipResult(open, true)).toBe(open);
  });
});

describe("renameRounds", () => {
  const rounds = (...names: string[]) => names.map((name, index) => ({ index, name, size: 2 ** (names.length - index), matchIds: [] }));

  it.each([
    [["R128", "1/32", "1/16", "1/8", "Quarterfinals", "Semifinals", "Final"]],
    [["R128", "R64", "R32", "R16", "Quarterfinals", "Semifinals", "Final"]],
  ])("gives %j the names the current snapshots use", (names) => {
    expect(renameRounds(rounds(...names)).map((r) => r.name))
      .toEqual(["Round of 128", "Round of 64", "Round of 32", "Round of 16", "Quarterfinal", "Semifinal", "Final"]);
  });

  it("hands back the very same rounds when they are already named so", () => {
    const named = roundNames(rounds("a", "b", "c"));
    expect(renameRounds(named)).toBe(named);
  });
});

describe("repairSnapshot", () => {
  it("turns the confirmed result round, renames the rounds, and gives the beaten player his own flag back", () => {
    const s = draw();
    const { snap, changed, left } = repairSnapshot(s, evidence([NADAL], { 2: "AUS" }));
    expect(snap.matches["0-0"]).toMatchObject({ winner: "p1", score: [{ p1: 6, p2: 3 }, { p1: 7, p2: 6, tb2: 5 }] });
    expect(snap.players[2].country).toBe("AUS");
    expect(snap.players[1].country).toBe("ESP");
    expect(snap.rounds.map((r) => r.name)).toEqual(["Semifinal", "Final"]);
    expect(changed).toHaveLength(2);
    expect(left).toEqual([]);
    expect(faults(snap)).toEqual([]);
    // everything else is the same, in the same order; the snapshot handed in is untouched
    expect(snap.matches["0-1"]).toBe(s.matches["0-1"]);
    expect(snap.generatedAt).toBe(s.generatedAt);
    expect(Object.keys(snap)).toEqual(Object.keys(s));
    expect(Object.keys(snap.matches)).toEqual(Object.keys(s.matches));
    expect(s.matches["0-0"].winner).toBe("p2");
  });

  it("changes nothing the second time", () => {
    const once = repairSnapshot(draw(), evidence([NADAL], { 2: "AUS" })).snap;
    const twice = repairSnapshot(once, evidence([NADAL], { 2: "AUS" }));
    expect(twice.snap).toBe(once);
    expect(twice.changed).toEqual([]);
    expect(JSON.stringify(twice.snap)).toBe(JSON.stringify(once));
  });

  it("leaves a contradicted result it cannot confirm exactly as it is, and says so", () => {
    const s = draw();
    const { snap, changed, left } = repairSnapshot(s, evidence([]));
    expect(snap.matches).toBe(s.matches);
    expect(snap.players).toBe(s.players);
    expect(changed).toEqual([expect.stringContaining("rounds:")]);
    expect(left).toEqual([expect.stringMatching(/0-0 Rafael Nadal v John Millman: loser advanced, not turned/)]);
    expect(contradictions(snap)).toHaveLength(1);
  });

  it("leaves the countries alone when they differ already", () => {
    const apart = draw();
    apart.players[2].country = "AUS";
    const { snap, left } = repairSnapshot(apart, evidence([NADAL], { 2: "NZL" }));
    expect(snap.players).toBe(apart.players);
    expect(left).toEqual([]);
  });

  it("leaves two players of one country alone when the record gives the beaten one that country too", () => {
    const spaniards = row("Rafael Nadal", "John Millman", "6-3 7-6(5)", 0, "ESP");
    const { snap, left } = repairSnapshot(draw(), evidence([spaniards], { 2: "ESP" }));
    expect(snap.players[2].country).toBe("ESP");
    expect(left).toEqual([]);
  });

  // The other snapshots can be wrong the same way (a player mirrored in two of them): their word is taken
  // only when the record's own country for the beaten player is the same one.
  it.each([
    ["the other snapshots do not say", {}, "AUS"],
    ["the other snapshots name a country the record does not", { 2: "RUS" }, "AUS"],
    ["the record has no country for him", { 2: "AUS" }, ""],
  ])("keeps the flag and says so when %s", (_n, countries, loserIoc) => {
    const s = draw();
    const { snap, changed, left } = repairSnapshot(s, evidence([row("Rafael Nadal", "John Millman", "6-3 7-6(5)", 0, loserIoc)], countries));
    expect(snap.matches["0-0"].winner).toBe("p1"); // the result is turned all the same
    expect(snap.players).toBe(s.players);
    expect(changed).toHaveLength(2);
    expect(left).toEqual([expect.stringMatching(/0-0 Rafael Nadal v John Millman: John Millman still has ESP, the winner's country/)]);
  });

  it("reads the record's IOC code and the snapshots' ISO code as one country", () => {
    const s = draw();
    s.players[2] = { ...s.players[2], name: "Stan Wawrinka" };
    const swiss = row("Rafael Nadal", "Stan Wawrinka", "6-3 7-6(5)", 0, "SUI");
    const { snap, left } = repairSnapshot(s, evidence([swiss], { 2: "CHE" }));
    expect(snap.players[2].country).toBe("CHE");
    expect(left).toEqual([]);
  });

  it("does not touch the countries of a match whose sets already faced the right way", () => {
    const s = draw({ status: "retired", score: [{ p1: 6, p2: 3 }, { p1: 2, p2: 0 }], stats: null });
    const { snap } = repairSnapshot(s, evidence([row("Rafael Nadal", "John Millman", "6-3 2-0 RET")], { 2: "AUS" }));
    expect(snap.matches["0-0"]).toEqual({ ...s.matches["0-0"], winner: "p1" });
    expect(snap.players).toBe(s.players);
  });

  it("hands back the very same snapshot when there is nothing to repair", () => {
    const s = draw({ winner: "p1" });
    s.rounds = roundNames(s.rounds);
    expect(repairSnapshot(s, evidence([NADAL])).snap).toBe(s);
    expect(faults(s)).toEqual([]);
  });
});

describe("coversSlam", () => {
  const final = row("Rafael Nadal", "Roger Federer", "6-4 6-4", 1);

  it("is true of a record that has the slam's final, and of no other", () => {
    expect(coversSlam([NADAL, final], draw())).toBe(true);
    expect(coversSlam([NADAL], draw())).toBe(false); // fetched while the slam was on
    expect(coversSlam([], draw())).toBe(false);      // fetched before it began
  });
});

describe("countriesElsewhere", () => {
  const withCountry = (country: string): Snapshot => {
    const s = draw();
    s.players[2].country = country;
    return s;
  };

  it("takes a player's country from the other snapshots, never from the one in doubt", () => {
    const elsewhere = countriesElsewhere(new Map([["a", withCountry("ESP")], ["b", withCountry("AUS")], ["c", withCountry("AUS")]]));
    expect(elsewhere("a", "2")).toBe("AUS");
    expect(elsewhere("b", "2")).toBeNull(); // the others are split one each
    expect(elsewhere("a", "99")).toBeNull();
  });

  it("says nothing for a player only the snapshot in doubt has", () => {
    expect(countriesElsewhere(new Map([["a", withCountry("ESP")]]))("a", "2")).toBeNull();
  });
});

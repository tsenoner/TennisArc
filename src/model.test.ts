import { describe, it, expect } from "vitest";
import { player } from "./fixtures/entities";
import { makeSyntheticSnapshot } from "./fixtures/synthetic";
import { PLACEHOLDER_TEAM_NAME, isPlaceholderPlayer, roundNames, setTiebreak, setWinner, snapshotPath, withoutPlaceholders, type Player } from "./model";

describe("roundNames", () => {
  const rounds = (...names: string[]) => names.map((name, i) => ({ index: i, name, size: 2 ** (names.length - i) })) as Parameters<typeof roundNames>[0];
  it("names a round by how many players are left, whatever the source called it", () => {
    for (const src of [["R128", "R64", "R32", "R16", "QF", "SF", "F"], ["1/64", "1/32", "1/16", "1/8", "1/4", "1/2", "Final"]]) {
      expect(roundNames(rounds(...src)).map((r) => r.name))
        .toEqual(["Round of 128", "Round of 64", "Round of 32", "Round of 16", "Quarterfinal", "Semifinal", "Final"]);
    }
  });
  it("counts from the final, so a first round with byes or extras is still the round of 128", () => {
    const odd = rounds("1/64", "1/32", "1/16", "1/8", "1/4", "1/2", "F");
    odd[0].size = 168;
    expect(roundNames(odd)[0].name).toBe("Round of 128");
    expect(roundNames(odd)[0].size).toBe(168);            // the data is left as it is
  });
});

describe("synthetic fixture", () => {
  it("builds a balanced single-elim draw of the requested size", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 1 });
    expect(s.tournament.drawSize).toBe(8);
    expect(Object.keys(s.players)).toHaveLength(8);
    // 8 entrants → 4 + 2 + 1 = 7 matches
    expect(Object.keys(s.matches)).toHaveLength(7);
    expect(s.rounds.map((r) => r.size)).toEqual([8, 4, 2]);
  });

  it("links every non-final match to a next match", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 1 });
    const finals = Object.values(s.matches).filter((m) => m.nextMatchId === null);
    expect(finals).toHaveLength(1);
    for (const m of Object.values(s.matches)) {
      if (m.nextMatchId) expect(s.matches[m.nextMatchId]).toBeDefined();
    }
  });
});

describe("snapshotPath", () => {
  it("nests by year under slams/, tour lowercased", () => {
    expect(snapshotPath("ATP", 2026, "roland-garros")).toBe("slams/2026/atp-roland-garros.json");
    expect(snapshotPath("WTA", 2025, "wimbledon")).toBe("slams/2025/wta-wimbledon.json");
  });
});

describe("synthetic fixture — behaviour", () => {
  it("is deterministic for a given seed", () => {
    const a = makeSyntheticSnapshot({ tour: "ATP", drawSize: 16, seed: 42 });
    const b = makeSyntheticSnapshot({ tour: "ATP", drawSize: 16, seed: 42 });
    expect(a).toEqual(b);
  });

  it("throws when drawSize is not a power of 2", () => {
    expect(() => makeSyntheticSnapshot({ tour: "ATP", drawSize: 6 })).toThrow();
  });

  it("respects completedRounds: only early rounds are finished", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 1, completedRounds: 1 });
    const byRound = (r: number) =>
      Object.values(s.matches).filter((m) => m.roundIndex === r);
    expect(byRound(0).every((m) => m.status === "finished")).toBe(true);
    expect(byRound(1).every((m) => m.status === "scheduled")).toBe(true);
    expect(byRound(2).every((m) => m.status === "scheduled")).toBe(true);
  });

  it("uses WTA tournament ids for the WTA tour", () => {
    const s = makeSyntheticSnapshot({ tour: "WTA", drawSize: 8, seed: 1 });
    expect(s.tournament.sofaUniqueTournamentId).toBe(2577);
    expect(s.tournament.sofaSeasonId).toBe(85953);
  });

  it("populates each round's matchIds with its real matches", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 1 });
    // sizes 8,4,2 → 4,2,1 matches per round
    expect(s.rounds.map((r) => r.matchIds.length)).toEqual([4, 2, 1]);
    for (const round of s.rounds) {
      for (const id of round.matchIds) {
        expect(s.matches[id]).toBeDefined();
        expect(s.matches[id].roundIndex).toBe(round.index);
      }
    }
  });
});

describe("setWinner", () => {
  it.each([
    [6, 4, "p1"], [5, 7, "p2"], [7, 6, "p1"], [12, 10, "p1"], [70, 68, "p1"], [12, 13, "p2"],
    [6, 5, null], [3, 1, null], [6, 6, null], [8, 7, null], [0, 0, null],
  ] as const)("%i-%i → %s", (p1, p2, winner) => expect(setWinner({ p1, p2 })).toBe(winner));
});

describe("setTiebreak", () => {
  it.each([
    ["player 1 lost it: their points are the ones stored", { p1: 6, p2: 7, tb: 4 }, { loser: 4 }],
    ["player 1 lost a long one", { p1: 6, p2: 7, tb: 13 }, { loser: 13 }],
    ["player 1 won past 7: the margin is two", { p1: 7, p2: 6, tb: 10 }, { loser: 8 }],
    ["player 1 won with 7: the loser had 0 to 5, unknown", { p1: 7, p2: 6, tb: 7 }, { loser: null }],
    ["both sides stored", { p1: 7, p2: 6, tb: 7, tb2: 3 }, { loser: 3 }],
    // only player 2's points stored (a set turned round by ingest/repair.ts): the same rules, seen from the other side
    ["player 2 lost it: their points are the ones stored", { p1: 7, p2: 6, tb2: 4 }, { loser: 4 }],
    ["player 2 won past 7: the margin is two", { p1: 6, p2: 7, tb2: 10 }, { loser: 8 }],
    ["player 2 won with 7: the loser had 0 to 5, unknown", { p1: 6, p2: 7, tb2: 7 }, { loser: null }],
    ["neither side stored", { p1: 7, p2: 6 }, { loser: null }],
    ["no tiebreak", { p1: 7, p2: 5 }, null],
    ["still being played", { p1: 6, p2: 6, tb: 3, tb2: 2 }, null],
  ] as const)("%s", (_n, set, expected) => expect(setTiebreak([set], 0)).toEqual(expected));

  // player 1 won 7-6 with 10 points and nothing else is known
  const OLD = { p1: 7, p2: 6, tb: 10 }, A = { p1: 6, p2: 4 }, B = { p1: 4, p2: 6 };
  it.each([
    ["a third set that decided it is played to 10: the loser had 0 to 8", [A, B, OLD], null],
    ["so is a fifth", [A, B, B, A, OLD], null],
    ["a second set is not", [B, OLD, A], 8],
    ["nor a third with two more to come", [A, B, OLD, B, A], 8],
    ["nor a third that wins it in straight sets", [A, A, OLD], 8],
    ["past 10 the margin is two there as well", [A, B, { ...OLD, tb: 12 }], 10],
    ["and a stored answer is never doubted", [A, B, { ...OLD, tb2: 3 }], 3],
  ] as const)("%s", (_n, score, loser) => expect(setTiebreak([...score], score.findIndex((s) => s.p2 === 6 && s.p1 === 7))).toEqual({ loser }));

  it("doubts a deciding set won with 10 whichever player's points are the ones stored", () => {
    expect(setTiebreak([A, B, { p1: 6, p2: 7, tb2: 10 }], 2)).toEqual({ loser: null });
    expect(setTiebreak([B, { p1: 6, p2: 7, tb2: 10 }, A], 1)).toEqual({ loser: 8 });
  });
});

describe("a slot code is not a player", () => {
  const nobody = (name: string, more: Partial<Player> = {}): Player => player(name.trim().toLowerCase(), { name, ...more });

  it("knows the codes of a slot nobody holds, with and without the W of 'winner of'", () => {
    for (const code of ["R64P3", "R16P1", "Qf1", "QF4", "SF2", "F1", "WQF3", "WSF1", "wsf2", "WR16P5", "WF1"])
      expect(PLACEHOLDER_TEAM_NAME.test(code), code).toBe(true);
    for (const name of ["Wu Yibing", "W", "Fils", "Wolf J.", "SF", "WSF", "F", "R64", "Zhang Z.", "WSF1 Smith"])
      expect(PLACEHOLDER_TEAM_NAME.test(name), name).toBe(false);
  });

  it("takes a code for a placeholder only while nothing else makes it a person", () => {
    expect(isPlaceholderPlayer(nobody("WSF1"))).toBe(true);
    expect(isPlaceholderPlayer(nobody(" WQF3 "))).toBe(true);
    expect(isPlaceholderPlayer(nobody("WSF1", { country: "KOR" }))).toBe(false);
    expect(isPlaceholderPlayer(nobody("WSF1", { seed: 4 }))).toBe(false);
    expect(isPlaceholderPlayer(nobody("WSF1", { ranking: 80 }))).toBe(false);
    expect(isPlaceholderPlayer(nobody("Jannik Sinner"))).toBe(false);
  });

  it("takes placeholders out of a draw: gone from its players, their sides left open, everything else as it was", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 3, completedRounds: 2 });
    const final = s.matches["2-0"], semi = s.matches["1-1"], kept = semi.p1;
    s.players.wsf1 = nobody("WSF1");
    s.players.wsf2 = nobody("WSF2");
    Object.assign(final, { p1: "wsf1", p2: "wsf2" });
    semi.p2 = "wsf2";
    const clean = withoutPlaceholders(s);
    expect(Object.keys(clean.players).sort()).toEqual(Object.keys(s.players).filter((id) => !id.startsWith("wsf")).sort());
    expect(clean.matches["2-0"]).toMatchObject({ p1: null, p2: null, status: final.status });
    expect(clean.matches["1-1"]).toMatchObject({ p1: kept, p2: null });
    expect(clean.matches["0-0"]).toBe(s.matches["0-0"]);            // a match without one is not copied
    expect(s.matches["2-0"].p1).toBe("wsf1");                        // and what was read is not written to
    expect(JSON.stringify(clean)).not.toMatch(/WSF\d/);
  });

  it("gives nobody a win: a result that names a placeholder's side names no winner", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 3 });
    const m = s.matches["0-1"];
    s.players.r64p3 = nobody("R64P3");
    Object.assign(m, { p1: "r64p3", winner: "p1" });
    expect(withoutPlaceholders(s).matches["0-1"]).toMatchObject({ p1: null, p2: m.p2, winner: null });
    Object.assign(m, { winner: "p2" }); // the person on the other side keeps theirs
    expect(withoutPlaceholders(s).matches["0-1"]).toMatchObject({ p1: null, winner: "p2" });
  });

  it("hands back the very same draw when it has none", () => {
    const s = makeSyntheticSnapshot({ tour: "WTA", drawSize: 8, seed: 5 });
    expect(withoutPlaceholders(s)).toBe(s);
  });
});

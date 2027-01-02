import { describe, expect, it } from "vitest";
import { player } from "../src/fixtures/entities";
import type { Player, Snapshot } from "../src/model";
import { fillEntries, parseQualifyingCsv, parseScore, qualifyingFor, qualifyingSummary } from "./qualifying";

// The two sources order their columns differently (TML has `indoor`, and its rankings sit beside the
// player); both are read by header.
const TML = "tourney_id,tourney_name,surface,draw_size,tourney_level,indoor,tourney_date,match_num,winner_id,winner_seed,winner_entry,winner_name,winner_hand,winner_ht,winner_ioc,winner_age,winner_rank,winner_rank_points,loser_id,loser_seed,loser_entry,loser_name,loser_hand,loser_ht,loser_ioc,loser_age,loser_rank,loser_rank_points,score,best_of,round,minutes";
const ARCHIVE = "tourney_id,tourney_name,surface,draw_size,tourney_level,tourney_date,match_num,winner_id,winner_seed,winner_entry,winner_name,winner_hand,winner_ht,winner_ioc,winner_age,loser_id,loser_seed,loser_entry,loser_name,loser_hand,loser_ht,loser_ioc,loser_age,score,best_of,round,minutes";

interface Row { event?: string; round: string; w: string; l: string; score?: string; min?: number | ""; wSeed?: number | ""; lSeed?: number | ""; wIoc?: string; lIoc?: string }
const tml = (rows: Row[]): string => [TML, ...rows.map((r, i) =>
  `2025-540,${r.event ?? "Wimbledon"},Grass,128,G,O,20250630,${i + 1},W${i},${r.wSeed ?? ""},,${r.w},R,185,${r.wIoc ?? "USA"},25.1,120,500,` +
  `L${i},${r.lSeed ?? ""},,${r.l},R,185,${r.lIoc ?? "FRA"},26.2,150,400,${r.score ?? "6-4 6-4"},3,${r.round},${r.min ?? 80}`)].join("\n");
const archive = (rows: Row[]): string => [ARCHIVE, ...rows.map((r, i) =>
  `2025-540,${r.event ?? "Wimbledon"},Grass,128,G,20250630,${700 + i},${1000 + i},${r.wSeed ?? ""},,${r.w},R,,${r.wIoc ?? "USA"},25.1,` +
  `${2000 + i},${r.lSeed ?? ""},,${r.l},R,,${r.lIoc ?? "FRA"},26.2,${r.score ?? "6-4 6-4"},3,${r.round},${r.min ?? 80}`)].join("\n");

const draw = (players: Player[], over: Partial<Snapshot["tournament"]> = {}): Snapshot => ({
  tour: "ATP",
  tournament: { slam: "wimbledon", name: "Wimbledon", year: 2025, surface: "Grass", sofaUniqueTournamentId: 1, sofaSeasonId: 1, drawSize: 128, ...over },
  players: Object.fromEntries(players.map((p) => [p.id, p])), matches: {}, rounds: [], generatedAt: "2025-07-14T00:00:00Z",
} as unknown as Snapshot);
const entrant = (id: string, name: string, over: Partial<Player> = {}): Player => player(id, { name, country: "USA", ...over });

/** One qualifying section of three rounds: Ann beats Bea, Cy and Dee; Dee had beaten Eve and Fay. */
const SECTION: Row[] = [
  { round: "Q1", w: "Ann Archer", l: "Bea Bond", wSeed: 3 },
  { round: "Q1", w: "Dee Dunn", l: "Eve Ellis", lSeed: 19 },
  { round: "Q2", w: "Ann Archer", l: "Cy Cole", wSeed: 3, score: "7-6(4) 6-7(5) 6-4", min: 151 },
  { round: "Q2", w: "Dee Dunn", l: "Fay Ford" },
  { round: "Q3", w: "Ann Archer", l: "Dee Dunn", wSeed: 3, lIoc: "GER" },
];

describe("parseScore", () => {
  it("reads sets from the winner's side, with the tiebreak loser's points on whoever lost the tiebreak", () => {
    expect(parseScore("7-6(4) 6-7(5) 6-4")).toEqual([{ p1: 7, p2: 6, tb2: 4 }, { p1: 6, p2: 7, tb: 5 }, { p1: 6, p2: 4 }]);
  });
  it("leaves out what is not a set", () => {
    expect(parseScore("6-3 4-1 RET")).toEqual([{ p1: 6, p2: 3 }, { p1: 4, p2: 1 }]);
    expect(parseScore("W/O")).toEqual([]);
  });
});

describe("parseQualifyingCsv", () => {
  it("keeps the qualifying rounds of every event, and nothing of a main draw", () => {
    const rows = parseQualifyingCsv(tml([...SECTION, { round: "R32", w: "Main One", l: "Main Two" }, { event: "Halle", round: "Q1", w: "Gus Gray", l: "Hal Hart" }]));
    expect(rows.map((r) => `${r.tourney} ${r.round}`)).toEqual(["wimbledon 1", "wimbledon 1", "wimbledon 2", "wimbledon 2", "wimbledon 3", "halle 1"]);
    expect(rows[0]).toMatchObject({ winner: { id: null, name: "Ann Archer", country: "USA", seed: 3 }, loser: { name: "Bea Bond", seed: null }, minutes: 80 });
  });
  it("reads either source's column order by its header", () => {
    const [a] = parseQualifyingCsv(tml(SECTION)), [b] = parseQualifyingCsv(archive(SECTION));
    expect(b).toEqual(a);
  });
  it("has no time for a match without minutes, or with impossible ones", () => {
    const rows = parseQualifyingCsv(tml([{ round: "Q1", w: "A B", l: "C D", min: "" }, { round: "Q1", w: "E F", l: "G H", min: 9000 }]));
    expect(rows.map((r) => r.minutes)).toEqual([null, null]);
  });
  it("gives nothing for a file without the columns", () => {
    expect(parseQualifyingCsv("a,b,c\n1,2,3")).toEqual([]);
  });
});

describe("qualifyingFor", () => {
  it("is undefined, never an empty list, when the season has none of the event", () => {
    expect(qualifyingFor(parseQualifyingCsv(tml([{ event: "Halle", round: "Q1", w: "Gus Gray", l: "Hal Hart" }])), draw([]))).toBeUndefined();
    expect(qualifyingFor([], draw([]))).toBeUndefined();
  });

  it("keeps the event's own rows, first round first, and counts its rounds", () => {
    const rows = parseQualifyingCsv(tml([{ event: "Halle", round: "Q1", w: "Gus Gray", l: "Hal Hart" }, ...[...SECTION].reverse()]));
    const q = qualifyingFor(rows, draw([]))!;
    expect(q.map((m) => m.round)).toEqual([1, 1, 2, 2, 3]);
    expect(q.every((m) => m.rounds === 3)).toBe(true);
    expect(q.find((m) => m.round === 2 && m.winner.name === "Ann Archer")).toEqual({
      round: 2, rounds: 3, status: "finished", durationSec: 151 * 60,
      winner: { id: null, name: "Ann Archer", country: "USA", seed: 3 }, loser: { id: null, name: "Cy Cole", country: "FRA", seed: null },
      score: [{ p1: 7, p2: 6, tb2: 4 }, { p1: 6, p2: 7, tb: 5 }, { p1: 6, p2: 4 }],
    });
  });

  it("finds the event by any name the files give it", () => {
    const rows = parseQualifyingCsv(archive([{ event: "Us Open", round: "Q1", w: "A B", l: "C D" }, { event: "Halle", round: "Q1", w: "E F", l: "G H" }]));
    expect(qualifyingFor(rows, draw([], { slam: "us-open", name: "US Open" }))).toHaveLength(1);
    expect(qualifyingFor(rows, draw([], { slam: "halle", name: "Halle" }))).toHaveLength(1); // a tour event: by its own name
  });

  it("takes an event of two rounds as two rounds: the second decides who qualifies", () => {
    const rows = parseQualifyingCsv(tml([
      { event: "Halle", round: "Q1", w: "Ann Archer", l: "Bea Bond" }, { event: "Halle", round: "Q2", w: "Ann Archer", l: "Cy Cole" },
    ]));
    const q = qualifyingFor(rows, draw([entrant("7", "Ann Archer", { entry: "Q" })], { slam: "halle", name: "Halle", tier: "250" }))!;
    expect(q.map((m) => [m.round, m.rounds])).toEqual([[1, 2], [2, 2]]);
    expect(qualifyingSummary(q)).toBe("2 matches over 2 rounds, 1 qualifiers (1 found in the draw), 0 lucky losers");
  });

  it("never takes the round a Grand Slam has reached for its final one: three rounds, and nobody has qualified before the third", () => {
    const rows = parseQualifyingCsv(tml([{ round: "Q1", w: "Alison Van Uytvanck", l: "Bea Bond" }, { round: "Q2", w: "Alison Van Uytvanck", l: "Cy Cole" }]));
    const q = qualifyingFor(rows, draw([entrant("3", "A. van Uytvanck")]))!;
    expect(q.map((m) => [m.round, m.rounds])).toEqual([[1, 3], [2, 3]]);
    expect(q.map((m) => m.winner.id)).toEqual([null, null]); // the looser match is for a qualifier, and she is not one yet
    expect(qualifyingSummary(q)).toBe("2 matches over 3 rounds, 0 qualifiers (0 found in the draw), 0 lucky losers");
  });

  it("keeps nothing of another event until the file shows it is over", () => {
    const halle = draw([], { slam: "halle", name: "Halle", tier: "250" });
    const q1: Row[] = [{ event: "Halle", round: "Q1", w: "Ann Archer", l: "Bea Bond" }, { event: "Halle", round: "Q1", w: "Dee Dunn", l: "Eve Ellis" }];
    expect(qualifyingFor(parseQualifyingCsv(tml(q1)), halle)).toBeUndefined(); // one round: the first of two, or all there is
    const half: Row[] = [...q1, { event: "Halle", round: "Q2", w: "Ann Archer", l: "Cy Cole" }];
    expect(qualifyingFor(parseQualifyingCsv(tml(half)), halle)).toBeUndefined(); // Dee has a second round still to play
    const done: Row[] = [...half, { event: "Halle", round: "Q2", w: "Dee Dunn", l: "Fay Ford" }];
    expect(qualifyingFor(parseQualifyingCsv(tml(done)), halle)!.map((m) => m.rounds)).toEqual([2, 2, 2, 2]);
  });

  it("gives a seed with a bye only the rounds they played", () => {
    // Cy had no first-round match: the first row with Cy in it is round 2
    const q = qualifyingFor(parseQualifyingCsv(tml(SECTION)), draw([]))!;
    expect(q.filter((m) => [m.winner.name, m.loser.name].includes("Cy Cole")).map((m) => m.round)).toEqual([2]);
  });

  it("marks a retirement, with the sets that were played, and a walkover, with none", () => {
    const rows = parseQualifyingCsv(tml([
      { round: "Q1", w: "Ann Archer", l: "Bea Bond", score: "6-3 4-1 RET", min: 52 },
      { round: "Q1", w: "Dee Dunn", l: "Eve Ellis", score: "W/O", min: "" },
      { round: "Q1", w: "Gus Gray", l: "Hal Hart", score: "4-6 5-6 RET", min: 70 },
    ]));
    const q = qualifyingFor(rows, draw([]))!;
    expect(q[0]).toMatchObject({ status: "retired", score: [{ p1: 6, p2: 3 }, { p1: 4, p2: 1 }], durationSec: 52 * 60 });
    expect(q[1]).toMatchObject({ status: "walkover", score: null, durationSec: null });
    expect(q[2]).toMatchObject({ status: "retired", score: [{ p1: 4, p2: 6 }, { p1: 5, p2: 6 }] }); // the winner was behind
  });

  it("gives a qualifier and a lucky loser their place in the draw, on every one of their rows", () => {
    const q = qualifyingFor(parseQualifyingCsv(tml(SECTION)), draw([
      entrant("7", "Ann Archer", { entry: "Q" }), entrant("9", "Dee Dunn", { entry: "LL", country: "DEU" }), entrant("1", "Main One"),
    ]))!;
    expect(q.map((m) => [m.winner.id, m.loser.id])).toEqual([["7", null], ["9", null], ["7", null], ["9", null], ["7", "9"]]);
    expect(qualifyingSummary(q)).toBe("5 matches over 3 rounds, 1 qualifiers (1 found in the draw), 1 lucky losers");
  });

  it("knows a lucky loser by their name alone, whatever the draw calls their entry and whichever round they lost in", () => {
    const q = qualifyingFor(parseQualifyingCsv(tml(SECTION)), draw([entrant("4", "Fay Ford")]))!; // lost in round 2, no entry code (#206)
    expect(q[3].loser.id).toBe("4");
  });

  it("writes a country as the draw does: the draw's own for its players, ISO for the rest", () => {
    const q = qualifyingFor(parseQualifyingCsv(tml([
      { round: "Q1", w: "Ann Archer", l: "Bea Bond", wIoc: "RUS", lIoc: "CHI" },
      { round: "Q1", w: "Dee Dunn", l: "Eve Ellis", wIoc: "SUI", lIoc: "FRA" },
    ])), draw([entrant("7", "Ann Archer", { country: "ESP" })]))!;
    expect(q.map((m) => [m.winner.country, m.loser.country])).toEqual([["ESP", "CHL"], ["CHE", "FRA"]]);
  });

  describe("names the sources spell differently", () => {
    const final = (w: string, wIoc = "USA"): Row[] => [{ round: "Q1", w, l: "Bea Bond", wIoc }, { round: "Q2", w, l: "Cy Cole", wIoc }];
    const idOf = (rows: Row[], players: Player[]): (string | null)[] =>
      qualifyingFor(parseQualifyingCsv(tml(rows)), draw(players, { tier: "250" }))!.map((m) => m.winner.id); // a finished event of two rounds

    it("accents, hyphens and the order of the words", () => {
      expect(idOf(final("Felix Auger Aliassime"), [entrant("1", "Félix Auger-Aliassime")])).toEqual(["1", "1"]);
      expect(idOf(final("Yunchaokete Bu"), [entrant("2", "Bu Yunchaokete")])).toEqual(["2", "2"]);
    });
    it("an initial for a given name, for a qualifier", () => {
      expect(idOf(final("Alison Van Uytvanck"), [entrant("3", "A. van Uytvanck")])).toEqual(["3", "3"]);
    });
    it("words added or dropped, for a player the draw marks as a qualifier", () => {
      expect(idOf(final("Martin Damm"), [entrant("4", "Martin Damm Jr", { entry: "Q" })])).toEqual(["4", "4"]);
      expect(idOf(final("Guiomar Maristany Zuleta De Reales"), [entrant("5", "Guiomar Maristany", { entry: "Q" })])).toEqual(["5", "5"]);
    });
    it("another transliteration, by country and initial, when one qualifier and one marked player are left", () => {
      expect(idOf(final("Anastasiya Soboleva", "UKR"), [entrant("6", "Anastasiia Sobolieva", { entry: "Q", country: "UKR" })])).toEqual(["6", "6"]);
      expect(idOf(final("Anastasiya Soboleva", "UKR"), [entrant("6", "Anastasiia Sobolieva", { country: "UKR" })])).toEqual([null, null]); // not marked
    });
    it("reads the file's country as the draw writes it before comparing the two", () => {
      expect(idOf(final("Yannik Hanfman", "GER"), [entrant("6", "Yannick Hanfmann", { entry: "Q", country: "DEU" })])).toEqual(["6", "6"]);
    });
    it("by country and initial, finds nobody where two marked players could be the one qualifier, or two qualifiers the one player", () => {
      const twoInDraw = [entrant("6", "Anastasiia Sobolieva", { entry: "Q", country: "UKR" }), entrant("7", "Anhelina Kalinina", { entry: "Q", country: "UKR" })];
      expect(idOf(final("Anastasiya Soboleva", "UKR"), twoInDraw)).toEqual([null, null]);
      const twoQualifiers: Row[] = [{ round: "Q2", w: "Anastasiya Soboleva", l: "Bea Bond", wIoc: "UKR" }, { round: "Q2", w: "Alina Shevchenko", l: "Cy Cole", wIoc: "UKR" }];
      expect(idOf(twoQualifiers, [entrant("6", "Anastasiia Sobolieva", { entry: "Q", country: "UKR" })])).toEqual([null, null]);
    });
    it("never gives a qualifier a namesake's place: not a player the draw marks otherwise, and not a seed where it marks nobody", () => {
      const kristyna = [...final("Kristyna Pliskova"), { round: "Q1", w: "Dee Dunn", l: "Eve Ellis" }, { round: "Q2", w: "Dee Dunn", l: "Fay Ford" }];
      // the draw has entry codes, and Karolina has none: she did not come through qualifying
      expect(idOf(kristyna, [entrant("8", "Karolina Pliskova", { seed: 3 }), entrant("9", "Dee Dunn", { entry: "Q" })])).toEqual([null, "9", null, "9"]);
      expect(idOf(kristyna, [entrant("8", "Karolina Pliskova"), entrant("9", "Dee Dunn", { entry: "Q" })])).toEqual([null, "9", null, "9"]);
      // no codes anywhere: a seed is still never a qualifier, an unseeded player may be
      expect(idOf(final("Kristyna Pliskova"), [entrant("8", "Karolina Pliskova", { seed: 3 })])).toEqual([null, null]);
      expect(idOf(final("Kristyna Pliskova"), [entrant("8", "K. Pliskova")])).toEqual(["8", "8"]);
      // marked as a qualifier, the same name by initial is hers
      expect(idOf(final("Kristyna Pliskova"), [entrant("8", "K. Pliskova", { entry: "Q" }), entrant("1", "Main One", { entry: "WC" })])).toEqual(["8", "8"]);
    });
    it("never gives a first-round loser a direct entrant's place for sharing a family name and an initial", () => {
      const q = qualifyingFor(parseQualifyingCsv(tml([{ round: "Q1", w: "Ann Archer", l: "Andrei Zverev" }, { round: "Q2", w: "Ann Archer", l: "Cy Cole" }])),
        draw([entrant("8", "Alexander Zverev", { seed: 3 })]))!;
      expect(q[0].loser.id).toBeNull();
    });
    it("finds nobody where two of the field, or two of the draw, could be meant", () => {
      const twoInField: Row[] = [{ round: "Q1", w: "Mischa Zverev", l: "Bea Bond" }, { round: "Q1", w: "Marko Zverev", l: "Cy Cole" }, { round: "Q2", w: "Mischa Zverev", l: "Marko Zverev" }];
      expect(idOf(twoInField, [entrant("1", "M. Zverev")])).toEqual([null, null, null]);
      expect(idOf(final("M. Zverev"), [entrant("1", "Mischa Zverev"), entrant("2", "Marko Zverev")])).toEqual([null, null]);
    });
    it("gives one place in the draw to one person only", () => {
      const q = qualifyingFor(parseQualifyingCsv(tml([{ round: "Q1", w: "Ann Archer", l: "A. Archer" }, { round: "Q2", w: "Ann Archer", l: "Cy Cole" }])),
        draw([entrant("7", "Ann Archer", { entry: "Q" })]))!;
      expect(q[0]).toMatchObject({ winner: { id: "7" }, loser: { id: null } });
    });
  });
});

describe("fillEntries", () => {
  const filled = (players: Player[], rows = SECTION): (string | null)[] => {
    const snap = draw(players);
    snap.qualifying = qualifyingFor(parseQualifyingCsv(tml(rows)), snap);
    fillEntries(snap);
    return Object.values(snap.players).map((p) => p.entry);
  };
  const dee = (over: Partial<Player> = {}): Player => entrant("2", "Dee Dunn", { country: "DEU", ...over });
  it("marks the qualifier and the lucky loser of a draw without marks", () => {
    expect(filled([entrant("1", "Ann Archer"), dee(), entrant("3", "Main One")])).toEqual(["Q", "LL", null]);
  });
  it("leaves every mark the draw has", () => {
    expect(filled([entrant("1", "Ann Archer", { entry: "WC" }), dee({ entry: "Q" })])).toEqual(["WC", "Q"]);
  });
  it("marks nobody while a place is still being played for", () => {
    const other: Row[] = ["Gus Gray", "Hal Hart", "Ian Ives", "Jay Jude"].map((w, i) => ({ round: "Q1", w, l: `Lost ${"KLMN"[i]}` }));
    expect(filled([entrant("1", "Ann Archer"), dee()], [...SECTION, ...other])).toEqual([null, null]);
  });
});

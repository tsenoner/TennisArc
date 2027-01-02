import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Match, Snapshot } from "../src/model";
import { event, fixture, linesOf, row, rowsOfSnapshot } from "./fixtures/tour-rows";
import { BracketError, buildBracket, parseScore } from "./tour-bracket";
import { eventsOf, parseTourCsv, type TourRow } from "./tour-rows";

const SEED_DIR = fileURLToPath(new URL("../public/data/slams/", import.meta.url));
const slam = (year: number, file: string): Snapshot => JSON.parse(readFileSync(`${SEED_DIR}${year}/${file}`, "utf8")) as Snapshot;

const p = (id: string, seed: number | null = null) => ({ id, name: id, seed });
/** Eight players: seeds 1-4 and four unseeded. match_num runs against the draw on purpose. */
const EIGHT: TourRow[] = [
  row("F", p("s1", 1), p("s2", 2), { matchNum: 7, date: 20260111 }),
  row("SF", p("s2", 2), p("s3", 3), { matchNum: 5, date: 20260110 }),
  row("SF", p("s1", 1), p("s4", 4), { matchNum: 6, date: 20260110 }),
  row("QF", p("s3", 3), p("u3"), { matchNum: 1, date: 20260108 }),
  row("QF", p("s4", 4), p("u4"), { matchNum: 2, date: 20260108 }),
  row("QF", p("s2", 2), p("u2"), { matchNum: 3, date: 20260107 }),
  row("QF", p("s1", 1), p("u1"), { matchNum: 4, date: 20260105 }),
];
const pairs = (s: Snapshot): string[] => Object.values(s.matches).map((m) => `${m.roundIndex}:${[m.p1, m.p2].sort().join("~")}`).sort();

describe("parseScore", () => {
  it("reads sets from the winner's side and turns them to the side the winner sits on", () => {
    expect(parseScore("6-4 3-6 6-2", "p1")).toEqual([{ p1: 6, p2: 4 }, { p1: 3, p2: 6 }, { p1: 6, p2: 2 }]);
    expect(parseScore("6-4 3-6 6-2", "p2")).toEqual([{ p1: 4, p2: 6 }, { p1: 6, p2: 3 }, { p1: 2, p2: 6 }]);
  });

  it("gives a tiebreak both players' points: the bracket holds the set loser's", () => {
    // winner took the first 7-6(5): 7-5; lost the second 6-7(8): the winner of the match had 8, the other 10
    expect(parseScore("7-6(5) 6-7(8) 6-1", "p1")).toEqual([{ p1: 7, p2: 6, tb: 7, tb2: 5 }, { p1: 6, p2: 7, tb: 8, tb2: 10 }, { p1: 6, p2: 1 }]);
    expect(parseScore("7-6(5)", "p2")).toEqual([{ p1: 6, p2: 7, tb: 5, tb2: 7 }]);
  });

  it("keeps the games of a retirement, and has nothing for a walkover", () => {
    expect(parseScore("6-3 2-1 RET", "p1")).toEqual([{ p1: 6, p2: 3 }, { p1: 2, p2: 1 }]);
    expect(parseScore("W/O", "p1")).toBeNull();
    expect(parseScore("6-7(2) 7-6(4) [10-7]", "p1")?.[2]).toEqual({ p1: 10, p2: 7 });
  });
});

describe("buildBracket", () => {
  it("rebuilds who met whom from the chain of results, not from match_num", () => {
    const { snapshot: s, notes } = buildBracket(event(EIGHT));
    expect(notes).toEqual([]);
    expect(pairs(s)).toEqual(["0:s1~u1", "0:s2~u2", "0:s3~u3", "0:s4~u4", "1:s1~s4", "1:s2~s3", "2:s1~s2"]);
    // every later match holds the winners of the two matches that feed it, upper child on the upper line
    for (const m of Object.values(s.matches)) {
      if (m.roundIndex === 0) continue;
      const kid = (i: number): Match => s.matches[`${m.roundIndex - 1}-${m.slot * 2 + i}`];
      expect([m.p1, m.p2]).toEqual([0, 1].map((i) => kid(i)[kid(i).winner!]));
      expect(kid(0).nextMatchId).toBe(m.id);
    }
    expect(Object.values(s.matches).filter((m) => m.nextMatchId === null).map((m) => m.id)).toEqual(["2-0"]);
  });

  it("is the same draw whatever order the rows come in", () => {
    const a = buildBracket(event(EIGHT)).snapshot, b = buildBracket(event([...EIGHT].reverse())).snapshot;
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
  });

  it("puts seed 1 on the first line, 2 on the last, 3-4 on top of the second quarter and the bottom of the third", () => {
    const lines = linesOf(buildBracket(event(EIGHT)).snapshot);
    expect([lines.get("s1"), lines.get("s4"), lines.get("s3"), lines.get("s2")]).toEqual([1, 3, 6, 8]);
  });

  it("matches a published snapshot's shape", () => {
    const { snapshot: s } = buildBracket(event(EIGHT, { tier: "500", slug: "doha", name: "Doha" }));
    expect(s).toMatchObject({ schemaVersion: 2, generatedAt: "", tour: "ATP" });
    expect(s.tournament).toEqual({
      slam: "doha", name: "Doha", year: 2026, surface: "Hard", sofaUniqueTournamentId: 0, sofaSeasonId: 0, drawSize: 8,
      tier: "500", bestOf: 3, start: "2026-01-05", end: "2026-01-11", indoor: false, drawOrder: "rebuilt",
    });
    expect(s.rounds.map((r) => [r.index, r.name, r.size, r.matchIds.length])).toEqual([[0, "Quarterfinal", 8, 4], [1, "Semifinal", 4, 2], [2, "Final", 2, 1]]);
    const real = slam(2026, "atp-wimbledon.json");
    const keys = (m: Match): string[] => Object.keys(m).filter((k) => k !== "wasSuspended");
    expect(Object.keys(s.matches["0-0"])).toEqual(keys(real.matches["0-0"]));
    expect(Object.keys(Object.values(s.players)[0])).toEqual(Object.keys(Object.values(real.players)[0]));
    expect(Object.values(s.players)[0]).toMatchObject({ elo: null, birthdate: null, sofaSlug: null });
    expect(s.matches["0-0"]).toMatchObject({ status: "finished", durationSec: 5400, durationProvisional: false, live: null, sofaEventId: null });
  });

  it("gives a player whose first match is in the second round a first-round bye", () => {
    // six players on a sheet of eight: the top two seeds go straight to the semi-finals
    const rows = EIGHT.filter((r) => !(r.round === "QF" && (r.winner.id === "s1" || r.winner.id === "s2")));
    const { snapshot: s } = buildBracket(event(rows));
    expect(s.tournament.drawSize).toBe(8);
    const byes = Object.values(s.matches).filter((m) => m.status === "bye");
    expect(byes.map((m) => [m.id, m.p1, m.p2, m.winner, m.score, m.durationSec, m.stats])).toEqual([
      ["0-0", "s1", null, "p1", null, null, null], ["0-3", "s2", null, "p1", null, null, null],
    ]);
    expect(Object.keys(s.players).sort()).toEqual(["s1", "s2", "s3", "s4", "u3", "u4"]);
    expect(s.matches["1-0"]).toMatchObject({ p1: "s1", p2: "s4" });
  });

  it("marks a retirement and a walkover, and a walkover has no score and no time", () => {
    const rows = EIGHT.map((r) =>
      r.round === "F" ? { ...r, score: "6-3 2-1 RET" } : r.round === "SF" && r.winner.id === "s1" ? { ...r, score: "W/O", minutes: null } : r);
    const { snapshot: s } = buildBracket(event(rows));
    expect(s.matches["2-0"]).toMatchObject({ status: "retired", winner: "p1", score: [{ p1: 6, p2: 3 }, { p1: 2, p2: 1 }] });
    expect(s.matches["1-0"]).toMatchObject({ status: "walkover", winner: "p1", score: null, durationSec: null, stats: null });
  });

  it("turns the score and the stats to the side the winner sits on", () => {
    const rows = EIGHT.map((r) => (r.round === "QF" && r.winner.id === "s2" ? { ...r, score: "7-6(3) 6-2", aces: [9, 1] as [number, number], doubleFaults: [2, 4] as [number, number] } : r));
    const { snapshot: s } = buildBracket(event(rows));
    // seed 2 sits on the last line, so it is p2 of the last first-round match
    expect(s.matches["0-3"]).toMatchObject({
      p1: "u2", p2: "s2", winner: "p2", score: [{ p1: 6, p2: 7, tb: 3, tb2: 7 }, { p1: 2, p2: 6 }], stats: { aces: [1, 9], doubleFaults: [4, 2] },
    });
  });

  it("refuses an event whose final has not been played", () => {
    const err = (() => { try { buildBracket(event(EIGHT.filter((r) => r.round !== "F"))); } catch (e) { return e; } })();
    expect(err).toBeInstanceOf(BracketError);
    expect((err as BracketError).kind).toBe("in-progress");
  });

  it("refuses a chain with a hole that is not a first-round bye", () => {
    const sixteen = [...EIGHT, row("R16", p("s1", 1), p("x1")), row("R16", p("s2", 2), p("x2"))];
    // s3, s4 and the unseeded four have no R16 win: byes. Take a QF away and a semi-finalist has no way there.
    expect(buildBracket(event(sixteen)).snapshot.tournament.drawSize).toBe(16);
    const holed = sixteen.filter((r) => !(r.round === "QF" && r.winner.id === "s3"));
    expect(() => buildBracket(event(holed))).toThrowError(/s3 is in SF with no win in QF/);
  });

  it("is not put on a bigger sheet by a row from an earlier round that leads nowhere", () => {
    const { snapshot: s, notes } = buildBracket(event([...EIGHT, row("R16", p("zz"), p("yy"))]));
    expect([s.tournament.drawSize, Object.values(s.matches).filter((m) => m.status === "bye").length]).toEqual([8, 0]);
    expect(notes).toEqual(["1 row(s) lead nowhere in the draw and were left out"]);
  });

  it("refuses rows that skip a round, and a sheet the file's draw size contradicts", () => {
    const skipped = [EIGHT[0], ...EIGHT.filter((r) => r.round === "QF")]; // a final and quarter-finals, no semi-finals
    expect(() => buildBracket(event(skipped))).toThrowError(/won in QF and the results from the final down stop at F/);
    const noFirstRound = EIGHT.filter((r) => r.round !== "QF").map((r) => ({ ...r, drawSize: 8 }));
    expect(() => buildBracket(event(noFirstRound))).toThrowError(/a draw of 8 and its rows make a sheet of 4/);
  });

  it("claims a bye only while the draw has byes to give: a lost first-round row is not one", () => {
    // seven players named on a sheet of eight, and the file says the draw was eight: nobody had a bye
    const lostRow = EIGHT.filter((r) => !(r.round === "QF" && r.winner.id === "s2")).map((r) => ({ ...r, drawSize: 8 }));
    const { snapshot: s, notes } = buildBracket(event(lostRow));
    expect(Object.values(s.matches).filter((m) => m.status === "bye")).toEqual([]);
    expect(s.matches["0-3"]).toMatchObject({ p1: "s2", p2: null, status: "finished", winner: "p1", score: null, durationSec: null, stats: null });
    expect(notes).toEqual(["no QF result for s2, and the draw's 0 byes are taken: shown as through the round with opponent and score unknown, not as a bye"]);
    // a draw of six has two byes, and the seeds take them: the third player without a result has a lost row
    const six = EIGHT.filter((r) => !(r.round === "QF" && ["s1", "s2", "s3"].includes(r.winner.id))).map((r) => ({ ...r, drawSize: 6 }));
    const t = buildBracket(event(six)).snapshot;
    expect(Object.values(t.matches).filter((m) => m.roundIndex === 0).map((m) => [m.p1, m.status]).sort()).toEqual(
      [["s1", "bye"], ["s2", "bye"], ["s3", "finished"], ["s4", "finished"]]);
    // where the file names the sheet instead of the field, a single player without a result is not a bye
    const one = lostRow.map((r) => ({ ...r, drawSize: null }));
    expect(Object.values(buildBracket(event(one)).snapshot.matches).filter((m) => m.status === "bye")).toEqual([]);
    // and more lost rows than an accident explains is a file not ready to be read
    const many = [...EIGHT, row("R16", p("s1", 1), p("x1")), row("R16", p("s2", 2), p("x2"))].map((r) => ({ ...r, drawSize: 15 }));
    expect(() => buildBracket(event(many))).toThrowError(/too many rows are missing/);
  });

  it("puts a draw's best seed on the last line when that seed is 2: seed 1 withdrew, or the file gives him none", () => {
    const noOne = EIGHT.map((r) => ({ ...r, winner: r.winner.id === "s1" ? { ...r.winner, seed: null } : r.winner, loser: r.loser.id === "s1" ? { ...r.loser, seed: null } : r.loser }));
    const lines = linesOf(buildBracket(event(noOne)).snapshot);
    expect([lines.get("s2"), lines.get("s3"), lines.get("s4")]).toEqual([8, 6, 3]);
  });

  it("leaves out a row that leads nowhere, and does not date the event by it", () => {
    const stray = row("QF", p("zz"), p("yy"), { date: 20251201 });
    const { snapshot: s, notes } = buildBracket(event([...EIGHT, stray, EIGHT[3]]));
    expect(notes).toEqual(["1 row(s) lead nowhere in the draw and were left out"]);
    expect(s.players.zz).toBeUndefined();
    expect(s.tournament.start).toBe("2026-01-05");
  });

  it("derives the last day from the draw's length where every row carries the first day", () => {
    const sameDay = EIGHT.map((r) => ({ ...r, date: 20260105 }));
    expect(buildBracket(event(sameDay)).snapshot.tournament).toMatchObject({ start: "2026-01-05", end: "2026-01-11" });
  });

  const count = (s: Snapshot, status: string): number => Object.values(s.matches).filter((m) => m.status === status).length;
  const shape = (s: Snapshot): number[] => [s.tournament.drawSize, Object.keys(s.matches).length, count(s, "bye"), Object.keys(s.players).length];

  it("builds a season file's 32-draw and its 28-draws with four byes, whichever of the two draw_size names", () => {
    const { events } = eventsOf("ATP", parseTourCsv(fixture("2026.csv")));
    const [larkhaven, portMerrow, saltmere] = ["larkhaven", "port-merrow", "saltmere"].map((slug) => buildBracket(events.find((e) => e.slug === slug)!));
    expect(shape(larkhaven.snapshot)).toEqual([32, 31, 0, 32]);
    expect(shape(portMerrow.snapshot)).toEqual([32, 31, 4, 28]); // draw_size 28: the field
    expect(shape(saltmere.snapshot)).toEqual([32, 31, 4, 28]);   // draw_size 32: the sheet
    expect([larkhaven.notes, portMerrow.notes, saltmere.notes]).toEqual([[], [], []]);
    expect(larkhaven.snapshot.tournament).toMatchObject({ tier: "500", start: "2026-02-16", end: "2026-02-20", bestOf: 3 });
    expect([count(larkhaven.snapshot, "retired"), count(portMerrow.snapshot, "walkover")]).toEqual([1, 1]);
    const champion = larkhaven.snapshot.matches["4-0"];
    expect(larkhaven.snapshot.players[champion[champion.winner!]!].name).toBe("Arlo Alder-LK");
    // seed 1 on the first line; the byes hold one player each, as p1, and they are the four best seeds
    expect(linesOf(larkhaven.snapshot).get("LK01")).toBe(1);
    const byes = Object.values(portMerrow.snapshot.matches).filter((m) => m.status === "bye");
    expect(byes.every((m) => m.p1 && m.p2 === null && m.winner === "p1")).toBe(true);
    expect(byes.map((m) => portMerrow.snapshot.players[m.p1!].seed).sort()).toEqual([1, 2, 3, 4]);
  });

  it("does not turn the season file's lost first-round row into a fifth bye", () => {
    // Port Merrow as its own id holds it: the row filed under another event's id is not there
    const rows = parseTourCsv(fixture("2026.csv")).filter((r) => r.tourneyId === "2026-8998");
    const { snapshot: s, notes } = buildBracket(event(rows, { slug: "port-merrow" }));
    expect(shape(s)).toEqual([32, 31, 4, 27]);
    const lost = Object.values(s.matches).filter((m) => m.roundIndex === 0 && m.p2 === null && m.status !== "bye");
    expect(lost.map((m) => [s.players[m.p1!].name, m.status, m.winner, m.score])).toEqual([["Lars Alder-PM", "finished", "p1", null]]);
    expect(notes).toEqual(["no R32 result for Lars Alder-PM, and the draw's 4 byes are taken: shown as through the round with opponent and score unknown, not as a bye"]);
  });

  it("builds the women's 56-draw on a sheet of 64 with eight byes, countries as ISO codes", () => {
    const { events } = eventsOf("WTA", parseTourCsv(fixture("2026_wta.csv")));
    const s = buildBracket(events[0]).snapshot;
    expect([s.tournament.drawSize, Object.values(s.matches).filter((m) => m.status === "bye").length, Object.keys(s.players).length]).toEqual([64, 8, 56]);
    expect(s.rounds.map((r) => r.name)).toEqual(["Round of 64", "Round of 32", "Round of 16", "Quarterfinal", "Semifinal", "Final"]);
    expect(Object.values(s.players).every((pl) => /^[A-Z]{3}$/.test(pl.country))).toBe(true);
    expect(Object.values(s.players).some((pl) => ["SUI", "GER", "GRE", "NED", "CRO", "DEN", "LAT"].includes(pl.country))).toBe(false);
    expect(new Set(Object.values(s.players).map((pl) => pl.country))).toContain("CHE");
    // Quillby's best player has no seed in the file: seed 2 still ends the sheet, and is not put on line 1
    const quillby = buildBracket(events[1]).snapshot;
    expect(shape(quillby)).toEqual([32, 31, 2, 30]);
    expect(Object.values(quillby.players).filter((pl) => pl.seed === 1)).toEqual([]);
    expect([linesOf(quillby).get("204402"), linesOf(quillby).get("204401")]).toEqual([31, 1]);
  });
});

// The rule against reality. A Grand Slam snapshot holds the real draw sheet; fed through the builder as
// bare results (rowsOfSnapshot drops every position), its pairings must come back exactly and its seeds
// should come back on their real lines.
describe("the line order against real draws", () => {
  const seedsOnTheirLines = (real: Snapshot): { hit: number; of: number; rebuilt: Snapshot } => {
    const rebuilt = buildBracket(event(rowsOfSnapshot(real))).snapshot;
    const was = linesOf(real), is = linesOf(rebuilt);
    const seeded = Object.values(real.players).filter((pl) => pl.seed !== null && was.has(pl.id));
    return { hit: seeded.filter((pl) => was.get(pl.id) === is.get(pl.id)).length, of: seeded.length, rebuilt };
  };

  it.each([
    [2026, "atp-wimbledon.json", 32], [2026, "wta-roland-garros.json", 32], [2025, "atp-us-open.json", 32],
  ])("%i %s: every pairing, and all %i seeds on their real lines", (year, file, seeds) => {
    const real = slam(year, file);
    const { hit, of, rebuilt } = seedsOnTheirLines(real);
    expect(pairs(rebuilt)).toEqual(pairs(real));
    expect([hit, of]).toEqual([seeds, seeds]);
  });

  it("across every complete slam in the seed, at least 95 in 100 seeds land on their real line", () => {
    let hit = 0, of = 0, draws = 0;
    const holed: string[] = [];
    for (const year of readdirSync(SEED_DIR)) {
      for (const file of readdirSync(`${SEED_DIR}${year}`)) {
        const real = slam(Number(year), file);
        if (real.tournament.drawOrder) continue;
        try {
          const r = seedsOnTheirLines(real);
          hit += r.hit; of += r.of; draws++;
        } catch (err) {
          // a published snapshot with a match that has no winner: its chain of results has a hole, and the
          // builder says so instead of inventing a branch
          if (!(err instanceof BracketError)) throw err;
          holed.push(`${year}/${file}`);
        }
      }
    }
    expect(draws).toBeGreaterThan(50);
    expect(holed.length).toBeLessThanOrEqual(4); // three with a match that has no winner, one with 30 first-round matches without one
    expect(hit / of).toBeGreaterThan(0.95);
  });
});

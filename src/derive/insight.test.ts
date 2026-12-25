import { describe, expect, it } from "vitest";
import { matchInsight, scoreLine } from "./insight";
import { makeSyntheticSnapshot } from "../fixtures/synthetic";

describe("matchInsight", () => {
  it("derives upset + comeback + tiebreak badges, and who the ratings favoured", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 4, seed: 1 });
    const m = s.matches["0-0"];
    const win = m.winner === "p1" ? m.p1! : m.p2!;
    const lose = m.winner === "p1" ? m.p2! : m.p1!;
    s.players[win] = { ...s.players[win], elo: { overall: 1800, hard: 1800, clay: 1800, grass: 1800 } };
    s.players[lose] = { ...s.players[lose], elo: { overall: 2000, hard: 2000, clay: 2000, grass: 2000 } };
    // winner dropped the first set, then a tiebreak set
    s.matches["0-0"] = { ...m, score: [{ p1: 4, p2: 6 }, { p1: 7, p2: 6, tb: 5 }, { p1: 6, p2: 3 }] };
    if (m.winner === "p2") s.matches["0-0"].score = [{ p1: 6, p2: 4 }, { p1: 6, p2: 7, tb: 5 }, { p1: 3, p2: 6 }];
    const ins = matchInsight(s, s.matches["0-0"], 1_700_000_000);
    expect(ins.upset).toBe(true);
    expect(ins.badges).toContain("From a set down");
    expect(ins.badges.some((b) => /tiebreak/.test(b))).toBe(true);
    expect(ins.favourite).toEqual({ side: m.winner === "p1" ? "p2" : "p1", pct: 76 }); // 2000 v 1800
  });
});

describe("matchInsight — scheduled", () => {
  const NOW = 1_700_000_000;

  it("uses the passed wall-clock now — a stale generatedAt never gates the display", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 1, completedRounds: 0 });
    s.generatedAt = new Date((NOW - 12 * 3600) * 1000).toISOString(); // half-day-old snapshot
    s.matches["0-0"] = { ...s.matches["0-0"], status: "scheduled", winner: null,
      scheduledStart: NOW + 2 * 3600, scheduledPrecise: true, scheduledCourt: "Centre Court" };
    expect(matchInsight(s, s.matches["0-0"], NOW).scheduled)
      .toEqual({ start: NOW + 2 * 3600, court: "Centre Court" });
  });

  it("surfaces a far-future placeholder date as coarse", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 1, completedRounds: 0 });
    s.matches["0-0"] = { ...s.matches["0-0"], status: "scheduled", winner: null, scheduledStart: NOW + 5 * 86400 };
    expect(matchInsight(s, s.matches["0-0"], NOW).scheduled)
      .toEqual({ start: NOW + 5 * 86400, court: null });
  });
});

describe("matchInsight — venue day and live", () => {
  it("hides a nominal slot once the venue's day is over, and reports live only for a live match", () => {
    const noon = Date.UTC(2026, 5, 15, 12) / 1000;
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 1, completedRounds: 0 });
    s.tournament.slam = "australian-open"; // midnight in Melbourne is 14:00 UTC
    Object.assign(s.matches["0-0"], { scheduledStart: noon, flash: { id: "f", homeIsP1: false } });
    const at = (sec: number) => matchInsight(s, s.matches["0-0"], sec);
    expect(at(noon).scheduled).not.toBeNull();
    expect(at(noon + 3 * 3600).scheduled).toBeNull();
    expect(at(noon).live).toBeNull();
    s.matches["0-0"].status = "live";
    expect(at(noon).live).not.toBeNull();
  });
});

describe("matchInsight — a match cut short, or a status that lags", () => {
  const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 4, seed: 1 });
  const badges = (o: object) => matchInsight(s, { ...s.matches["0-0"], winner: "p1", ...o }, 0).badges;
  it("counts no unfinished set as won: neither a comeback nor straight sets", () => {
    expect(badges({ status: "retired", score: [{ p1: 6, p2: 4 }, { p1: 3, p2: 1 }] })).toEqual([]);
    expect(badges({ status: "retired", score: [{ p1: 1, p2: 3 }] })).toEqual([]);
    expect(badges({ status: "finished", score: [{ p1: 6, p2: 4 }, { p1: 6, p2: 1 }] })).toEqual(["Straight sets"]);
  });
  it("reads as finished once it has a winner, whatever the status still says", () => {
    const m = { ...s.matches["0-0"], winner: "p1" as const, status: "live" as const, flash: { id: "f", homeIsP1: true } };
    expect(matchInsight(s, m, 0)).toMatchObject({ status: "finished", live: null });
  });
});

describe("matchInsight — favourite", () => {
  it("is unknown, and so is an upset, when either player has no rating", () => {
    const s = makeSyntheticSnapshot({ tour: "ATP", drawSize: 4, seed: 1 });
    delete (s.players[s.matches["0-0"].p1!] as { elo?: unknown }).elo;
    const ins = matchInsight(s, s.matches["0-0"], 1_700_000_000);
    expect(ins.favourite).toBeNull();
    expect(ins.upset).toBe(false);
  });
});

describe("scoreLine", () => {
  it("reads from either side, bracketing the tiebreak loser's points", () => {
    const score = [{ p1: 6, p2: 4 }, { p1: 6, p2: 7, tb: 5 }];
    expect(scoreLine(score, "p1")).toBe("6-4 6-7(5)");
    expect(scoreLine(score, "p2")).toBe("4-6 7-6(5)");
    expect(scoreLine(null, "p1")).toBe("");
  });
});

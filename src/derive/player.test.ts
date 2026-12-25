import { describe, expect, it } from "vitest";
import { ageOn, birthdayInWindow, formatBirthday, projectFavorite, surfaceElo, winProbability } from "./player";
import { player } from "../fixtures/entities";
import type { Player } from "../model";

const mkPlayer = (o: Partial<Player>): Player => player("x", o);

describe("surfaceElo", () => {
  it("picks the slam surface, falling back to overall then null", () => {
    const p = mkPlayer({ elo: { overall: 2000, hard: 2100, clay: 1900, grass: 1800 } });
    expect(surfaceElo(p, "Clay")).toBe(1900);
    expect(surfaceElo(p, "Grass")).toBe(1800);
    expect(surfaceElo(p, "Hard")).toBe(2100);
    expect(surfaceElo(mkPlayer({ elo: { overall: 2000, hard: null, clay: null, grass: null } }), "Clay")).toBe(2000);
    expect(surfaceElo(mkPlayer({ elo: null }), "Clay")).toBeNull();
  });
  it("recognises the long surface names SofaScore uses", () => {
    const p = mkPlayer({ elo: { overall: 1, hard: 2, clay: 3, grass: 4 } });
    expect(["Hardcourt outdoor", "Red clay", "Natural grass"].map((s) => surfaceElo(p, s))).toEqual([2, 3, 4]);
  });
});

describe("projectFavorite", () => {
  const players: Record<string, Player> = {
    a: mkPlayer({ id: "a", seed: 5, ranking: 20, elo: { overall: 1900, hard: 1900, clay: 2200, grass: 1900 } }),
    b: mkPlayer({ id: "b", seed: 1, ranking: 2, elo: { overall: 2100, hard: 2100, clay: 2000, grass: 2100 } }),
    c: mkPlayer({ id: "c", seed: null, ranking: 50, elo: null }),
    d: mkPlayer({ id: "d", seed: null, ranking: 80, elo: null }),
  };
  it("favours higher SURFACE elo (clay specialist beats higher overall seed)", () => {
    expect(projectFavorite(players, "a", "b", "Clay")).toBe("a"); // a clay 2200 > b clay 2000
    expect(projectFavorite(players, "a", "b", "Hard")).toBe("b"); // b hard 2100 > a hard 1900
  });
  it("falls back to ranking then seed when elo is missing", () => {
    expect(projectFavorite(players, "c", "d", "Clay")).toBe("c"); // c rank 50 < d rank 80
  });
  it("lets a ranking outweigh a seed, and a seed decide when neither is ranked", () => {
    const favourite = (a: Partial<Player>, b: Partial<Player>) =>
      projectFavorite({ a: player("a", a), b: player("b", b) }, "a", "b", "Clay");
    expect(favourite({ seed: 1, ranking: 50 }, { seed: 9, ranking: 2 })).toBe("b");
    expect(favourite({ ranking: 40 }, { ranking: 12 })).toBe("b");
    expect(favourite({ seed: 9 }, { seed: 2 })).toBe("b");
  });
  it("handles null participants (TBD)", () => {
    expect(projectFavorite(players, null, "b", "Clay")).toBe("b");
    expect(projectFavorite(players, "a", null, "Clay")).toBe("a");
    expect(projectFavorite(players, null, null, "Clay")).toBeNull();
  });
});

describe("winProbability", () => {
  it("is 0.5 for equal elo and rises with the gap", () => {
    expect(winProbability(2000, 2000)).toBe(0.5);
    expect(winProbability(2200, 2000)).toBeCloseTo(0.7597, 3);
    expect(winProbability(2000, 2200)).toBeCloseTo(0.2403, 3);
    expect(winProbability(2300, 2000)).toBeGreaterThan(winProbability(2200, 2000));
    expect(winProbability(2200, 2000) + winProbability(2000, 2200)).toBeCloseTo(1, 12);
  });
});

describe("age + birthday helpers", () => {
  it("ageOn computes integer age as of a date", () => {
    expect(ageOn("1987-05-22", "2026-06-07")).toBe(39);
    expect(ageOn("1987-05-22", "2026-05-21")).toBe(38); // before birthday that year
    expect(ageOn(null, "2026-06-07")).toBeNull();
  });
  it("birthdayInWindow detects a birthday within N days before the reference", () => {
    expect(birthdayInWindow("2000-05-28", "2026-06-07", 16)).toBe(true);  // 28 May within ~2wk before 7 Jun
    expect(birthdayInWindow("2000-01-01", "2026-06-07", 16)).toBe(false);
    expect(birthdayInWindow(null, "2026-06-07", 16)).toBe(false);
  });
  it("formatBirthday gives a short day-month label", () => {
    expect(formatBirthday("1987-05-22")).toBe("22 May");
    expect(formatBirthday(null)).toBe("");
  });
});

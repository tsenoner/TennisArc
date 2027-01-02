import { describe, it, test, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { player as entity } from "../src/fixtures/entities";
import type { Player } from "../src/model";
import {
  kFactor,
  resolveSurfaceElo,
  EloEngine,
  computeRatingsAsOfSorted,
  computeRatingsAtCutoffs,
  openGapDock,
  applyHistoricalElo,
  activeLayoffDays,
  DEFAULT_ELO_CONFIG,
  replayMeta,
  type EloConfig,
  type LayoffDock,
} from "./historical-elo";
import { parseEloMatchesCsv, sortEloRows, withAliases, type EloMatchRow } from "./elo-rows";

const csv = readFileSync(resolve(__dirname, "fixtures/elo-matches-sample.csv"), "utf8");
const rows = parseEloMatchesCsv(csv);

const player = (id: string, name: string): Player => entity(id, { name });

const row = (over: Partial<EloMatchRow>): EloMatchRow => ({
  tourneyName: "Test", tourneyDate: 20000101, surface: null,
  winnerId: "w", loserId: "l", winnerName: "Win Ner", loserName: "Lo Ser",
  round: "F", level: "A", ...over,
});

/** The replay on rows in any order; the real callers load theirs sorted. */
const ratingsAsOf = (r: EloMatchRow[], cutoff: number, config?: EloConfig) =>
  computeRatingsAsOfSorted(sortEloRows(r), cutoff, config);

/** The dock for one layoff, with no earlier one to combine it with. */
const firstDock = (dock: LayoffDock, days: number, rating: number) => openGapDock(dock, days, 0, 0, rating);

describe("kFactor", () => {
  it("strictly decreases as prior matches accumulate", () => {
    expect(kFactor(0)).toBeGreaterThan(kFactor(1));
    expect(kFactor(1)).toBeGreaterThan(kFactor(2));
    expect(kFactor(2)).toBeGreaterThan(kFactor(50));
  });
  it("matches 250/(n+5)^0.4 exactly", () => {
    expect(kFactor(0)).toBeCloseTo(131.32639, 4);
    expect(kFactor(1)).toBeCloseTo(122.08984, 4);
  });
});

describe("EloEngine overall update", () => {
  it("is symmetric at equal ratings — winner's gain equals loser's loss", () => {
    const e = new EloEngine();
    e.update(row({ surface: null, winnerId: "a", loserId: "b" }));
    const a = e.players.get("a")!;
    const b = e.players.get("b")!;
    expect(a.overall - 1500).toBeCloseTo(1500 - b.overall, 10);
    expect(a.overall).toBeCloseTo(1565.66320, 4);
    expect(b.overall).toBeCloseTo(1434.33680, 4);
  });

  it("rates every row it is handed, a walkover or retirement included (their scope is decided before it)", () => {
    // Fixture match 5 is a W/O (empty minutes), match 6 is a RET — both must update the listed winner.
    const wo = rows.find((r) => r.winnerId === "100" && r.loserId === "300")!;
    const ret = rows.find((r) => r.winnerId === "300" && r.loserId === "400")!;
    expect(wo).toBeDefined();
    expect(ret).toBeDefined();
    const e = new EloEngine();
    e.update(wo);
    expect(e.players.get("100")!.overall).toBeGreaterThan(1500);
    expect(e.players.get("300")!.overall).toBeLessThan(1500);
    e.update(ret);
    expect(e.players.get("300")!.overall).toBeGreaterThan(1500 - 100); // recovered after the RET win
    expect(e.players.get("400")!.overall).toBeLessThan(1500);
  });
});

describe("surface isolation", () => {
  it("a clay match leaves grass and hard ratings untouched", () => {
    const e = new EloEngine();
    e.update(row({ surface: "Clay", winnerId: "a", loserId: "b" }));
    const a = e.players.get("a")!;
    expect(a.clay).not.toBe(1500);
    expect(a.clayN).toBe(1);
    expect(a.grass).toBe(1500);
    expect(a.grassN).toBe(0);
    expect(a.hard).toBe(1500);
    expect(a.hardN).toBe(0);
  });

  it("an unknown/empty surface updates overall only", () => {
    const e = new EloEngine();
    e.update(row({ surface: null, winnerId: "a", loserId: "b" }));
    const a = e.players.get("a")!;
    expect(a.overall).not.toBe(1500);
    expect(a.clayN + a.hardN + a.grassN).toBe(0);
  });
});

describe("resolveSurfaceElo", () => {
  it("returns null for an unplayed surface (count 0)", () => {
    expect(resolveSurfaceElo(1700, 0, 1500)).toBeNull();
  });
  it("is a flat 50/50 blend of overall and surface at any nonzero count", () => {
    // TA methodology: 0.5*overall + 0.5*surface regardless of sample size.
    expect(resolveSurfaceElo(1700, 1, 1500)).toBeCloseTo(0.5 * 1700 + 0.5 * 1500, 10); // 1600
    expect(resolveSurfaceElo(1505, 2, 1600)).toBeCloseTo(0.5 * 1505 + 0.5 * 1600, 10); // 1552.5
  });
  it("uses the same 50/50 blend at high counts (no burn-in, no pure-surface mode)", () => {
    expect(resolveSurfaceElo(1700, 10, 1500)).toBe(0.5 * 1700 + 0.5 * 1500); // 1600
    expect(resolveSurfaceElo(1700, 25, 1500)).toBe(0.5 * 1700 + 0.5 * 1500); // 1600
  });
});

describe("ratings as of a date — freeze cutoff", () => {
  it("strict < excludes same-date rows (an in-tournament match never feeds its own freeze)", () => {
    // The fixture's hard match is dated 20160201. With cutoff exactly 20160201 it must be excluded,
    // so the only match in scope is the 20160101 clay win -> Nadal up, Djokovic down.
    const before = ratingsAsOf(rows, 20160201);
    const nadal = before.byId.get("100")!;
    const djok = before.byId.get("200")!;
    expect(nadal.overall).toBeCloseTo(1565.66320, 3); // exactly one clay match applied
    expect(djok.overall).toBeCloseTo(1434.33680, 3);
    expect(nadal.hard).toBeNull(); // hard match excluded -> no hard sample
  });

  it("includes everything strictly before the cutoff", () => {
    const at = ratingsAsOf(rows, 20160500); // the four Nadal/Djokovic meetings
    const nadal = at.byId.get("100")!;
    const djok = at.byId.get("200")!;
    expect(nadal.overall).toBeCloseTo(1477.30770, 3);
    expect(djok.overall).toBeCloseTo(1522.69230, 3);
    // both have played hard (1) and grass (1) and clay (2) by now
    expect(nadal.hard).not.toBeNull();
    expect(nadal.grass).not.toBeNull();
    expect(nadal.clay).not.toBeNull();
  });
});

describe("ratings as of a date — name join", () => {
  it("keys byName on fullKey and drops an ambiguous fullKey (two ids, one name)", () => {
    const all = ratingsAsOf(rows, 99999999);
    expect(all.byId.has("600")).toBe(true);
    expect(all.byId.has("601")).toBe(true);
    expect(all.byName.has("samsmith")).toBe(false); // ambiguous -> omitted
    expect(all.byName.has("rafaelnadal")).toBe(true); // unambiguous -> present
  });

  it("is order-independent: a shuffled input yields identical ratings", () => {
    const shuffled = [...rows.slice(3), ...rows.slice(0, 3)].reverse();
    const a = ratingsAsOf(rows, 99999999);
    const b = ratingsAsOf(shuffled, 99999999);
    for (const id of a.byId.keys()) {
      const ea = a.byId.get(id)!;
      const eb = b.byId.get(id)!;
      expect(eb.overall).toBeCloseTo(ea.overall, 12);
      expect(eb.clay ?? -1).toBeCloseTo(ea.clay ?? -1, 12);
      expect(eb.hard ?? -1).toBeCloseTo(ea.hard ?? -1, 12);
      expect(eb.grass ?? -1).toBeCloseTo(ea.grass ?? -1, 12);
    }
  });
});

describe("applyHistoricalElo", () => {
  it("joins on fullKey, then sigKey, and leaves unmatched players' elo untouched", () => {
    const all = ratingsAsOf(rows, 20160500);
    const players: Record<string, Player> = {
      p1: player("p1", "Rafael Nadal"), // exact fullKey
      p2: player("p2", "N. Djokovic"), // sigKey fallback (surname + initial)
      p3: player("p3", "Someone Unknown"), // no join -> elo stays null
    };
    players.p3.elo = { overall: 1234, hard: null, clay: null, grass: null }; // pre-existing, must persist
    const res = applyHistoricalElo(players, all.byName);
    expect(res.matched).toBe(2);
    expect(res.unmatched).toEqual(["Someone Unknown"]);
    expect(players.p1.elo!.overall).toBeCloseTo(1477.30770, 3);
    expect(players.p2.elo!.overall).toBeCloseTo(1522.69230, 3); // joined Djokovic by signature
    expect(players.p3.elo!.overall).toBe(1234); // untouched
  });

  it("still joins by surname and initial a player the table also lists under a second spelling", () => {
    const elo = { name: "Daniel Merida Aguilar", overall: 1500, hard: 1500, clay: null, grass: null };
    const byName = withAliases(new Map([["danielmeridaaguilar", elo]]), new Map([["danielmerida", "danielmeridaaguilar"]]));
    const players: Record<string, Player> = { p1: player("p1", "D. Merida Aguilar") };
    expect(applyHistoricalElo(players, byName)).toMatchObject({ matched: 1 });
    expect(players.p1.elo?.overall).toBe(1500);
  });

  it("does not join an ambiguous fullKey even by sigKey (never a wrong rating)", () => {
    const all = ratingsAsOf(rows, 99999999);
    const players: Record<string, Player> = { p: player("p", "Sam Smith") };
    const res = applyHistoricalElo(players, all.byName);
    expect(res.matched).toBe(0);
    expect(players.p.elo).toBeNull(); // ambiguous name dropped from byName -> no join
  });

  it("skips a sigKey fallback when two snapshot players share one signature (snapshot-side guard)", () => {
    // "rafaelnadal" is unambiguous on the CSV side (bySig.get('nadal:r') is non-null), but two snapshot
    // players collide on sigKey 'nadal:r' and neither exact-matches 'rafaelnadal'. We can't tell which
    // one is Rafael, so NEITHER may inherit his rating — both stay null with matched === 0.
    const all = ratingsAsOf(rows, 20160500);
    const players: Record<string, Player> = {
      p1: player("p1", "R. Nadal"),        // sigKey nadal:r, no direct fullKey hit
      p2: player("p2", "Ricardo Nadal"),   // sigKey nadal:r, no direct fullKey hit
    };
    const res = applyHistoricalElo(players, all.byName);
    expect(res.matched).toBe(0);
    expect(players.p1.elo).toBeNull();
    expect(players.p2.elo).toBeNull();
    expect(res.unmatched.sort()).toEqual(["R. Nadal", "Ricardo Nadal"]);
  });

  it("writes a plain PlayerElo (no leaked source-name field)", () => {
    const all = ratingsAsOf(rows, 20160500);
    const players: Record<string, Player> = { p: player("p", "Rafael Nadal") };
    applyHistoricalElo(players, all.byName);
    expect(Object.keys(players.p.elo!).sort()).toEqual(["clay", "grass", "hard", "overall"]);
  });
});

const seedRow = (o: Partial<EloMatchRow> = {}) => ({
  tourneyName: "T", tourneyDate: 20240101, surface: "Hard" as const,
  winnerId: "1", loserId: "2", winnerName: "Win A", loserName: "Lose B",
  round: "R32", level: "A", ...o,
});
test("replayMeta dates a replay by the cutoff it stopped at", () => {
  expect(replayMeta(20160523)).toEqual({ source: "replay", asOf: "2016-05-23" });
  expect(replayMeta(20250113)).toEqual({ source: "replay", asOf: "2025-01-13" });
});

test("seedFor controls the entrant rating; default is 1500", () => {
  expect(DEFAULT_ELO_CONFIG.seedFor("A", "R32")).toBe(1500);
  // A debut loser starts at the seed and drops kFactor(0)*0.5 ≈ 65.66 after one loss, so they end
  // just below the seed. Shifting the seed shifts that whole window by the same amount.
  const def = ratingsAsOf([seedRow()], 20240102);
  expect(def.byId.get("2")!.overall).toBeLessThan(1500);
  expect(def.byId.get("2")!.overall).toBeGreaterThan(1400); // 1500 - 65.66 ≈ 1434.34
  const cfg: EloConfig = { seedFor: (level) => (level === "C" ? 1230 : 1500) };
  const cust = ratingsAsOf([seedRow({ level: "C" })], 20240102, cfg);
  expect(cust.byId.get("2")!.overall).toBeLessThan(1230);
  expect(cust.byId.get("2")!.overall).toBeGreaterThan(1130); // 1230 - 65.66 ≈ 1164.34
  // The two configs differ by exactly the seed gap (1500 - 1230 = 270): same dynamics, shifted floor.
  expect(def.byId.get("2")!.overall - cust.byId.get("2")!.overall).toBeCloseTo(270, 9);
  // `round` is part of the seed signature too: a qualifying-round (Q*) debutant can be seeded apart
  // from a main-draw one. Guards against the round arg being dropped from the seedFor(level, round) call.
  const roundCfg: EloConfig = { seedFor: (_level, round) => (round.startsWith("Q") ? 1200 : 1500) };
  const q = ratingsAsOf([seedRow({ round: "Q1" })], 20240102, roundCfg);
  expect(q.byId.get("2")!.overall).toBeLessThan(1200);
  expect(q.byId.get("2")!.overall).toBeGreaterThan(1100); // 1200 - 65.66 ≈ 1134.34
});

test("byName prefers the dominant Sackmann id over a same-name low-match phantom", () => {
  // Two ids share fullKey "starplayer": id "1" plays 4 matches, id "2" a single phantom match
  // (mirrors Mensik: 212 real matches under one id, 11 under a qual/challenger duplicate id).
  const rows: EloMatchRow[] = [
    seedRow({ winnerId: "1", winnerName: "Star Player", loserId: "9a", loserName: "Opp A", tourneyDate: 20240101 }),
    seedRow({ winnerId: "1", winnerName: "Star Player", loserId: "9b", loserName: "Opp B", tourneyDate: 20240108 }),
    seedRow({ winnerId: "1", winnerName: "Star Player", loserId: "9c", loserName: "Opp C", tourneyDate: 20240115 }),
    seedRow({ winnerId: "9d", winnerName: "Opp D", loserId: "1", loserName: "Star Player", tourneyDate: 20240122 }),
    seedRow({ winnerId: "2", winnerName: "Star Player", loserId: "9e", loserName: "Opp E", tourneyDate: 20240129 }),
  ];
  const { byId, byName } = ratingsAsOf(rows, 20240201);
  expect(byName.get("starplayer")).toBe(byId.get("1")); // dominant id (4 matches) wins over phantom (1)
});

test("byName still drops genuinely ambiguous same-name ids with comparable match counts", () => {
  const rows: EloMatchRow[] = [
    seedRow({ winnerId: "10", winnerName: "Twin Name", loserId: "8a", loserName: "X A", tourneyDate: 20240101 }),
    seedRow({ winnerId: "10", winnerName: "Twin Name", loserId: "8b", loserName: "X B", tourneyDate: 20240108 }),
    seedRow({ winnerId: "11", winnerName: "Twin Name", loserId: "8c", loserName: "X C", tourneyDate: 20240115 }),
    seedRow({ winnerId: "11", winnerName: "Twin Name", loserId: "8d", loserName: "X D", tourneyDate: 20240122 }),
  ];
  const { byName } = ratingsAsOf(rows, 20240201);
  expect(byName.get("twinname")).toBeUndefined(); // 2 vs 2 matches -> ambiguous -> dropped
});

describe("activeLayoffDays (TA injury/absence: off-season is not counted)", () => {
  it("counts only the Feb 1–Oct 1 competitive window", () => {
    // Last match 1 Feb, asOf 1 Oct same year => the whole ~Feb1-Oct1 window (~242 days).
    expect(activeLayoffDays(20200201, 20201001)).toBeGreaterThan(230);
    expect(activeLayoffDays(20200201, 20201001)).toBeLessThan(250);
  });
  it("excludes the winter off-season between two seasons", () => {
    // Last match 1 Oct 2020, asOf 1 Feb 2021: the entire gap is off-season => 0 active days.
    expect(activeLayoffDays(20201001, 20210201)).toBe(0);
  });
  it("is 0 for the all-rows sentinel cutoff and for no prior match", () => {
    expect(activeLayoffDays(20200201, 99999999)).toBe(0); // sentinel > 30,000,000
    expect(activeLayoffDays(0, 20210101)).toBe(0); // never played
  });
});

describe("openGapDock (100 @ 8wk -> 150 @ ~1yr, gated at >=1900)", () => {
  const dock: LayoffDock = { triggerDays: 56, minPenalty: 100, maxPenalty: 150, maxDays: 365, ratingFloor: 1900, recoveryMatches: 20, recoveryMult: 1.5, comebackResetYears: 2 };
  it("is 0 below the 8-week trigger", () => {
    expect(firstDock(dock, 55, 2200)).toBe(0);
    expect(firstDock(dock, 56, 2200)).toBe(100); // exactly at the trigger
  });
  it("is 0 below the rating floor, regardless of layoff length", () => {
    expect(firstDock(dock, 300, 1899)).toBe(0);
    expect(firstDock(dock, 300, 1900)).toBeGreaterThan(100); // exactly at the floor -> docked
  });
  it("rises linearly to the 150 plateau and clamps there", () => {
    const mid = firstDock(dock, Math.round((56 + 365) / 2), 2000);
    expect(mid).toBeCloseTo(125, 0); // halfway between 100 and 150
    expect(firstDock(dock, 365, 2000)).toBeCloseTo(150, 6);
    expect(firstDock(dock, 10_000, 2000)).toBeCloseTo(150, 6); // clamped, never exceeds maxPenalty
  });
});

test("the dock is applied at extraction only to absent players >= the rating floor", () => {
  // A low ratingFloor (1400) so a seeded-1500 player triggers, isolating the wiring from a 1900 climb.
  const dock: LayoffDock = { triggerDays: 56, minPenalty: 100, maxPenalty: 150, maxDays: 365, ratingFloor: 1400, recoveryMatches: 20, recoveryMult: 1.5, comebackResetYears: 2 };
  const cfg: EloConfig = { seedFor: () => 1500, dock };
  const noDock: EloConfig = { seedFor: () => 1500 };
  const r = [seedRow({ winnerId: "1", winnerName: "Abs Ent", loserId: "2", loserName: "Op P", tourneyDate: 20200201 })];
  const cutoff = 20210101; // long after the Feb-2020 match -> absent

  const undockedRec = ratingsAsOf(r, cutoff, noDock).byId.get("1")!;
  const undocked = undockedRec.overall;
  const docked = ratingsAsOf(r, cutoff, cfg).byId.get("1")!;
  const expected = firstDock(dock, activeLayoffDays(20200201, cutoff), undocked);
  expect(expected).toBeGreaterThan(100); // a real dock got applied
  expect(docked.overall).toBeCloseTo(undocked - expected, 6); // overall docked by exactly the penalty
  expect(docked.hard!).toBeCloseTo(undockedRec.hard! - expected, 6); // surface docked by the same penalty

  // Gate: a floor above the player's rating -> no dock. Active player (recent match) -> no dock.
  const highFloor: EloConfig = { seedFor: () => 1500, dock: { ...dock, ratingFloor: 9999 } };
  expect(ratingsAsOf(r, cutoff, highFloor).byId.get("1")!.overall).toBeCloseTo(undocked, 6);
  const recent = ratingsAsOf(r, 20200301, cfg).byId.get("1")!.overall; // only ~4 weeks out
  const recentNo = ratingsAsOf(r, 20200301, noDock).byId.get("1")!.overall;
  expect(recent).toBeCloseTo(recentNo, 6); // below the 8-week trigger -> no dock
});

describe("on-return dock + combine-and-differential", () => {
  const dock: LayoffDock = { triggerDays: 56, minPenalty: 100, maxPenalty: 150, maxDays: 365, ratingFloor: 1400, recoveryMatches: 20, recoveryMult: 1.5, comebackResetYears: 2 };
  const cfg: EloConfig = { seedFor: () => 1500, dock };
  const win = (id: string, opp: string, date: number) => row({ winnerId: id, loserId: opp, tourneyDate: date, surface: null });

  it("docks the STATE on a return from a >= trigger in-season gap and opens the boosted-K window", () => {
    const e = new EloEngine(cfg);
    e.update(win("1", "2", 20200201)); // debut win, no prior gap
    expect(e.players.get("1")!.clusterDock).toBe(0);
    e.update(win("1", "3", 20200601)); // return from a ~121 active-day gap -> dock fires
    const c1 = e.players.get("1")!.clusterDock;
    expect(c1).toBeGreaterThan(100); // above the curve's 100 floor
    expect(c1).toBeLessThan(125); // ~110 for 121 days, well under the 150 cap
    expect(e.players.get("1")!.recoveryLeft).toBe(19); // 20-match window opened, the return match consumed 1
  });

  it("charges only the DIFFERENTIAL for a second layoff within the combine window", () => {
    const e = new EloEngine(cfg);
    e.update(win("1", "2", 20200201));
    e.update(win("1", "3", 20200601)); // first return ~121d
    const c1 = e.players.get("1")!.clusterDock;
    e.update(win("1", "4", 20200901)); // second return ~92d, combines (within 2yr)
    const c2 = e.players.get("1")!.clusterDock;
    expect(c2).toBeGreaterThan(c1); // the cluster grew
    expect(c2 - c1).toBeLessThan(c1); // ...but only by the differential, far less than a fresh ~110 dock
    expect(c2).toBeLessThanOrEqual(dock.maxPenalty); // bounded by the curve cap, never stacks past 150
  });

  it("starts a FRESH cluster for a layoff > comebackResetYears after the last comeback", () => {
    const e = new EloEngine(cfg);
    e.update(win("1", "2", 20200201));
    e.update(win("1", "3", 20200601)); // first cluster (~121d), lastComeback = 20200601
    e.update(win("1", "4", 20230601)); // 3 years later (> 2yr) -> reset: cluster = the new gap ONLY
    const s = e.players.get("1")!;
    expect(s.clusterDays).toBe(activeLayoffDays(20200601, 20230601)); // reset, NOT cumulative (121 + gap)
    expect(s.clusterDock).toBeGreaterThan(100); // a full fresh dock (curve caps at 150 for this long gap)
  });
});

describe("computeRatingsAtCutoffs — many cutoffs from one replay", () => {
  const RET_ERA = 20250418;
  // A floor below the 1500 seed, so that layoff docks really fire on this small field.
  const dock: LayoffDock = {
    triggerDays: 56, minPenalty: 100, maxPenalty: 150, maxDays: 365, ratingFloor: 1400, recoveryMatches: 20,
    recoveryMult: 1.5, comebackResetYears: 2, suspendFrom: 20200301, suspendTo: 20211231,
  };
  const cfg: EloConfig = { seedFor: (level) => (level === "C" ? 1300 : 1500), dock, retEraStart: RET_ERA };

  /** Eight seasons of weekly matches among twelve players, some of them away for months: one over the COVID
   *  suspension, one back after an in-season break, one twice within two years, one gone for good. Every
   *  seventh match ends in a retirement. Seeded, so the corpus is the same on every run. */
  const corpus = ((): EloMatchRow[] => {
    let state = 20260102;
    const rand = (n: number): number => {
      state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff;
      return state % n;
    };
    const away: Record<string, [from: number, to: number][]> = {
      p0: [[20200201, 20220301]],
      p1: [[20230401, 20230901]],
      p2: [[20240601, 99999999]],
      p3: [[20220401, 20220801], [20230501, 20230901]],
    };
    const plays = (id: string, date: number): boolean => !(away[id] ?? []).some(([from, to]) => date >= from && date < to);
    const surfaces = ["Hard", "Clay", "Grass", null] as const;
    const out: EloMatchRow[] = [];
    for (let year = 2019; year <= 2026; year++) {
      for (let month = 1; month <= (year === 2026 ? 6 : 11); month++) {
        for (const day of [1, 8, 15, 22]) {
          const date = year * 10000 + month * 100 + day;
          const field = Array.from({ length: 12 }, (_, i) => `p${i}`).filter((id) => plays(id, date));
          for (let n = 0; n < 3; n++) {
            const w = field[rand(field.length)];
            const l = field[rand(field.length)];
            if (w === l) continue;
            out.push(row({
              tourneyDate: date, winnerId: w, loserId: l, winnerName: `Player ${w}`, loserName: `Player ${l}`,
              surface: surfaces[rand(4)], level: rand(5) === 0 ? "C" : "A", round: ["R32", "QF", "F"][rand(3)],
              score: out.length % 7 === 0 ? "6-3 2-1 RET" : "6-4 6-4",
            }));
          }
        }
      }
    }
    return sortEloRows(out);
  })();

  // Given out of order and with a repeat: before the first row, on a row's own date, inside the COVID
  // suspension, two between the same pair of rows, either side of the retirement era, after the last row.
  const cutoffs = [
    20250901, 20181231, 20230620, 20190108, 20300101, 20200615, 20210910, 20230621, 20240905,
    RET_ERA - 1, RET_ERA, 20260630, 20230620,
  ];
  const ascending = [...new Set(cutoffs)].sort((a, b) => a - b);

  it("gives, for each cutoff, exactly the table a replay of its own gives", () => {
    const swept = new Map(computeRatingsAtCutoffs(corpus, cutoffs, cfg));
    expect([...swept.keys()]).toEqual(ascending);
    for (const cutoff of ascending) {
      const alone = computeRatingsAsOfSorted(corpus, cutoff, cfg);
      const got = swept.get(cutoff)!;
      expect(got).toEqual(alone);
      // The players' order decides which of two same-name ids is met first, so it has to agree as well.
      expect([...got.byId.keys()]).toEqual([...alone.byId.keys()]);
      expect([...got.byName.keys()]).toEqual([...alone.byName.keys()]);
    }
  });

  it("is put to the test by this corpus: retirements, docks and the suspension all change a table", () => {
    const at = (cutoff: number, config: EloConfig) => computeRatingsAsOfSorted(corpus, cutoff, config).byId;
    // Before the era retirements are left out, from it on they count: the two replays really differ.
    expect(at(RET_ERA - 1, cfg)).not.toEqual(at(RET_ERA - 1, { ...cfg, retEraStart: undefined }));
    expect(at(RET_ERA, cfg)).toEqual(at(RET_ERA, { ...cfg, retEraStart: undefined }));
    // The dock moves ratings, and a board inside the suspension is read out differently.
    expect(at(20240905, cfg)).not.toEqual(at(20240905, { ...cfg, dock: undefined }));
    expect(at(20210910, cfg)).not.toEqual(at(20210910, { ...cfg, dock: { ...dock, suspendFrom: undefined } }));
  });

  it("agrees with a replay per cutoff when retirements always count (no era in the config)", () => {
    const always: EloConfig = { ...cfg, retEraStart: undefined };
    for (const [cutoff, got] of computeRatingsAtCutoffs(corpus, cutoffs, always)) {
      expect(got).toEqual(computeRatingsAsOfSorted(corpus, cutoff, always));
    }
  });

  it("yields nothing for no cutoffs, and an empty table for an empty corpus", () => {
    expect([...computeRatingsAtCutoffs(corpus, [], cfg)]).toEqual([]);
    const [[cutoff, empty]] = [...computeRatingsAtCutoffs([], [20240101], cfg)];
    expect(cutoff).toBe(20240101);
    expect(empty.byId.size).toBe(0);
  });

  it("refuses rows that are not in replay order, which it could not replay in one pass", () => {
    const backwards = [row({ tourneyDate: 20240201 }), row({ tourneyDate: 20240101 })];
    expect(() => [...computeRatingsAtCutoffs(backwards, [20250101], cfg)]).toThrow("sortEloRows order");
  });
});

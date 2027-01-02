import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { player } from "../src/fixtures/entities";
import type { PlayerElo, Snapshot, Tour } from "../src/model";
import { applyRatings, backfillElo, slamCutoff, type Backfill } from "./backfill-elo";
import { ELO_CONFIG } from "./elo-config";
import { corpusHoles, RET_ELO_ERA_START, sortEloRows, type EloCorpus, type EloMatchRow } from "./elo-rows";
import { snap } from "./fixtures/snapshot";
import { applyHistoricalElo, computeRatingsAsOfSorted, replayMeta, type ComputedElo } from "./historical-elo";

const row = (over: Partial<EloMatchRow>): EloMatchRow => ({
  tourneyName: "Some Open", tourneyDate: 20240101, surface: "Hard", winnerId: "1", loserId: "2",
  winnerName: "Alpha One", loserName: "Beta Two", round: "R32", level: "A", score: "6-4 6-4", ...over,
});

const snapshot = (tour: Tour, slam: string, year: number, names = ["Alpha One", "Beta Two"]): Snapshot => ({
  ...snap(tour, year, slam, slam, "Grass", ""),
  players: Object.fromEntries(names.map((name, i) => [`p${i}`, player(`p${i}`, { name })])),
});

/** Two players who meet four times a month from 2023 to 2025, one match in five a retirement, with a slam
 *  in two of the summers. */
const history = sortEloRows([
  ...Array.from({ length: 144 }, (_, week) => {
    const date = 20230102 + Math.floor(week / 48) * 10000 + Math.floor((week % 48) / 4) * 100 + (week % 4) * 7;
    return row({
      tourneyDate: date, score: week % 5 === 0 ? "6-3 2-1 RET" : "6-4 6-4",
      ...(week % 3 === 0 ? { winnerId: "2", loserId: "1", winnerName: "Beta Two", loserName: "Alpha One" } : {}),
    });
  }),
  row({ tourneyName: "Wimbledon", tourneyDate: 20240701, round: "F", level: "G", surface: "Grass" }),
  row({ tourneyName: "Wimbledon", tourneyDate: 20250630, round: "F", level: "G", surface: "Grass" }),
]);

const corpusOf = (rows: EloMatchRow[]): EloCorpus => ({
  rows, files: 2, parsed: rows.length, gaps: [], holes: corpusHoles(rows), fetched: [], fingerprint: "0123456789ab",
});

describe("slamCutoff", () => {
  const rows = [
    row({ tourneyName: "Us Open", tourneyDate: 20240826, round: "R128" }),
    row({ tourneyName: "Us Open", tourneyDate: 20240826, round: "F" }),
    row({ tourneyName: "US Open", tourneyDate: 20230828 }),
    row({ tourneyName: "Roland Garros", tourneyDate: 20240527 }),
    row({ tourneyName: "Winston-Salem", tourneyDate: 20240819 }),
  ];

  it("is the slam's start date that year, whichever way the file spells its name", () => {
    expect(slamCutoff(rows, "us-open", 2024)).toBe(20240826);
    expect(slamCutoff(rows, "us-open", 2023)).toBe(20230828);
    expect(slamCutoff(rows, "roland-garros", 2024)).toBe(20240527);
    expect(slamCutoff([row({ tourneyName: "French Open", tourneyDate: 19990524 })], "roland-garros", 1999)).toBe(19990524);
  });

  it("takes the earliest main-draw date when a slam's rows are dated by the day", () => {
    const byDay = [...rows, row({ tourneyName: "Us Open", tourneyDate: 20240825, round: "R128" }), row({ tourneyName: "Us Open", tourneyDate: 20240906, round: "QF" })];
    expect(slamCutoff(byDay, "us-open", 2024)).toBe(20240825);
  });

  it("is not dated by the slam's qualifying, which is played the week before", () => {
    const withQualifying = [...rows, row({ tourneyName: "Us Open", tourneyDate: 20240819, round: "Q1" }), row({ tourneyName: "Us Open", tourneyDate: 20240822, round: "Q3" })];
    expect(slamCutoff(withQualifying, "us-open", 2024)).toBe(20240826);
    expect(slamCutoff([row({ tourneyName: "Us Open", tourneyDate: 20250818, round: "Q1" })], "us-open", 2025)).toBeNull();
  });

  it("is null when the corpus has no rows for that slam and year", () => {
    expect(slamCutoff(rows, "us-open", 2025)).toBeNull();
    expect(slamCutoff(rows, "wimbledon", 2024)).toBeNull();
    expect(slamCutoff(rows, "no-such-slam", 2024)).toBeNull();
  });
});

describe("applyRatings", () => {
  const elo = (overall: number, grass: number | null = null): PlayerElo => ({ overall, hard: null, clay: null, grass });
  const ratings = (entries: Record<string, PlayerElo>): Map<string, ComputedElo> =>
    new Map(Object.entries(entries).map(([key, e]) => [key, { ...e, overall: e.overall!, name: key }]));

  it("joins the ratings in and counts who changed, and by how much at most", () => {
    const snap = snapshot("ATP", "wimbledon", 2024, ["Alpha One", "Beta Two", "Gamma Three", "Delta Four"]);
    snap.players.p0.elo = elo(1800, 1700); // overall +12, grass -40
    snap.players.p1.elo = elo(1500); // unchanged
    snap.players.p2.elo = null; // gains a rating: a change, but no distance to measure
    snap.players.p3.elo = elo(1234); // not in the ratings: keeps what it had
    const change = applyRatings(snap, ratings({ alphaone: elo(1812, 1660), betatwo: elo(1500), gammathree: elo(1400) }));
    expect(change).toEqual({ matched: 3, total: 4, changed: 2, maxDelta: 40 });
    expect(snap.players.p0.elo).toEqual(elo(1812, 1660));
    expect(snap.players.p2.elo).toEqual(elo(1400));
    expect(snap.players.p3.elo).toEqual(elo(1234));
  });

  it("reports no change when every rating is already the stored one", () => {
    const snap = snapshot("ATP", "wimbledon", 2024);
    snap.players.p0.elo = elo(1812, 1660);
    snap.players.p1.elo = elo(1500);
    expect(applyRatings(snap, ratings({ alphaone: elo(1812, 1660), betatwo: elo(1500) }))).toEqual(
      { matched: 2, total: 2, changed: 0, maxDelta: 0 },
    );
  });
});

describe("backfillElo", () => {
  /** The snapshot files, as a disk would hold them: read hands out a copy, only write changes one. */
  let disk: Map<string, Snapshot>;
  let write: ReturnType<typeof vi.fn<Backfill["write"]>>;
  let lines: { log: string[]; warn: string[]; error: string[] };

  beforeEach(() => {
    disk = new Map();
    write = vi.fn<Backfill["write"]>(async (file, snap) => { disk.set(file, structuredClone(snap)); });
    lines = { log: [], warn: [], error: [] };
    for (const level of ["log", "warn", "error"] as const) {
      vi.spyOn(console, level).mockImplementation((line: string) => { lines[level].push(line); });
    }
  });
  afterEach(() => { vi.restoreAllMocks(); });

  const run = (corpus: Partial<Record<Tour, EloMatchRow[]>>, dryRun = false) => {
    const asked = vi.fn(async (tour: Tour) => corpusOf(corpus[tour] ?? []));
    const done = backfillElo({
      files: [...disk.keys()], read: async (file) => structuredClone(disk.get(file)!), write, corpus: asked, dryRun,
    });
    return done.then((result) => ({ result, asked }));
  };

  /** What one replay of its own gives this snapshot, stamped as the replay it is: the reference the run
   *  has to agree with. */
  const replayedAlone = (snap: Snapshot, cutoff: number): Snapshot => {
    const copy = structuredClone(snap);
    applyHistoricalElo(copy.players, computeRatingsAsOfSorted(history, cutoff, ELO_CONFIG[snap.tour]).byName);
    copy.tournament.eloMeta = replayMeta(cutoff);
    return copy;
  };

  it("freezes each snapshot at its slam's start, as a replay of its own would, and writes it", async () => {
    const w24 = snapshot("ATP", "wimbledon", 2024);
    const w25 = snapshot("ATP", "wimbledon", 2025);
    disk.set("slams/2024/atp-wimbledon.json", w24).set("slams/2025/atp-wimbledon.json", w25);
    expect(20240701 < RET_ELO_ERA_START && 20250630 >= RET_ELO_ERA_START).toBe(true); // either side of the era

    const { result, asked } = await run({ ATP: history });

    expect(result).toEqual({
      changed: ["slams/2024/atp-wimbledon.json", "slams/2025/atp-wimbledon.json"], stamped: [], unchanged: [], kept: [], refused: [],
    });
    expect(disk.get("slams/2024/atp-wimbledon.json")).toEqual(replayedAlone(w24, 20240701));
    expect(disk.get("slams/2025/atp-wimbledon.json")).toEqual(replayedAlone(w25, 20250630));
    expect(disk.get("slams/2024/atp-wimbledon.json")!.tournament.eloMeta).toEqual({ source: "replay", asOf: "2024-07-01" });
    expect(disk.get("slams/2025/atp-wimbledon.json")!.tournament.eloMeta).toEqual({ source: "replay", asOf: "2025-06-30" });
    expect(disk.get("slams/2024/atp-wimbledon.json")!.players.p0.elo!.overall).not.toBe(
      disk.get("slams/2025/atp-wimbledon.json")!.players.p0.elo!.overall,
    );
    expect(asked.mock.calls).toEqual([["ATP"]]); // one corpus load covers both, and WTA is never asked for
    expect(lines.log[0]).toBe(`ATP corpus: 2 season files, ${history.length} rows read, ${history.length} replayed, to 20251223, fingerprint 0123456789ab`);
  });

  it("skips a snapshot whose ratings don't move, so a rerun leaves the files alone", async () => {
    disk.set("slams/2024/atp-wimbledon.json", snapshot("ATP", "wimbledon", 2024));
    await run({ ATP: history });
    write.mockClear();

    const { result } = await run({ ATP: history });

    expect(result.unchanged).toEqual(["slams/2024/atp-wimbledon.json"]);
    expect(result.changed).toEqual([]);
    expect(result.stamped).toEqual([]);
    expect(write).not.toHaveBeenCalled();
    expect(lines.log).toContain("slams/2024/atp-wimbledon.json: matched=2/2 (no change — skipped)");
  });

  it("stamps a snapshot that has the replay's ratings but doesn't say so, or says another day, and counts it apart", async () => {
    const unstamped = replayedAlone(snapshot("ATP", "wimbledon", 2024), 20240701);
    delete unstamped.tournament.eloMeta; // as the backfill wrote it before the stamp existed
    const misdated = replayedAlone(snapshot("ATP", "wimbledon", 2025), 20250630);
    misdated.tournament.eloMeta = { source: "ta-board", asOf: "2025-07-13" };
    disk.set("slams/2024/atp-wimbledon.json", unstamped).set("slams/2025/atp-wimbledon.json", misdated);

    const { result } = await run({ ATP: history });

    expect(result).toEqual({
      changed: [], stamped: ["slams/2024/atp-wimbledon.json", "slams/2025/atp-wimbledon.json"], unchanged: [], kept: [], refused: [],
    });
    expect(disk.get("slams/2024/atp-wimbledon.json")).toEqual(replayedAlone(unstamped, 20240701));
    expect(disk.get("slams/2025/atp-wimbledon.json")).toEqual(replayedAlone(misdated, 20250630));
    expect(lines.log).toContain("slams/2024/atp-wimbledon.json: cutoff=20240701 matched=2/2 ratings unchanged, stamped replay as of 2024-07-01");
    expect(lines.log.at(-1)).toBe(
      "backfill-elo: 0 rewritten, 2 only stamped (ratings unchanged), 0 unchanged, 0 kept (no rows, a hole, or a missing season), 0 refused (empty corpus)",
    );
  });

  it("says in a dry run that only the stamp is missing, apart from the ratings that would change, and writes nothing", async () => {
    const unstamped = replayedAlone(snapshot("ATP", "wimbledon", 2024), 20240701);
    delete unstamped.tournament.eloMeta;
    disk.set("slams/2024/atp-wimbledon.json", unstamped);

    const { result } = await run({ ATP: history }, true);

    expect(write).not.toHaveBeenCalled();
    expect(disk.get("slams/2024/atp-wimbledon.json")).toEqual(unstamped);
    expect(result.changed).toEqual([]);
    expect(result.stamped).toEqual(["slams/2024/atp-wimbledon.json"]);
    expect(lines.log).toContain(
      "slams/2024/atp-wimbledon.json: cutoff=20240701 matched=2/2 ratings unchanged, would be stamped replay as of 2024-07-01 (dry run — not written)",
    );
    expect(lines.log.at(-1)).toBe(
      "backfill-elo (dry run): 0 would change, 1 would only be stamped (ratings unchanged), 0 unchanged, 0 kept (no rows, a hole, or a missing season), 0 refused (empty corpus)",
    );
  });

  it("writes nothing in a dry run, and says how many players would change and by how much", async () => {
    const before = snapshot("ATP", "wimbledon", 2024);
    before.players.p0.elo = { overall: 1000, hard: null, clay: null, grass: null };
    disk.set("slams/2024/atp-wimbledon.json", before);

    const { result } = await run({ ATP: history }, true);

    expect(write).not.toHaveBeenCalled();
    expect(disk.get("slams/2024/atp-wimbledon.json")).toEqual(before);
    expect(result.changed).toEqual(["slams/2024/atp-wimbledon.json"]);
    const frozen = replayedAlone(before, 20240701).players.p0.elo!.overall!;
    expect(lines.log).toContain(
      `slams/2024/atp-wimbledon.json: cutoff=20240701 matched=2/2 would change 2 players, max |Δ| ${(frozen - 1000).toFixed(1)} (dry run — not written)`,
    );
    expect(lines.log.at(-1)).toBe(
      "backfill-elo (dry run): 1 would change, 0 would only be stamped (ratings unchanged), 0 unchanged, 0 kept (no rows, a hole, or a missing season), 0 refused (empty corpus)",
    );
  });

  it("keeps a snapshot's ratings when the corpus has no rows for its slam, and says why", async () => {
    const live = snapshot("ATP", "wimbledon", 2026);
    live.players.p0.elo = { overall: 2100, hard: 2050, clay: 2000, grass: 2080 };
    live.tournament.eloMeta = { source: "ta-board", asOf: "2026-06-29" };
    disk.set("slams/2026/atp-wimbledon.json", live);

    const { result } = await run({ ATP: history });

    expect(result.kept).toEqual(["slams/2026/atp-wimbledon.json"]);
    expect(write).not.toHaveBeenCalled(); // and with it the board's stamp stays: nothing was replayed for it
    expect(lines.warn).toEqual([
      "slams/2026/atp-wimbledon.json: kept existing elo — no wimbledon 2026 rows in the ATP corpus, which ends 20251223",
    ]);
  });

  it("keeps the ratings of a slam that comes after a hole in the corpus, and still does the slams before it", async () => {
    // The cache stops in 2025 and a later season was fetched on top of it: 2026 is missing in between.
    const holed = sortEloRows([
      ...history,
      row({ tourneyDate: 20270104 }),
      row({ tourneyName: "Australian Open", tourneyDate: 20270118, round: "F", level: "G" }),
    ]);
    const ao27 = snapshot("ATP", "australian-open", 2027);
    ao27.players.p0.elo = { overall: 2100, hard: 2050, clay: 2000, grass: 2080 };
    disk.set("slams/2025/atp-wimbledon.json", snapshot("ATP", "wimbledon", 2025)).set("slams/2027/atp-australian-open.json", ao27);

    const { result } = await run({ ATP: holed });

    expect(result.kept).toEqual(["slams/2027/atp-australian-open.json"]);
    expect(result.changed).toEqual(["slams/2025/atp-wimbledon.json"]);
    expect(disk.get("slams/2027/atp-australian-open.json")).toEqual(ao27);
    expect(lines.warn).toEqual([
      "ATP corpus: nothing between 20251223 and 20270104, the seasons in between are missing",
      "slams/2027/atp-australian-open.json: kept existing elo — the ATP corpus has a hole before it, from 20251223 to 20270104",
    ]);
  });

  it("refuses a tour whose corpus is empty, writes nothing for it, and still does the other tour", async () => {
    const wta = snapshot("WTA", "wimbledon", 2024);
    wta.players.p0.elo = { overall: 1900, hard: null, clay: null, grass: null };
    disk.set("slams/2024/atp-wimbledon.json", snapshot("ATP", "wimbledon", 2024)).set("slams/2024/wta-wimbledon.json", wta);

    const { result } = await run({ ATP: history, WTA: [] });

    expect(result.refused).toEqual(["slams/2024/wta-wimbledon.json"]);
    expect(result.changed).toEqual(["slams/2024/atp-wimbledon.json"]);
    expect(write.mock.calls.map(([file]) => file)).toEqual(["slams/2024/atp-wimbledon.json"]);
    expect(disk.get("slams/2024/wta-wimbledon.json")).toEqual(wta);
    expect(lines.error).toEqual(["WTA corpus is empty: 1 snapshots NOT recomputed, nothing written for them"]);
  });

  it("keeps the ratings of a slam from the season a file is missing of, or a later one, and still does the slams before it", async () => {
    // No silence gives this away: the season's other file fills the calendar.
    const w25 = snapshot("ATP", "wimbledon", 2025);
    w25.players.p0.elo = { overall: 2100, hard: 2050, clay: 2000, grass: 2080 };
    const ao26 = snapshot("ATP", "australian-open", 2026);
    disk.set("slams/2024/atp-wimbledon.json", snapshot("ATP", "wimbledon", 2024))
      .set("slams/2025/atp-wimbledon.json", w25).set("slams/2026/atp-australian-open.json", ao26);
    const rows = sortEloRows([...history, row({ tourneyName: "Australian Open", tourneyDate: 20260119, round: "F", level: "G" })]);

    const result = await backfillElo({
      files: [...disk.keys()], read: async (file) => structuredClone(disk.get(file)!), write,
      corpus: async () => ({
        ...corpusOf(rows),
        gaps: [{ file: "ATP_qc_2025.csv", year: 2025, reason: "not in the cache, and the run is offline" }],
      }),
    });

    expect(result.changed).toEqual(["slams/2024/atp-wimbledon.json"]);
    expect(result.kept).toEqual(["slams/2025/atp-wimbledon.json", "slams/2026/atp-australian-open.json"]);
    expect(write.mock.calls.map(([file]) => file)).toEqual(["slams/2024/atp-wimbledon.json"]);
    expect(disk.get("slams/2025/atp-wimbledon.json")).toEqual(w25);
    expect(lines.warn).toEqual([
      "ATP corpus: 1 season file not in the cache, and the run is offline: ATP_qc_2025.csv",
      "slams/2025/atp-wimbledon.json: kept existing elo — the ATP corpus is without ATP_qc_2025.csv: not in the cache, and the run is offline",
      "slams/2026/atp-australian-open.json: kept existing elo — the ATP corpus is without ATP_qc_2025.csv: not in the cache, and the run is offline",
    ]);
  });
});

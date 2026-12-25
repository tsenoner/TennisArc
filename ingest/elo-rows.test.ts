import { afterEach, describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  dedupeEloRows, fetchSeason, keepForEloRow, loadEloRows, parseEloMatchesCsv, sortEloRows,
  type EloMatchRow, type SeasonReader,
} from "./elo-rows";

const csv = readFileSync(resolve(__dirname, "fixtures/elo-matches-sample.csv"), "utf8");
const rows = parseEloMatchesCsv(csv);

const row = (over: Partial<EloMatchRow> = {}): EloMatchRow => ({
  tourneyName: "T", tourneyDate: 20240101, surface: "Hard", winnerId: "1", loserId: "2",
  winnerName: "Win A", loserName: "Lose B", round: "R32", level: "A", score: "6-4 6-4", ...over,
});

describe("parseEloMatchesCsv", () => {
  it("parses every playable row incl. W/O, RET, RR and team (level D) events", () => {
    expect(rows).toHaveLength(10);
    expect(rows.some((r) => r.round === "RR")).toBe(true);
    expect(rows.some((r) => r.level === "D")).toBe(true); // Davis Cup team event included
    expect(rows.find((r) => r.winnerId === "100" && r.loserId === "300")!.surface).toBe("Clay");
  });

  it("maps empty surface to null and keeps known surfaces", () => {
    const empty = rows.find((r) => r.winnerId === "600" && r.loserId === "601")!;
    expect(empty.surface).toBeNull();
    expect(rows.find((r) => r.surface === "Grass")).toBeDefined();
  });

  it("skips rows with an empty id or a non-numeric tourney_date", () => {
    const header = csv.split(/\r?\n/)[0];
    const bad = [
      header,
      // empty winner_id
      "x,Test,Hard,32,A,20200101,1,,,,W One,R,180,USA,25,2,,,L One,R,180,USA,25,6-0 6-0,3,F,60,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1,100,2,90",
      // non-numeric tourney_date
      "x,Test,Hard,32,A,notadate,1,5,,,W Two,R,180,USA,25,6,,,L Two,R,180,USA,25,6-0 6-0,3,F,60,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1,100,2,90",
    ].join("\n");
    expect(parseEloMatchesCsv(bad)).toHaveLength(0);
  });

  it("carries round and level for seeding", () => {
    const csv = [
      "tourney_name,surface,tourney_date,winner_id,loser_id,winner_name,loser_name,round,tourney_level",
      "Some Challenger,Hard,20240101,1,2,A B,C D,Q1,C",
    ].join("\n");
    const rows = parseEloMatchesCsv(csv);
    expect(rows[0].round).toBe("Q1");
    expect(rows[0].level).toBe("C");
  });
});

describe("keepForEloRow", () => {
  it("drops a walkover but keeps a contested retirement, default or abandonment", () => {
    for (const score of ["W/O", "Walkover", ""]) expect(keepForEloRow(row({ score }))).toBe(false);
    for (const score of ["6-4 6-4", "6-3 2-1 RET", "6-3 DEF", "5-5 ABD"]) expect(keepForEloRow(row({ score }))).toBe(true);
  });

  it("treats a missing score column as played", () => {
    expect(keepForEloRow(row({ score: undefined }))).toBe(true);
  });

  it("drops WTA ITF tiers below $50K and keeps every other level", () => {
    for (const level of ["10", "15", "25", "35", "40"]) expect(keepForEloRow(row({ level }))).toBe(false);
    for (const level of ["50", "60", "75", "80", "100", "125", "W", "PM", "G", "C", "D"]) expect(keepForEloRow(row({ level }))).toBe(true);
  });
});

describe("dedupeEloRows", () => {
  it("drops a re-listed match and keeps a rematch in another round", () => {
    const rematch = row({ round: "F" });
    expect(dedupeEloRows([row(), row(), rematch])).toEqual([row(), rematch]);
  });
});

describe("sortEloRows", () => {
  it("returns a new array sorted by (tourneyDate, original index) without mutating input", () => {
    const shuffled = [...rows].reverse();
    const snapshot = [...shuffled];
    const out = sortEloRows(shuffled);
    expect(out).not.toBe(shuffled);
    expect(shuffled).toEqual(snapshot); // input untouched
    for (let i = 1; i < out.length; i++) {
      expect(out[i].tourneyDate).toBeGreaterThanOrEqual(out[i - 1].tourneyDate);
    }
  });

  it("puts a tournament's rounds in play order, whatever order the file lists them in", () => {
    const finalFirst = ["F", "SF", "R32", "RR", "Q2", "Q1"].map((round) => row({ round }));
    expect(sortEloRows(finalFirst).map((r) => r.round)).toEqual(["Q1", "Q2", "RR", "R32", "SF", "F"]);
  });
});

describe("loadEloRows", () => {
  const header = "tourney_name,surface,tourney_date,winner_id,loser_id,winner_name,loser_name,round,tourney_level,score";

  it("reads both files of every season and returns the countable rows in play order", async () => {
    const read = vi.fn<SeasonReader>(async (_tour, year, feed) => {
      if (year < 2023) return null;
      return feed === "main"
        ? [header, `Open,Hard,${year}0101,1,2,W A,L B,F,A,6-4 6-4`, `Open,Hard,${year}0101,1,3,W A,L C,SF,A,6-4 6-4`].join("\n")
        : [header, `Open,Hard,${year}0101,3,4,L C,L D,Q1,A,6-4 6-4`, `Open,Hard,${year}0101,5,6,E F,G H,Q1,A,W/O`, `Itf,Clay,${year}0201,7,8,I J,K L,R32,25,6-0 6-0`].join("\n");
    });
    const loaded = await loadEloRows("WTA", 2024, read);
    expect(loaded.map((r) => `${r.tourneyDate} ${r.round}`)).toEqual([
      "20230101 Q1", "20230101 SF", "20230101 F", "20240101 Q1", "20240101 SF", "20240101 F",
    ]);
    expect(read).toHaveBeenCalledWith("WTA", 1968, "main");
    expect(read).toHaveBeenLastCalledWith("WTA", 2024, "qual");
  });
});

describe("fetchSeason", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
  const answer = (status: number) => vi.stubGlobal("fetch", async () => new Response("csv", { status }));

  it("reads an unpublished season (404) as null", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    answer(404);
    expect(await fetchSeason("WTA", 1969, "main")).toBeNull();
    expect(await fetchSeason("WTA", 1969, "qual")).toBeNull();
  });

  it("propagates any other failure instead of truncating the history", async () => {
    answer(500);
    await expect(fetchSeason("ATP", 2020, "main")).rejects.toThrow("main matches CSV HTTP 500 for ATP 2020");
    await expect(fetchSeason("ATP", 2020, "qual")).rejects.toThrow("HTTP 500");
  });
});

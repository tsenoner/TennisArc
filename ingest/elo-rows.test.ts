import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  BUDGET_SPENT, LEFT_TO_TOP_UP, OTHER_EDITION, cachedSeasons, corpusHoles, corpusWarnings, dedupeEloRows, eloCacheDir, fetchSeason, joinCsv,
  keepForEloRow, loadEloCorpus, loadEloRows, missingEloColumns, parseEloMatchesCsv, seasonFileName, sortEloRows,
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

const header = "tourney_name,surface,tourney_date,winner_id,loser_id,winner_name,loser_name,round,tourney_level,score";
const none = (missing = "not published upstream (404)") => ({ csv: null, missing });

/** Two seasons, 2023 and 2024, each with a tour-level file and a qualifying file; nothing before them. */
const twoSeasons: SeasonReader = async (_tour, year, feed) => {
  if (year < 2023) return none();
  return {
    csv: feed === "main"
      ? [header, `Open,Hard,${year}0101,1,2,W A,L B,F,A,6-4 6-4`, `Open,Hard,${year}0101,1,3,W A,L C,SF,A,6-4 6-4`].join("\n")
      : [header, `Open,Hard,${year}0101,3,4,L C,L D,Q1,A,6-4 6-4`, `Open,Hard,${year}0101,5,6,E F,G H,Q1,A,W/O`, `Itf,Clay,${year}0201,7,8,I J,K L,R32,25,6-0 6-0`].join("\n"),
  };
};

describe("loadEloRows", () => {
  afterEach(() => { vi.restoreAllMocks(); });

  it("reads both files of every season and returns the countable rows in play order", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const read = vi.fn<SeasonReader>(twoSeasons);
    const loaded = await loadEloRows("WTA", 2024, read);
    expect(loaded.map((r) => `${r.tourneyDate} ${r.round}`)).toEqual([
      "20230101 Q1", "20230101 SF", "20230101 F", "20240101 Q1", "20240101 SF", "20240101 F",
    ]);
    expect(read).toHaveBeenCalledWith("WTA", 1968, "main");
    expect(read).toHaveBeenLastCalledWith("WTA", 2024, "qual");
    // The tour-level seasons before 2023 are missing, and the run says so, once; and these two seasons
    // are a single week each, with a year of nothing between them.
    expect(warn.mock.calls).toEqual([
      ["WTA corpus: 55 season files not published upstream (404): WTA_1968.csv, WTA_1969.csv, WTA_1970.csv … WTA_2022.csv"],
      ["WTA corpus: nothing between 20230101 and 20240101, the seasons in between are missing"],
    ]);
  });
});

describe("loadEloCorpus", () => {
  it("counts what it read, and does not take the qualifying files from before coverage for gaps", async () => {
    const corpus = await loadEloCorpus("WTA", 2024, twoSeasons);
    expect(corpus.files).toBe(4);
    expect(corpus.parsed).toBe(10); // before scope: the walkover and the $25K ITF row are still in
    expect(corpus.rows).toHaveLength(6);
    expect(corpus.gaps.map((g) => g.file)).toEqual(Array.from({ length: 55 }, (_, i) => `WTA_${1968 + i}.csv`));
  });

  it("takes every qualifying file for missing when it has read none at all", async () => {
    // A cache with the tour-level files only: nothing in it says where the qualifying feed would begin.
    const read: SeasonReader = async (tour, year, feed) =>
      feed === "qual" ? none("not in the cache, and the run is offline") : twoSeasons(tour, year, feed);
    const corpus = await loadEloCorpus("ATP", 2024, read);
    expect(corpus.files).toBe(2);
    expect(corpus.gaps.filter((g) => g.file.includes("_qc_"))).toHaveLength(57);
    expect(corpusWarnings("ATP", corpus)).toContain(
      "ATP corpus: 57 season files not in the cache, and the run is offline: ATP_qc_1968.csv, ATP_qc_1969.csv, ATP_qc_1970.csv … ATP_qc_2024.csv",
    );
  });

  it("warns about a qualifying file that goes missing once the feed has started", async () => {
    const read: SeasonReader = async (tour, year, feed) =>
      year === 2024 && feed === "qual" ? none("not in the cache, and the run is offline") : twoSeasons(tour, year, feed);
    const corpus = await loadEloCorpus("ATP", 2024, read);
    expect(corpus.gaps.at(-1)).toEqual({ file: "ATP_qc_2024.csv", year: 2024, reason: "not in the cache, and the run is offline" });
    expect(corpusWarnings("ATP", corpus)).toContain(
      "ATP corpus: 1 season file not in the cache, and the run is offline: ATP_qc_2024.csv",
    );
  });

  it("reports a file whose header lacks a required column instead of reading it as empty", async () => {
    const read: SeasonReader = async (tour, year, feed) =>
      year === 2024 && feed === "main"
        ? { csv: "tourney_name,surface,tourney_date,winner_name,loser_name,round,tourney_level\nOpen,Hard,20240101,W A,L B,F,A" }
        : twoSeasons(tour, year, feed);
    const corpus = await loadEloCorpus("ATP", 2024, read);
    expect(corpus.files).toBe(3);
    expect(corpusWarnings("ATP", corpus)).toContain(
      "ATP corpus: 1 season file unreadable, no winner_id, loser_id column: ATP_2024.csv",
    );
  });

  it("leaves out a season of another edition, whose players would all be somebody new", async () => {
    // The cache holds Sackmann's files, where a player is a number; the mirror names him by the ATP's code.
    // Nobody in this season is known to the seasons before it by name either, so nothing joins the two.
    const read: SeasonReader = async (tour, year, feed) => {
      const season = await twoSeasons(tour, year, feed);
      if (season.csv === null || year !== 2024) return season;
      return { csv: season.csv.replace(/,(\d),(\d),/g, ",CD8$1,S0H$2,").replace(/([A-Z]) ([A-Z])(?=,)/g, "$1q $2q"), fetched: true };
    };
    const corpus = await loadEloCorpus("ATP", 2024, read);
    expect(corpus.files).toBe(2);
    expect(corpus.rows.map((r) => r.tourneyDate)).toEqual([20230101, 20230101, 20230101]);
    expect(corpus.gaps.slice(-2)).toEqual(["ATP_2024.csv", "ATP_qc_2024.csv"].map((file) => (
      { file, year: 2024, reason: "of another edition than the seasons before it (its player ids are of another kind)" }
    )));
    expect(corpus.fetched).toEqual(["ATP_2024.csv", "ATP_qc_2024.csv"]);
    expect(corpusWarnings("ATP", corpus)).toEqual(expect.arrayContaining([
      "ATP corpus: 2 season files came from upstream, not from the cache: ATP_2024.csv, ATP_qc_2024.csv",
      "ATP corpus: 2 season files of another edition than the seasons before it (its player ids are of another kind): ATP_2024.csv, ATP_qc_2024.csv",
    ]));
    // A corpus that is the mirror's from its first season on is one edition, and whole.
    const mirror: SeasonReader = async (tour, year, feed) => {
      const season = await twoSeasons(tour, year, feed);
      return season.csv === null ? season : { csv: season.csv.replace(/,(\d),(\d),/g, ",CD8$1,S0H$2,") };
    };
    expect((await loadEloCorpus("ATP", 2024, mirror)).files).toBe(4);
  });

  it("takes a season in ATP codes on top of numbered ones when its players are known by name, under their numbers", async () => {
    // What the top-up hands the loader: TML's rows, whose players the cached seasons already know.
    const coded = (csv: string): string => csv.replace(/,(\d),(\d),/g, ",CD8$1,S0H$2,");
    const read: SeasonReader = async (tour, year, feed) => {
      const season = await twoSeasons(tour, year, feed);
      return season.csv === null || year !== 2024 ? season : { csv: coded(season.csv) };
    };
    const corpus = await loadEloCorpus("ATP", 2024, read);
    expect(corpus.files).toBe(4);
    expect(corpus.gaps.filter((g) => g.year >= 2023)).toEqual([]);
    expect(corpus.rows.map((r) => `${r.tourneyDate} ${r.winnerId}-${r.loserId}`)).toEqual([
      "20230101 3-4", "20230101 1-3", "20230101 1-2", "20240101 3-4", "20240101 1-3", "20240101 1-2",
    ]);
    // The same rows beside a numbered season file, as a top-up's sidecar: joined the same way.
    const beside: SeasonReader = async (tour, year, feed) => {
      const season = await twoSeasons(tour, year, feed);
      if (season.csv === null || year !== 2023 || feed !== "main") return year === 2024 ? none() : season;
      return { csv: season.csv, more: [coded(`${header}\nOpen,Hard,20230301,2,1,L B,W A,F,A,6-4 6-4`)] };
    };
    const topped = await loadEloCorpus("ATP", 2023, beside);
    expect(topped.rows.at(-1)).toMatchObject({ tourneyDate: 20230301, winnerId: "2", loserId: "1" });
    expect(topped.gaps.filter((g) => g.year >= 2023)).toEqual([]);
    // And a sidecar nobody of which is known is left out, and named, while its season file stays.
    const strangers: SeasonReader = async (tour, year, feed) => {
      const season = await beside(tour, year, feed);
      return "more" in season && season.more ? { ...season, more: [coded(`${header}\nOpen,Hard,20230301,2,1,X Y,Z Q,F,A,6-4 6-4`)] } : season;
    };
    const refused = await loadEloCorpus("ATP", 2023, strangers);
    expect(refused.rows.map((r) => r.tourneyDate)).toEqual([20230101, 20230101, 20230101]);
    expect(refused.gaps.at(-1)).toEqual({ file: "ATP_2023.topup.csv", year: 2023, reason: OTHER_EDITION });
    expect(refused.fingerprint).toBe((await loadEloCorpus("ATP", 2023, async (t, y, f) => (y === 2024 ? none() : twoSeasons(t, y, f)))).fingerprint);
  });

  it("fingerprints the files it read: the same bytes give the same one, a changed byte another", async () => {
    const same = await loadEloCorpus("WTA", 2024, twoSeasons);
    const again = await loadEloCorpus("WTA", 2024, twoSeasons);
    const edited = await loadEloCorpus("WTA", 2024, async (tour, year, feed) => {
      const season = await twoSeasons(tour, year, feed);
      return season.csv && year === 2024 && feed === "main" ? { csv: season.csv.replace("6-4 6-4", "6-4 6-3") } : season;
    });
    const shorter = await loadEloCorpus("WTA", 2023, twoSeasons);
    expect(same.fingerprint).toMatch(/^[0-9a-f]{12}$/);
    expect(again.fingerprint).toBe(same.fingerprint);
    expect(edited.fingerprint).not.toBe(same.fingerprint);
    expect(shorter.fingerprint).not.toBe(same.fingerprint);
  });
});

describe("corpusHoles", () => {
  const played = (...dates: number[]) => dates.map((tourneyDate) => row({ tourneyDate }));

  it("finds a stretch of more than two months with no match", () => {
    expect(corpusHoles(played(20260518, 20260601, 20260601, 20270104, 20270111))).toEqual([{ from: 20260601, to: 20270104 }]);
    expect(corpusHoles(played(20260518, 20260601, 20260608))).toEqual([]);
    expect(corpusHoles([])).toEqual([]);
  });

  it("lets an off-season pass, and the 2020 shutdown", () => {
    expect(corpusHoles(played(20141121, 20150104))).toEqual([]); // 44 days: the longest off-season on record
    expect(corpusHoles(played(20200309, 20200817))).toEqual([]); // 161 days, but nobody played
    expect(corpusHoles(played(20190309, 20190817))).toEqual([{ from: 20190309, to: 20190817 }]); // the same silence a year earlier
  });

  it("is reported by the corpus that has one, and warned about", async () => {
    // A cache that stops in June 2026 with the 2027 season fetched on top of it.
    const read: SeasonReader = async (_tour, year, feed) => {
      if (feed === "qual" || (year !== 2026 && year !== 2027)) return none();
      return { csv: [header, `Open,Hard,${year === 2026 ? 20260601 : 20270104},1,2,W A,L B,F,A,6-4 6-4`].join("\n") };
    };
    const corpus = await loadEloCorpus("ATP", 2027, read);
    expect(corpus.holes).toEqual([{ from: 20260601, to: 20270104 }]);
    expect(corpusWarnings("ATP", corpus).at(-1)).toBe(
      "ATP corpus: nothing between 20260601 and 20270104, the seasons in between are missing",
    );
  });
});

describe("missingEloColumns", () => {
  it("names the required columns a header lacks, and none for a complete one", () => {
    expect(missingEloColumns(`${header}\r\nrow`)).toEqual([]);
    expect(missingEloColumns("tourney_name,tourney_date,winner_id,loser_id,winner_name,loser_name")).toEqual(["round", "tourney_level"]);
    expect(missingEloColumns("")).toHaveLength(8);
  });
});

describe("fetchSeason", () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  const answer = (status: number) => vi.stubGlobal("fetch", async () => new Response("csv", { status }));

  it("reads an unpublished season (404) as missing, with the reason", async () => {
    answer(404);
    expect(await fetchSeason("WTA", 1969, "main")).toEqual({ csv: null, missing: "not published upstream (404)" });
    expect(await fetchSeason("WTA", 1969, "qual")).toEqual({ csv: null, missing: "not published upstream (404)" });
  });

  it("makes the men's lower-level season of TML's Challenger file and its qualifying file, and of one when the other is not out", async () => {
    const files: Record<string, string> = {
      "https://stats.tennismylife.org/data/2026_challenger.csv": "round,tourney_name\nF,Noumea\n",
      "https://stats.tennismylife.org/data/atp_quali/2026_atp_quali.csv": "\uFEFFround,tourney_name\nQ1,Brisbane\n",
      "https://stats.tennismylife.org/data/2006_challenger.csv": "round,tourney_name\nF,Andrezieux\n",
    };
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => { asked.push(url); return new Response(files[url] ?? "", { status: url in files ? 200 : 404 }); });
    expect(await fetchSeason("ATP", 2026, "qual")).toEqual({ csv: "round,tourney_name\nF,Noumea\nQ1,Brisbane\n" });
    expect(await fetchSeason("ATP", 2006, "qual")).toEqual({ csv: "round,tourney_name\nF,Andrezieux\n" }); // no qualifying file before 2007
    expect(await fetchSeason("ATP", 1975, "qual")).toEqual({ csv: null, missing: "no upstream publishes it" });
    expect(await fetchSeason("WTA", 2027, "qual")).toEqual({ csv: null, missing: "no upstream publishes it" });
    expect(asked).toEqual(Object.keys(files));
    expect(await fetchSeason("WTA", 2026, "main")).toEqual({ csv: null, missing: "not published upstream (404)" });
    expect(asked.at(-1)).toBe("https://stats.tennismylife.org/data/2026_wta.csv");
  });

  it("propagates any other failure instead of truncating the history", async () => {
    answer(500);
    await expect(fetchSeason("ATP", 2020, "main")).rejects.toThrow("main matches CSV HTTP 500 for ATP 2020");
    await expect(fetchSeason("ATP", 2020, "qual")).rejects.toThrow("HTTP 500");
  });
});

describe("cachedSeasons", () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "elo-cache-")); });
  afterEach(() => { rmSync(dir, { recursive: true, force: true }); vi.unstubAllEnvs(); });
  const season = (tour: string, year: number) => `${header}\n${tour} Open,Hard,${year}0101,1,2,W A,L B,F,A,6-4 6-4`;
  const upstream = () => vi.fn<SeasonReader>(async (tour, year) => ({ csv: season(tour, year) }));
  // Spelled out, so that a shell with ELO_OFFLINE set, or a new year, can't change what these tests see.
  const online = { offline: false, openYear: 2027 };

  it("reads a season from the cache without asking upstream", async () => {
    writeFileSync(join(dir, "WTA_qc_2019.csv"), "cached");
    const fetch = upstream();
    expect(await cachedSeasons({ dir, fetch, ...online })("WTA", 2019, "qual")).toEqual({ csv: "cached" });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("fetches a season the cache lacks and keeps it, so the next run reads the same bytes", async () => {
    const fetch = upstream();
    const read = cachedSeasons({ dir, fetch, ...online });
    expect(await read("ATP", 2019, "main")).toEqual({ csv: season("ATP", 2019), fetched: true });
    expect(readFileSync(join(dir, "ATP_2019.csv"), "utf8")).toBe(season("ATP", 2019));
    expect(await read("ATP", 2019, "main")).toEqual({ csv: season("ATP", 2019) });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("fills an empty cache a few files a run, and goes on where the last run stopped", async () => {
    const fetch = upstream();
    const firstRun = cachedSeasons({ dir, fetch, ...online, budget: { left: 2 } });
    expect(await firstRun("ATP", 2001, "main")).toEqual({ csv: season("ATP", 2001), fetched: true });
    expect(await firstRun("ATP", 2002, "main")).toEqual({ csv: season("ATP", 2002), fetched: true });
    expect(await firstRun("ATP", 2003, "main")).toEqual({ csv: null, missing: BUDGET_SPENT });
    expect(await firstRun("ATP", 2001, "main")).toEqual({ csv: season("ATP", 2001) }); // from the cache: costs nothing
    const nextRun = cachedSeasons({ dir, fetch, ...online, budget: { left: 2 } });
    expect(await nextRun("ATP", 2003, "main")).toEqual({ csv: season("ATP", 2003), fetched: true });
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("spends none of a run's budget on a season nobody publishes, and stops at the run's time limit", async () => {
    const fetch = upstream();
    const read = cachedSeasons({ dir, fetch, ...online, budget: { left: 1 } });
    expect(await read("ATP", 1970, "qual")).toEqual({ csv: null, missing: "no upstream publishes it" }); // before Challengers
    expect(await read("WTA", 2027, "qual")).toEqual({ csv: null, missing: "no upstream publishes it" }); // after the archive
    expect(await read("ATP", 2001, "main")).toEqual({ csv: season("ATP", 2001), fetched: true });
    const late = cachedSeasons({ dir, fetch, ...online, budget: { left: 5, until: Date.now() - 1 } });
    expect(await late("ATP", 2002, "main")).toEqual({ csv: null, missing: BUDGET_SPENT });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("a filling cache asks once a week, not every run, for a lower-level file upstream does not have", async () => {
    const fetch = vi.fn<SeasonReader>(async (tour, year, feed) => (feed === "qual" ? { csv: null, missing: "not published upstream (404)" } : { csv: season(tour, year) }));
    const firstRun = cachedSeasons({ dir, fetch, ...online, budget: { left: 3 } });
    expect(await firstRun("WTA", 1970, "qual")).toEqual({ csv: null, missing: "not published upstream (404)" });
    const nextRun = cachedSeasons({ dir, fetch, ...online, budget: { left: 1 } });
    expect(await nextRun("WTA", 1970, "qual")).toEqual({ csv: null, missing: "not published upstream (404)" }); // not asked, and free
    expect(await nextRun("WTA", 1971, "main")).toEqual({ csv: season("WTA", 1971), fetched: true });
    expect(fetch).toHaveBeenCalledTimes(2);
    // A week on it is asked again; and last year's file, which may yet be published, is asked every run.
    writeFileSync(join(dir, "unpublished.json"), JSON.stringify({ "WTA_qc_1970.csv": new Date(Date.now() - 8 * 86_400_000).toISOString() }));
    const later = cachedSeasons({ dir, fetch, ...online, budget: { left: 5 } });
    await later("WTA", 1970, "qual");
    await later("WTA", 2026, "qual");
    await cachedSeasons({ dir, fetch, ...online, budget: { left: 5 } })("WTA", 2026, "qual");
    expect(fetch).toHaveBeenCalledTimes(5);
    // A tour-level season that answers 404 is upstream failing: never written down.
    const failing = vi.fn<SeasonReader>(async () => ({ csv: null, missing: "not published upstream (404)" }));
    await cachedSeasons({ dir, fetch: failing, ...online, budget: { left: 5 } })("ATP", 1990, "main");
    await cachedSeasons({ dir, fetch: failing, ...online, budget: { left: 5 } })("ATP", 1990, "main");
    expect(failing).toHaveBeenCalledTimes(2);
    // And a reader without a budget (backfill-elo) keeps asking, as it always has.
    await cachedSeasons({ dir, fetch, ...online })("WTA", 1970, "qual");
    await cachedSeasons({ dir, fetch, ...online })("WTA", 1970, "qual");
    expect(fetch).toHaveBeenCalledTimes(7);
  });

  it("leaves the seasons the top-up keeps to it, and reads what the top-up put beside a season", async () => {
    const fetch = upstream();
    const read = cachedSeasons({ dir, fetch, ...online, leftToTopUp: (_, year) => year >= 2026 });
    expect(await read("ATP", 2026, "main")).toEqual({ csv: null, missing: LEFT_TO_TOP_UP });
    expect(fetch).not.toHaveBeenCalled();
    writeFileSync(join(dir, "ATP_2026.csv"), "cached");
    writeFileSync(join(dir, "ATP_2026.topup.csv"), "later rows");
    expect(await read("ATP", 2026, "main")).toEqual({ csv: "cached", more: ["later rows"] });
  });

  it("does not keep an answer that is not a season file, which would be that season for good", async () => {
    for (const body of ["<html><body>Too many requests</body></html>", "", header, `${header}\n`]) {
      const read = cachedSeasons({ dir, fetch: async () => ({ csv: body }), ...online });
      expect(await read("ATP", 2019, "main")).toEqual({ csv: body, fetched: true });
      expect(existsSync(join(dir, "ATP_2019.csv"))).toBe(false);
    }
  });

  it("never writes over a file in the cache, not even the one of the season still being played", async () => {
    writeFileSync(join(dir, "ATP_2027.csv"), "cached in January");
    const fetch = upstream();
    expect(await cachedSeasons({ dir, fetch, ...online })("ATP", 2027, "main")).toEqual({ csv: "cached in January" });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("does not keep the season still being played, which would freeze it half-way", async () => {
    const fetch = upstream();
    const read = cachedSeasons({ dir, fetch, ...online });
    expect(await read("ATP", 2027, "main")).toEqual({ csv: season("ATP", 2027), fetched: true });
    await read("ATP", 2027, "main");
    expect(existsSync(join(dir, "ATP_2027.csv"))).toBe(false);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("does not record a 404, and reads an empty file left by an earlier version as unpublished", async () => {
    const fetch = vi.fn<SeasonReader>(async () => none());
    const read = cachedSeasons({ dir, fetch, ...online });
    expect(await read("WTA", 2019, "main")).toEqual(none());
    expect(existsSync(join(dir, "WTA_2019.csv"))).toBe(false);
    writeFileSync(join(dir, "ATP_qc_1970.csv"), "");
    expect(await read("ATP", 1970, "qual")).toEqual(none("recorded in the cache as unpublished"));
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("asks again for the season still being played when all the cache has of it is an old 404", async () => {
    writeFileSync(join(dir, "ATP_2027.csv"), "");
    const fetch = upstream();
    expect(await cachedSeasons({ dir, fetch, ...online })("ATP", 2027, "main")).toEqual({ csv: season("ATP", 2027), fetched: true });
    expect(readFileSync(join(dir, "ATP_2027.csv"), "utf8")).toBe(""); // and still nothing of it is kept
    expect(await cachedSeasons({ dir, fetch, offline: true, openYear: 2027 })("ATP", 2027, "main")).toEqual(
      none("recorded in the cache as unpublished"),
    );
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("never asks upstream when offline: a season outside the cache is missing", async () => {
    const fetch = upstream();
    expect(await cachedSeasons({ dir, fetch, offline: true })("ATP", 2019, "main")).toEqual(
      none("not in the cache, and the run is offline"),
    );
    expect(fetch).not.toHaveBeenCalled();
    expect(existsSync(join(dir, "ATP_2019.csv"))).toBe(false);
  });

  it("takes its directory and the offline switch from the environment", async () => {
    vi.stubEnv("ELO_CACHE_DIR", dir);
    vi.stubEnv("ELO_OFFLINE", "1");
    expect(eloCacheDir()).toBe(dir);
    writeFileSync(join(dir, seasonFileName("WTA", 2020, "main")), "cached");
    const fetch = upstream();
    const read = cachedSeasons({ fetch });
    expect(await read("WTA", 2020, "main")).toEqual({ csv: "cached" });
    expect(await read("WTA", 2021, "main")).toEqual(none("not in the cache, and the run is offline"));
    expect(fetch).not.toHaveBeenCalled();
    vi.stubEnv("ELO_CACHE_DIR", "");
    expect(eloCacheDir()).toBe(resolve(process.cwd(), "ingest/.cache/elo"));
  });
});

describe("joinCsv", () => {
  it("puts the rows of several files under the first one's header, by column name", () => {
    const challengers = "tourney_name,round,score\nNoumea,F,6-4 6-4\n";
    const qualifying = "\uFEFFround,tourney_name,indoor,score\nQ1,Brisbane,O,7-5 6-3\n\n";
    expect(joinCsv([challengers, qualifying])).toBe("tourney_name,round,score\nNoumea,F,6-4 6-4\nBrisbane,Q1,7-5 6-3\n");
    expect(joinCsv([challengers])).toBe(challengers);
  });
});

import { mkdtempSync, existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { cachedSeasons, loadEloCorpus, withAliases } from "./elo-rows";
import { compareSeasons, lastTopUpWrite, laterRows, pendingTopUps, topUpSeasons } from "./elo-topup";
import { TML_INDEX_URL } from "./sources";

const HEAD = "tourney_id,tourney_name,surface,tourney_level,tourney_date,winner_id,winner_name,loser_id,loser_name,score,round";
const row = (date: number, event: string, w: [string, string], l: [string, string], round = "F", score = "6-4 6-4"): string =>
  `x,${event},Hard,A,${date},${w[0]},${w[1]},${l[0]},${l[1]},${score},${round}`;
const csv = (...rows: string[]): string => `${[HEAD, ...rows].join("\n")}\n`;

// The cached file names players by Sackmann's numbers, upstream by the ATP's codes, as in production.
const A: [string, string] = ["100", "Ann Ace"], B: [string, string] = ["200", "Bea Break"], C: [string, string] = ["300", "Cy Chip"];
const a: [string, string] = ["A0AA", "Ann Ace"], b: [string, string] = ["B0BB", "Bea Break"], c: [string, string] = ["C0CC", "Cy Chip"];
const cached = csv(row(20260105, "Brisbane", A, B), row(20260525, "Roland Garros", B, C, "R128"));

const TML = "https://stats.tennismylife.org/data";
const NOW = new Date("2027-01-02T02:00:00Z");
const upstreamOf = (files: Record<string, string>, mtime = "2026-12-30T00:00:00Z") => {
  const asked: string[] = [];
  const get = async (url: string): Promise<string> => {
    asked.push(url);
    if (url === TML_INDEX_URL) return JSON.stringify({ files: Object.keys(files).map((name) => ({ url: `${TML}/${name}`, mtime })) });
    const name = url.slice(TML.length + 1);
    if (!(name in files)) throw new Error(`HTTP 404 ${url}`);
    return files[name];
  };
  return { asked, get };
};
const dir = (): string => mkdtempSync(join(tmpdir(), "elo-topup-"));
const quiet = { pauseMs: 0, warn: () => {} };

describe("compareSeasons: is the upstream copy a superset?", () => {
  it("is one when every cached match is in it, whatever the ids and the dates", () => {
    const fresh = csv(row(20260104, "Brisbane", a, b), row(20260526, "Roland Garros", b, c, "R128"), row(20260629, "Wimbledon", a, c));
    expect(compareSeasons(cached, fresh)).toEqual({ superset: true, oldRows: 2, newRows: 3, lost: 0 });
  });

  it("is not one when a cached match is gone, even with more rows", () => {
    const fresh = csv(row(20260104, "Brisbane", a, b), row(20260629, "Wimbledon", a, c), row(20260706, "Newport", a, b, "SF"));
    expect(compareSeasons(cached, fresh)).toMatchObject({ superset: false, lost: 1 });
  });

  it("is not one with fewer rows, and does not count a cached walkover as a lost match", () => {
    const withWalkover = csv(row(20260105, "Brisbane", A, B), row(20260112, "Adelaide", A, C, "QF", "W/O"));
    expect(compareSeasons(withWalkover, csv(row(20260105, "Brisbane", a, b)))).toMatchObject({ superset: false, lost: 0 });
  });

  it("counts a pair that met twice in the same round twice", () => {
    const twice = csv(row(20260105, "Brisbane", A, B), row(20260401, "Miami", A, B));
    expect(compareSeasons(twice, csv(row(20260105, "Brisbane", a, b), row(20260629, "Wimbledon", a, c)))).toMatchObject({ superset: false, lost: 1 });
  });
});

describe("laterRows: what a kept file gains", () => {
  it("takes only rows dated after the cached file ends, and not a match it already holds under a later day", () => {
    const fresh = csv(
      row(20260104, "Brisbane", a, b),                       // before the end: already there
      row(20260301, "Dubai", c, a),                          // before the end, and not cached: left out, it is not "later"
      row(20260527, "Roland Garros", b, c, "R128"),          // the cached RG match, dated by its day
      row(20260629, "Wimbledon", a, c),
    );
    expect(laterRows(cached, fresh)).toBe(csv(row(20260629, "Wimbledon", a, c)));
    expect(laterRows(cached, csv(row(20260104, "Brisbane", a, b)))).toBeNull();
  });
});

describe("laterRows: the cached file's last day", () => {
  it("takes a match of that day the cached file does not hold, and not the one it holds", () => {
    const fresh = csv(row(20260525, "Roland Garros", b, c, "R128"), row(20260525, "Roland Garros", a, b, "R128"));
    expect(laterRows(cached, fresh)).toBe(csv(row(20260525, "Roland Garros", a, b, "R128")));
  });
});

describe("topUpSeasons: what it remembers between runs", () => {
  const LATER = new Date(NOW.getTime() + 4 * 3_600_000);
  const grown = csv(row(20260104, "Brisbane", a, b), row(20260526, "Roland Garros", b, c, "R128"), row(20260629, "Wimbledon", a, c));

  it("marks a season unfinished while its download fails, and finished once it is in", async () => {
    const d = dir();
    writeFileSync(join(d, "ATP_2026.csv"), cached);
    const up = upstreamOf({ "2026.csv": grown, "2026_challenger.csv": csv(row(20260105, "Noumea", a, b)) });
    const failing = async (url: string): Promise<string> => {
      if (url.endsWith("2026_challenger.csv")) throw new Error("timed out");
      return up.get(url);
    };
    await expect(topUpSeasons({ dir: d, now: NOW, get: failing, ...quiet })).rejects.toThrow("timed out");
    expect(pendingTopUps(d)).toEqual(["ATP_qc_2026.csv"]); // the tour-level file is in, the lower level is not
    await topUpSeasons({ dir: d, now: new Date(NOW.getTime() + 60_000), get: up.get, ...quiet });
    expect(pendingTopUps(d)).toEqual([]);
    expect(pendingTopUps(dir())).toEqual([]); // no state at all: nothing is known to be unfinished
    // and it knows when each tour last gained rows
    expect(lastTopUpWrite("ATP", d)).toBe(new Date(NOW.getTime() + 60_000).toISOString());
    expect(lastTopUpWrite("WTA", d)).toBeUndefined();
  });

  it("begins no download after its time is up, and leaves the season marked unfinished", async () => {
    const d = dir();
    const up = upstreamOf({ "2026.csv": grown });
    const res = await topUpSeasons({ dir: d, now: NOW, get: up.get, until: Date.now() - 1, ...quiet });
    expect(res).toMatchObject({ fetched: [], deferred: ["ATP_2026.csv"] });
    expect(up.asked).toEqual([TML_INDEX_URL]);
    expect(pendingTopUps(d)).toEqual(["ATP_2026.csv"]);
  });

  it("looks at a season again when the cache no longer holds what it held, and does not take a file copied in for TML's", async () => {
    const d = dir();
    const up = upstreamOf({ "2026.csv": grown });
    await topUpSeasons({ dir: d, now: NOW, get: up.get, ...quiet });                 // an empty cache: TML's copy is the season
    writeFileSync(join(d, "ATP_2026.csv"), cached);                                   // then the June cache is copied over it
    const again = await topUpSeasons({ dir: d, now: LATER, get: up.get, ...quiet }); // same upstream copy, another file
    expect(again).toMatchObject({ fetched: [`${TML}/2026.csv`], replaced: ["ATP_2026.csv"] });
    // ... and one that is no superset of the copied file is put beside it, not over it
    const d2 = dir();
    const other = upstreamOf({ "2026.csv": csv(row(20260104, "Brisbane", a, b), row(20260629, "Wimbledon", a, c)) });
    await topUpSeasons({ dir: d2, now: NOW, get: other.get, ...quiet });
    writeFileSync(join(d2, "ATP_2026.csv"), cached);
    expect(await topUpSeasons({ dir: d2, now: LATER, get: other.get, ...quiet })).toMatchObject({ replaced: [], toppedUp: ["ATP_2026.csv"] });
    expect(readFileSync(join(d2, "ATP_2026.csv"), "utf8")).toBe(cached);
    // a deleted file is fetched again
    const d3 = dir();
    await topUpSeasons({ dir: d3, now: NOW, get: up.get, ...quiet });
    rmSync(join(d3, "ATP_2026.csv"));
    expect(await topUpSeasons({ dir: d3, now: LATER, get: up.get, ...quiet })).toMatchObject({ created: ["ATP_2026.csv"] });
  });

  it("replaces a file TML itself made when TML corrects a name in it, and keeps the old copy", async () => {
    const d = dir();
    const first = csv(row(20270104, "Brisbane", a, b), row(20270105, "Brisbane", c, b, "SF"));
    await topUpSeasons({ dir: d, now: NOW, get: upstreamOf({ "2027.csv": first }).get, ...quiet });
    const bea: [string, string] = ["B0BB", "Beatrice Break"];
    const fixed = csv(row(20270104, "Brisbane", a, bea), row(20270105, "Brisbane", c, bea, "SF"), row(20270105, "Brisbane", a, c, "SF"));
    const res = await topUpSeasons({ dir: d, now: LATER, get: upstreamOf({ "2027.csv": fixed }, "2027-01-02T01:00:00Z").get, ...quiet });
    expect(res).toMatchObject({ replaced: ["ATP_2027.csv"], toppedUp: [] });
    expect(readFileSync(join(d, "ATP_2027.csv"), "utf8")).toBe(fixed);
    expect(readFileSync(join(d, "ATP_2027.csv.replaced-2027-01-02"), "utf8")).toBe(first);
    expect(existsSync(join(d, "ATP_2027.topup.csv"))).toBe(false);
  });
});

describe("topUpSeasons", () => {
  it("makes one request, for the index, when the upstream copies are the ones already handled", async () => {
    const d = dir();
    writeFileSync(join(d, "ATP_2026.csv"), cached);
    const up = upstreamOf({ "2026.csv": csv(row(20260104, "Brisbane", a, b), row(20260629, "Wimbledon", a, c)) });
    await topUpSeasons({ dir: d, now: NOW, get: up.get, ...quiet });
    expect(up.asked).toEqual([TML_INDEX_URL, `${TML}/2026.csv`]);

    // Within three hours: no request at all. Later, with nothing new upstream: the index only.
    const again = upstreamOf({ "2026.csv": "never read" });
    expect(await topUpSeasons({ dir: d, now: new Date(NOW.getTime() + 3_600_000), get: again.get, ...quiet })).toMatchObject({ asked: false });
    expect(again.asked).toEqual([]);
    await topUpSeasons({ dir: d, now: new Date(NOW.getTime() + 24 * 3_600_000), get: again.get, ...quiet });
    expect(again.asked).toEqual([TML_INDEX_URL]);
  });

  it("keeps a cached file the upstream copy is no superset of, byte for byte, and puts the later rows beside it", async () => {
    const d = dir();
    writeFileSync(join(d, "ATP_2026.csv"), cached);
    const warnings: string[] = [];
    const up = upstreamOf({ "2026.csv": csv(row(20260104, "Brisbane", a, b), row(20260629, "Wimbledon", a, c)) }); // no RG match
    const result = await topUpSeasons({ dir: d, now: NOW, get: up.get, pauseMs: 0, warn: (m) => warnings.push(m) });
    expect(result.toppedUp).toEqual(["ATP_2026.csv"]);
    expect(readFileSync(join(d, "ATP_2026.csv"), "utf8")).toBe(cached);
    expect(readFileSync(join(d, "ATP_2026.topup.csv"), "utf8")).toBe(csv(row(20260629, "Wimbledon", a, c)));
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("ATP_2026.csv kept as cached");
  });

  it("replaces a cached file with a superset, and keeps the replaced copy beside it", async () => {
    const d = dir();
    writeFileSync(join(d, "ATP_2026.csv"), cached);
    const fresh = csv(row(20260104, "Brisbane", a, b), row(20260526, "Roland Garros", b, c, "R128"), row(20260629, "Wimbledon", a, c));
    const result = await topUpSeasons({ dir: d, now: NOW, get: upstreamOf({ "2026.csv": fresh }).get, ...quiet });
    expect(result.replaced).toEqual(["ATP_2026.csv"]);
    expect(readFileSync(join(d, "ATP_2026.csv"), "utf8")).toBe(fresh);
    expect(readFileSync(join(d, "ATP_2026.csv.replaced-2027-01-02"), "utf8")).toBe(cached);
  });

  it("never touches a season older than last year, and creates the files the cache lacks", async () => {
    const d = dir();
    writeFileSync(join(d, "ATP_2025.csv"), cached);
    const up = upstreamOf({ "2025.csv": "newer", "2026_wta.csv": csv(row(20260629, "Wimbledon", A, C)), "2027.csv": csv(row(20270104, "Brisbane", a, b)) });
    const result = await topUpSeasons({ dir: d, now: NOW, get: up.get, ...quiet });
    expect(up.asked).not.toContain(`${TML}/2025.csv`);
    expect(readFileSync(join(d, "ATP_2025.csv"), "utf8")).toBe(cached);
    expect(result.created.sort()).toEqual(["ATP_2027.csv", "WTA_2026.csv"]);
  });

  it("joins the men's Challenger and qualifying files into the one lower-level season file", async () => {
    const d = dir();
    const up = upstreamOf({ "2026_challenger.csv": csv(row(20260105, "Noumea", a, b)), "atp_quali/2026_atp_quali.csv": csv(row(20260104, "Brisbane", c, b, "Q1")) });
    await topUpSeasons({ dir: d, now: NOW, get: up.get, ...quiet });
    expect(readFileSync(join(d, "ATP_qc_2026.csv"), "utf8")).toBe(csv(row(20260105, "Noumea", a, b), row(20260104, "Brisbane", c, b, "Q1")));
  });

  it("stops at the download limit and goes on in the next run", async () => {
    const d = dir();
    const files = { "2026.csv": csv(row(20260104, "Brisbane", a, b)), "2026_wta.csv": csv(row(20260104, "Brisbane", A, B)) };
    const first = await topUpSeasons({ dir: d, now: NOW, get: upstreamOf(files).get, maxFetches: 1, ...quiet });
    expect(first).toMatchObject({ created: ["ATP_2026.csv"], deferred: ["WTA_2026.csv"] });
    const second = await topUpSeasons({ dir: d, now: new Date(NOW.getTime() + 60_000), get: upstreamOf(files).get, maxFetches: 1, ...quiet });
    expect(second).toMatchObject({ asked: true, created: ["WTA_2026.csv"], deferred: [] });
  });

  it("leaves the cache as it was when the index can't be read", async () => {
    const d = dir();
    writeFileSync(join(d, "ATP_2026.csv"), cached);
    await expect(topUpSeasons({ dir: d, now: NOW, get: async () => { throw new Error("HTTP 503"); }, ...quiet })).rejects.toThrow("503");
    expect(readdirSync(d)).toEqual(["ATP_2026.csv"]);
  });
});

describe("a topped-up season in the corpus", () => {
  it("is read with its later rows, and a player is one player across the two id spaces", async () => {
    const d = dir();
    writeFileSync(join(d, "ATP_2026.csv"), cached);
    writeFileSync(join(d, "ATP_2026.topup.csv"), csv(row(20260629, "Wimbledon", a, c), row(20260706, "Newport", ["N0NN", "Nia New"], b)));
    const read = cachedSeasons({ dir: d, offline: true });
    const { rows } = await loadEloCorpus("ATP", 2026, read);
    expect(rows.map((r) => [r.tourneyName, r.winnerId, r.loserId])).toEqual([
      ["Brisbane", "100", "200"], ["Roland Garros", "200", "300"], ["Wimbledon", "100", "300"], ["Newport", "N0NN", "200"],
    ]);
    expect(existsSync(join(d, "ATP_2027.csv"))).toBe(false);
  });

  it("does not replay a match twice that the top-up lists under another spelling and another day", async () => {
    const d = dir();
    const D: [string, string] = ["400", "Daniel Merida Aguilar"], E: [string, string] = ["500", "Bu Yunchaokete"];
    const m: [string, string] = ["M0MM", "Daniel Merida"], u: [string, string] = ["B0UU", "Yunchaokete Bu"];
    writeFileSync(join(d, "ATP_2026.csv"), csv(
      row(20260105, "Brisbane", D, E), row(20260525, "Roland Garros", D, E, "R32"), row(20260601, "Birmingham CH", E, D, "QF"),
    ));
    writeFileSync(join(d, "ATP_2026.topup.csv"), csv(
      row(20260604, "Roland Garros", m, u, "R32"), // the cached match, by its day and in TML's spellings
      row(20260605, "Birmingham", u, m, "QF"),     // and the Challenger one, which Sackmann calls "Birmingham CH"
      row(20260613, "Ilkley", u, m, "QF"),         // the same two in the same round of the next event: another match
      row(20260629, "Wimbledon", m, u, "R32"),
    ));
    const { rows } = await loadEloCorpus("ATP", 2026, cachedSeasons({ dir: d, offline: true }));
    expect(rows.map((r) => `${r.tourneyDate} ${r.tourneyName} ${r.winnerId}-${r.loserId}`)).toEqual([
      "20260105 Brisbane 400-500", "20260525 Roland Garros 400-500", "20260601 Birmingham CH 500-400",
      "20260613 Ilkley 500-400", "20260629 Wimbledon 400-500",
    ]);
  });

  it("takes the namesake of a player long gone for a newcomer, and knows nobody by two initials", async () => {
    const d = dir();
    const old: [string, string] = ["900", "Sam Old"], J: [string, string] = ["910", "J M Potro"];
    writeFileSync(join(d, "ATP_2019.csv"), csv(row(20190107, "Brisbane", old, A)));
    writeFileSync(join(d, "ATP_2026.csv"), csv(row(20260105, "Brisbane", A, B), row(20260112, "Adelaide", J, B)));
    writeFileSync(join(d, "ATP_2026.topup.csv"), csv(
      row(20260629, "Wimbledon", ["S0LD", "Sam Old"], a), // seven years after the last match of a Sam Old
      row(20260706, "Newport", ["J0MM", "J M"], b),       // both words are in "J M Potro", and neither is a name
    ));
    const { rows } = await loadEloCorpus("ATP", 2026, cachedSeasons({ dir: d, offline: true }));
    expect(rows.slice(-2).map((r) => [r.winnerId, r.loserId])).toEqual([["S0LD", "100"], ["J0MM", "200"]]);
  });

  it("knows a player whose name upstream shortens or turns round, when only one player fits", async () => {
    const d = dir();
    const D: [string, string] = ["400", "Daniel Merida Aguilar"], E: [string, string] = ["500", "Bu Yunchaokete"];
    const F: [string, string] = ["600", "Jea Moon Lee"], G: [string, string] = ["700", "Ann Lee Ace"], H: [string, string] = ["800", "Ann Ace Lee"];
    writeFileSync(join(d, "ATP_2026.csv"), csv(row(20260105, "Brisbane", D, E), row(20260112, "Adelaide", F, G), row(20260119, "Hobart", H, D)));
    writeFileSync(join(d, "ATP_2026.topup.csv"), csv(
      row(20260629, "Wimbledon", ["M0MM", "Daniel Merida"], ["B0UU", "Yunchaokete Bu"]),
      row(20260706, "Newport", ["L0LL", "Jordan Lee"], ["A0LL", "Ann Lee"]),   // another Lee; and two players fit "Ann Lee"
    ));
    const corpus = await loadEloCorpus("ATP", 2026, cachedSeasons({ dir: d, offline: true }));
    expect(corpus.rows.slice(-2).map((r) => [r.winnerId, r.loserId])).toEqual([["400", "500"], ["L0LL", "A0LL"]]);
    expect([...corpus.aliases!]).toEqual([["danielmerida", "danielmeridaaguilar"], ["yunchaoketebu", "buyunchaokete"]]);
    expect(withAliases(new Map([["danielmeridaaguilar", 1], ["yunchaoketebu", 2], ["buyunchaokete", 3]]), corpus.aliases))
      .toEqual(new Map([["danielmeridaaguilar", 1], ["yunchaoketebu", 2], ["buyunchaokete", 3], ["danielmerida", 1]]));
  });
});

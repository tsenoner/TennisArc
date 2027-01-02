import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { applyElo, freezeElo, parseEloTable, validateBoard, type EloEntry } from "./elo";
import { snap } from "./fixtures/snapshot";
import { match, player } from "../src/fixtures/entities";
import type { Player, PlayerElo, Snapshot } from "../src/model";
import { fullKey } from "../src/names";

describe("parseEloTable", () => {
  const html = readFileSync(resolve(__dirname, "fixtures/elo-sample.html"), "utf8");
  const map = parseEloTable(html);

  it("parses overall + surface ELO, keyed by normalized name", () => {
    const sinner = map.get("janniksinner");
    expect(sinner).toMatchObject({
      name: "Jannik Sinner",
      elo: { overall: 2319.8, hard: 2263.2, clay: 2215.7, grass: 2088.3 },
    });
  });

  it("represents missing surface ratings as null", () => {
    const f = map.get("joaofonseca");
    expect(f?.elo).toEqual({ overall: 1854.0, hard: 1800.0, clay: null, grass: null });
  });
});

describe("applyElo", () => {
  const elo = new Map([
    ["janniksinner", { name: "Jannik Sinner", elo: { overall: 2319.8, hard: 2263.2, clay: 2215.7, grass: 2088.3 } }],
  ]);

  it("sets elo on matched players, and leaves an unmatched one the rating they had", () => {
    const had = { overall: 1500, hard: null, clay: null, grass: null };
    const players: Record<string, Player> = { a: player("Jannik Sinner"), b: player("Nobody Here"), c: player("Once Listed", { elo: had }) };
    const res = applyElo(players, elo);
    expect(players.a.elo).toEqual({ overall: 2319.8, hard: 2263.2, clay: 2215.7, grass: 2088.3 });
    expect(players.b.elo).toBeNull();
    expect(players.c.elo).toBe(had);
    expect(res).toEqual({ matched: 1, unmatched: ["Nobody Here", "Once Listed"] });
  });

  it("takes a row whose rating didn't parse for no listing: it is never written over a rating", () => {
    const had = { overall: 2100, hard: 2050, clay: 2000, grass: 1950 };
    const players: Record<string, Player> = { a: player("Jannik Sinner", { elo: had }), b: player("Jannik Sinner") };
    for (const overall of [null, NaN]) {
      const unread = new Map([["janniksinner", { name: "Jannik Sinner", elo: { overall, hard: 2263.2, clay: null, grass: null } }]]);
      expect(applyElo(players, unread)).toEqual({ matched: 0, unmatched: ["Jannik Sinner", "Jannik Sinner"] });
      expect(players.a.elo).toBe(had);
      expect(players.b.elo).toBeNull();
    }
  });

  it("fills only the unrated when asked to, and counts only them", () => {
    const had = { overall: 2000, hard: null, clay: null, grass: null };
    const players: Record<string, Player> = { a: player("Jannik Sinner", { elo: had }), b: player("Nobody Here"), c: player("Jannik Sinner") };
    expect(applyElo(players, elo, { onlyMissing: true })).toEqual({ matched: 1, unmatched: ["Nobody Here"] });
    expect(players.a.elo).toBe(had);
    expect(players.c.elo?.overall).toBe(2319.8);
  });
});

const rating = (overall: number | null): PlayerElo => ({ overall, hard: overall, clay: overall, grass: overall });
/** A board the size of a real one: the named players, then 200 others from 1999 down. */
const board = (named: Record<string, number> = {}, others = 200): Map<string, EloEntry> => new Map([
  ...Object.entries(named).map(([name, v]): [string, EloEntry] => [fullKey(name), { name, elo: rating(v) }]),
  ...Array.from({ length: others }, (_, i): [string, EloEntry] => [`other${i}`, { name: `Other ${i}`, elo: rating(1999 - i) }]),
]);

describe("validateBoard", () => {
  it("passes a board that looks like the weekly one", () => {
    expect(validateBoard(board({ "Jannik Sinner": 2319.8 }))).toBeNull();
  });
  it("turns down a table too short to be the whole board", () => {
    expect(validateBoard(board({ "Jannik Sinner": 2319.8 }, 148))).toMatch(/only 149 rows/);
    expect(validateBoard(board({ "Jannik Sinner": 2319.8 }, 149))).toBeNull();
  });
  it("turns down a table whose rating column is mostly not numbers", () => {
    const b = board({ "Jannik Sinner": 2319.8 }, 159);
    for (let i = 0; i < 33; i++) b.get(`other${i}`)!.elo.overall = i % 2 ? null : NaN;
    expect(validateBoard(b)).toMatch(/only 127 of 160 rows have an overall rating/);
    b.get("other0")!.elo.overall = 1999;   // 128 of 160 is the 80% it needs
    expect(validateBoard(b)).toBeNull();
  });
  it("turns down a number that is no rating, which is what a shifted column reads as", () => {
    expect(validateBoard(board({ "Jannik Sinner": 2319.8, "Rank Column": 37 }))).toMatch(/37 is outside 800–3000/);
    expect(validateBoard(board({ "Jannik Sinner": 2319.8, "Points Column": 11830 }))).toMatch(/11830 is outside 800–3000/);
  });
  it("holds each surface column to the same test, since the lists rank by them", () => {
    const shifted = (change: (e: PlayerElo, i: number) => void) => {
      const b = board({ "Jannik Sinner": 2319.8 });
      [...b.values()].forEach((e, i) => change(e.elo, i));
      return validateBoard(b);
    };
    // a column put in after Elo: the hard-court rank is read where the rating was
    expect(shifted((e, i) => { e.hard = i + 1; })).toMatch(/a hard rating of 1 is outside 800–3000/);
    // the page as it was from 2020 to 2024: a blank cell where clay is read today
    expect(shifted((e) => { e.clay = null; })).toMatch(/only 0 of 201 rows have a clay rating/);
    // and as it was before: the player's age where grass is read
    expect(shifted((e) => { e.grass = 24.7; })).toMatch(/a grass rating of 24.7 is outside 800–3000/);
    // a player with no rating on a surface is no fault: four in five rows is enough
    expect(shifted((e, i) => { if (i % 6 === 0) e.grass = null; })).toBeNull();
  });

  it("turns down a board whose best player is not a best player", () => {
    const low = new Map([...board()].map(([k, e]): [string, EloEntry] => [k, { ...e, elo: rating(e.elo.overall! - 200) }]));
    expect(validateBoard(low)).toMatch(/top overall rating, 1799, is outside 1900–2800/);
    expect(validateBoard(board({ "Top Player": 2801 }))).toMatch(/top overall rating, 2801, is outside 1900–2800/);
  });
});

describe("freezeElo", () => {
  const DRAW_DAY = new Date("2027-01-14T09:00:00Z"), NEXT_BOARD = new Date("2027-01-18T09:00:00Z"), WEEK_TWO = new Date("2027-01-25T09:00:00Z");
  const LONG_AFTER = new Date("2027-09-01T00:00:00Z");
  /** Four entrants; `started` puts the one match in play. */
  const field = (started: boolean, names = ["Ann Ace", "Bea Break", "Cy Chip", "Di Deuce"]): Snapshot => ({
    ...snap("ATP", 2027, "australian-open", "Australian Open", "Hard", ""),
    players: Object.fromEntries(names.map((n) => [n, player(n)])),
    matches: { "0": match({ id: "0", status: started ? "live" : "scheduled" }) },
  });
  const overall = (s: Snapshot) => Object.values(s.players).map((p) => p.elo?.overall ?? null);
  const loads = (b: Map<string, EloEntry>) => vi.fn(async () => b);
  /** One refresh inside the window, offered `b`: a board, or a `loadBoard` of the test's own. */
  const freeze = (s: Snapshot, prior: Snapshot | null, now: Date, b: Map<string, EloEntry> | (() => Promise<Map<string, EloEntry>>), inWindow = true) =>
    freezeElo(s, prior, { now, inWindow, loadBoard: typeof b === "function" ? b : loads(b) });
  const FIRST = board({ "Ann Ace": 2200, "Bea Break": 2100, "Cy Chip": 2000 });
  const MOVED = board({ "Ann Ace": 2250, "Bea Break": 2050, "Cy Chip": 2020, "Di Deuce": 1700 });
  /** The snapshot a refresh on the day of the draw published: three rated, one the board doesn't list. */
  const published = async (): Promise<Snapshot> => {
    const s = field(false);
    await freeze(s, null, DRAW_DAY, FIRST);
    return s;
  };

  it("before the first match, writes the board over the field and dates it", async () => {
    const s = field(false);
    const res = await freeze(s, null, DRAW_DAY, FIRST);
    expect(overall(s)).toEqual([2200, 2100, 2000, null]);
    expect(s.tournament.eloMeta).toEqual({ source: "ta-board", asOf: "2027-01-14" });
    expect(res).toEqual({ carried: 0, board: "applied", reason: undefined, matched: 3, unmatched: 1 });
  });

  it("still before the first match, follows the next weekly board — but keeps a rating the board dropped", async () => {
    const s = field(false);
    const next = board({ "Ann Ace": 2250, "Cy Chip": 2020, "Di Deuce": 1700 });
    const res = await freeze(s, await published(), NEXT_BOARD, next);
    expect(overall(s)).toEqual([2250, 2100, 2020, 1700]);
    expect(s.tournament.eloMeta).toEqual({ source: "ta-board", asOf: "2027-01-18" });
    expect(res).toMatchObject({ carried: 3, board: "applied", matched: 3, unmatched: 1 });
  });

  it("once a match has begun, keeps the ratings it had though the board has moved, and fills only a player without one", async () => {
    const s = field(true), loadBoard = loads(MOVED);
    const res = await freeze(s, await published(), WEEK_TWO, loadBoard);
    expect(overall(s)).toEqual([2200, 2100, 2000, 1700]);
    expect(s.tournament.eloMeta).toEqual({ source: "ta-board", asOf: "2027-01-14" });   // the day of the ratings, not of the fill
    expect(res).toMatchObject({ carried: 3, board: "filled", matched: 1, unmatched: 0 });
    expect(loadBoard).toHaveBeenCalledTimes(1);

    // with everyone rated, the next refresh doesn't read the board at all
    const later = field(true), unused = loads(board({ "Ann Ace": 2400 }));
    expect(await freeze(later, s, WEEK_TWO, unused)).toMatchObject({ carried: 4, board: "skipped" });
    expect(overall(later)).toEqual([2200, 2100, 2000, 1700]);
    expect(unused).not.toHaveBeenCalled();
  });

  it("dates a board that first arrives after the start by the day it arrived", async () => {
    const s = field(true);
    const res = await freeze(s, null, WEEK_TWO, FIRST);
    expect(overall(s)).toEqual([2200, 2100, 2000, null]);
    // and says it was read once play was under way, so nothing calls it pre-tournament
    expect(s.tournament.eloMeta).toEqual({ source: "ta-board", asOf: "2027-01-25", afterStart: true });
    expect(res).toMatchObject({ board: "filled", matched: 3, unmatched: 1 });
  });

  it.each([false, true])("keeps every rating and its date when the board can't be read (match begun: %s)", async (started) => {
    const s = field(started), prior = await published();
    const res = await freeze(s, prior, WEEK_TWO, async () => { throw new Error("elo HTTP 503 for ATP"); });
    expect(overall(s)).toEqual([2200, 2100, 2000, null]);
    expect(s.tournament.eloMeta).toEqual(prior.tournament.eloMeta);
    expect(res).toEqual({ carried: 3, board: "rejected", reason: "the board could not be read: elo HTTP 503 for ATP", matched: 0, unmatched: 0 });
  });

  it.each([false, true])("keeps every rating when the board is not a board (match begun: %s)", async (started) => {
    const s = field(started), prior = await published();
    const res = await freeze(s, prior, WEEK_TWO, board({ "Ann Ace": 2250, "Di Deuce": 1700 }, 10));
    expect(overall(s)).toEqual([2200, 2100, 2000, null]);
    expect(s.tournament.eloMeta).toEqual(prior.tournament.eloMeta);
    expect(res).toMatchObject({ board: "rejected", reason: "only 12 rows (a weekly board has at least 150)" });
  });

  it("applies nothing from a board that lists fewer than half the field, the first time or over everybody", async () => {
    const one = board({ "Ann Ace": 2250 });
    const s = field(false), prior = await published();
    expect(await freeze(s, prior, NEXT_BOARD, one))
      .toMatchObject({ board: "rejected", reason: "only 1 of 4 players are on the board" });
    expect(overall(s)).toEqual([2200, 2100, 2000, null]);
    expect(s.tournament.eloMeta).toEqual(prior.tournament.eloMeta);

    const late = field(true);   // the first board of a tournament already under way
    expect(await freeze(late, null, WEEK_TWO, one)).toMatchObject({ board: "rejected" });
    expect(overall(late)).toEqual([null, null, null, null]);
    expect(late.tournament.eloMeta).toBeUndefined();

    const half = field(false);   // exactly half is enough
    expect(await freeze(half, null, DRAW_DAY, board({ "Ann Ace": 2250, "Di Deuce": 1700 })))
      .toMatchObject({ board: "applied", matched: 2 });
  });

  it("keeps a published rating when the board's row for that player didn't parse", async () => {
    const unread = board({ "Ann Ace": 2250, "Bea Break": 2050, "Cy Chip": 2020 });
    unread.get("beabreak")!.elo.overall = null;
    const s = field(false);
    expect(await freeze(s, await published(), NEXT_BOARD, unread)).toMatchObject({ board: "applied", matched: 2, unmatched: 2 });
    expect(overall(s)).toEqual([2250, 2100, 2020, null]);
  });

  it("doesn't count the draw's open slots against the board", async () => {
    const s = field(false, ["Ann Ace", "R64P3", "QF1", "F1"]);
    expect(await freeze(s, null, DRAW_DAY, FIRST)).toMatchObject({ board: "applied", matched: 1 });
  });

  it("outside the tournament's window never reads the board: a re-scrape keeps the ratings it had, whatever is played", async () => {
    for (const started of [false, true]) {
      const s = field(started), prior = await published(), loadBoard = loads(MOVED);
      const res = await freeze(s, prior, LONG_AFTER, loadBoard, false);
      expect(overall(s)).toEqual([2200, 2100, 2000, null]);
      expect(s.tournament.eloMeta).toEqual({ source: "ta-board", asOf: "2027-01-14" });
      expect(res).toMatchObject({ carried: 3, board: "skipped", reason: "outside the tournament's window" });
      expect(loadBoard).not.toHaveBeenCalled();
    }
    const fresh = field(true), loadBoard = loads(MOVED);   // an edition scraped for the first time long after it
    await freeze(fresh, null, LONG_AFTER, loadBoard, false);
    expect(overall(fresh)).toEqual([null, null, null, null]);
    expect(fresh.tournament.eloMeta).toBeUndefined();
    expect(loadBoard).not.toHaveBeenCalled();
  });

  it("writes down where an older snapshot's ratings came from, before its date is replaced", async () => {
    const prior = await published();
    delete prior.tournament.eloMeta;
    prior.generatedAt = "2027-01-16T10:30:00.000Z";
    const s = field(true);
    await freeze(s, prior, WEEK_TWO, MOVED, false);
    expect(s.tournament.eloMeta).toEqual({ source: "ta-board", asOf: "2027-01-16" });

    // one written while matches were on had read the board again on every refresh: not pre-tournament
    prior.matches["0"].status = "finished";
    const later = field(true);
    await freeze(later, prior, WEEK_TWO, MOVED, false);
    expect(later.tournament.eloMeta).toEqual({ source: "ta-board", asOf: "2027-01-16", afterStart: true });
  });

  it("never mixes the board into replayed ratings", async () => {
    const prior = await published();
    prior.tournament.eloMeta = { source: "replay", asOf: "2027-01-11" };
    const s = field(true), loadBoard = loads(MOVED);
    expect(await freeze(s, prior, WEEK_TWO, loadBoard)).toMatchObject({ board: "skipped", reason: "the ratings are a replay" });
    expect(overall(s)).toEqual([2200, 2100, 2000, null]);
    expect(s.tournament.eloMeta).toEqual({ source: "replay", asOf: "2027-01-11" });
    expect(loadBoard).not.toHaveBeenCalled();
  });
});

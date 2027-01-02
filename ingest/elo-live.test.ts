import { describe, expect, it, vi } from "vitest";
import { freezeElo, type EloEntry, type ReplayOffer } from "./elo";
import { firstDay, replayAt } from "./elo-live";
import { BUDGET_SPENT, corpusHoles, LEFT_TO_TOP_UP, OTHER_EDITION, sortEloRows, type EloCorpus, type EloMatchRow, type SeasonGap } from "./elo-rows";
import { computeRatingsAsOfSorted, type ComputedElo } from "./historical-elo";
import { ELO_CONFIG } from "./elo-config";
import { snap } from "./fixtures/snapshot";
import { match, player } from "../src/fixtures/entities";
import type { Snapshot } from "../src/model";
import { fullKey } from "../src/names";

const NAMES = ["Ann Ace", "Bea Break", "Cy Chip", "Di Deuce"];
/** Four entrants; `started` puts the one match in play. */
const field = (started: boolean, names = NAMES): Snapshot => ({
  ...snap("ATP", 2027, "australian-open", "Australian Open", "Hard", ""),
  players: Object.fromEntries(names.map((n) => [n, player(n)])),
  matches: { "0": match({ id: "0", status: started ? "live" : "scheduled" }) },
});
const overall = (s: Snapshot) => Object.values(s.players).map((p) => p.elo?.overall ?? null);
const table = (ratings: Record<string, number>): Map<string, ComputedElo> =>
  new Map(Object.entries(ratings).map(([name, v]) => [fullKey(name), { name, overall: v, hard: v, clay: null, grass: null }]));
const offers = (ratings: Record<string, number>, cutoff = 20270117) => vi.fn(async (): Promise<ReplayOffer> => ({ byName: table(ratings), cutoff }));
const noBoard = vi.fn(async (): Promise<Map<string, EloEntry>> => { throw new Error("elo HTTP 403 for ATP"); });
const MORNING = new Date("2027-01-14T09:00:00Z"), SAME_DAY = new Date("2027-01-14T21:30:00Z"), NEXT_DAY = new Date("2027-01-15T09:00:00Z");
const WEEK_TWO = new Date("2027-01-25T09:00:00Z");
const FIRST = { "Ann Ace": 2200.4, "Bea Break": 2100.3, "Cy Chip": 2000.2 };

describe("freezeElo with our own replay", () => {
  const published = async (): Promise<Snapshot> => {
    const s = field(false);
    await freezeElo(s, null, { now: MORNING, inWindow: true, loadBoard: noBoard, loadReplay: offers(FIRST) });
    return s;
  };

  it("before the first match, rates the whole field from the replay, and never asks for the board", async () => {
    const s = field(false), loadBoard = vi.fn(noBoard);
    const res = await freezeElo(s, null, { now: MORNING, inWindow: true, loadBoard, loadReplay: offers(FIRST) });
    expect(overall(s)).toEqual([2200.4, 2100.3, 2000.2, null]);
    expect(s.tournament.eloMeta).toEqual({ source: "replay", asOf: "2027-01-17", computed: "2027-01-14" });
    expect(res).toMatchObject({ replay: "applied", replayMatched: 3, board: "skipped" });
    expect(loadBoard).not.toHaveBeenCalled();
  });

  it("does not replay twice in a day, and replays again the next day", async () => {
    const prior = await published();
    const sameDay = field(false), unused = offers({ "Ann Ace": 9999 });
    expect(await freezeElo(sameDay, prior, { now: SAME_DAY, inWindow: true, loadBoard: noBoard, loadReplay: unused })).toMatchObject({ replay: "fresh", carried: 3 });
    expect(unused).not.toHaveBeenCalled();
    expect(overall(sameDay)).toEqual([2200.4, 2100.3, 2000.2, null]);

    const nextDay = field(false);
    const moved = offers({ "Ann Ace": 2210.1, "Bea Break": 2090.6, "Di Deuce": 1700.5 });
    await freezeElo(nextDay, prior, { now: NEXT_DAY, inWindow: true, loadBoard: noBoard, loadReplay: moved });
    // A player the new table doesn't list keeps the rating they had.
    expect(overall(nextDay)).toEqual([2210.1, 2090.6, 2000.2, 1700.5]);
    expect(nextDay.tournament.eloMeta).toEqual({ source: "replay", asOf: "2027-01-17", computed: "2027-01-15" });
  });

  it("once a match has begun, keeps every rating and gives only an unrated player one, from the table of the same day", async () => {
    const prior = await published();
    const s = field(true), loadReplay = offers({ "Ann Ace": 2400, "Bea Break": 2300, "Cy Chip": 2250, "Di Deuce": 1700.5 });
    const res = await freezeElo(s, prior, { now: WEEK_TWO, inWindow: true, loadBoard: noBoard, loadReplay });
    expect(loadReplay).toHaveBeenCalledWith(20270117);
    expect(overall(s)).toEqual([2200.4, 2100.3, 2000.2, 1700.5]);
    expect(s.tournament.eloMeta).toEqual(prior.tournament.eloMeta);
    expect(res).toMatchObject({ replay: "filled", replayMatched: 1 });

    // with everyone rated, the next refresh asks for nothing
    const later = field(true), unused = offers({ "Ann Ace": 2400 });
    await freezeElo(later, s, { now: WEEK_TWO, inWindow: true, loadBoard: noBoard, loadReplay: unused });
    expect(unused).not.toHaveBeenCalled();
    expect(overall(later)).toEqual([2200.4, 2100.3, 2000.2, 1700.5]);
  });

  it.each([
    ["is unusable", async (): Promise<ReplayOffer> => ({ unusable: "the corpus ends 20260601, 230 days before 20270117" })],
    ["throws", async (): Promise<ReplayOffer> => { throw new Error("disk gone"); }],
    ["matches almost nobody", async (): Promise<ReplayOffer> => ({ byName: table({ "Ann Ace": 2000 }), cutoff: 20270117 })],
  ])("keeps every published rating when the replay %s and the board is dead too", async (_, loadReplay) => {
    const prior = await published();
    for (const started of [false, true]) {
      const s = field(started);
      const res = await freezeElo(s, prior, { now: NEXT_DAY, inWindow: true, loadBoard: noBoard, loadReplay });
      expect(overall(s)).toEqual([2200.4, 2100.3, 2000.2, null]);
      expect(s.tournament.eloMeta).toEqual(prior.tournament.eloMeta);
      if (!started) expect(res).toMatchObject({ replay: "unusable", carried: 3 });
    }
  });

  it("falls back to the board for a field that has nothing, when the replay can't be used", async () => {
    const names = Array.from({ length: 200 }, (_, i) => `Player ${String.fromCharCode(65 + (i % 26))}${String.fromCharCode(97 + Math.floor(i / 26))}`);
    const board = new Map<string, EloEntry>(names.map((n, i) => [fullKey(n), { name: n, elo: { overall: 2300 - i, hard: 2200 - i, clay: 2100 - i, grass: 2000 - i } }]));
    const s = field(false, names.slice(0, 4));
    const res = await freezeElo(s, null, { now: MORNING, inWindow: true, loadBoard: async () => board, loadReplay: async () => ({ unusable: "the corpus is empty" }) });
    expect(res).toMatchObject({ replay: "unusable", replayReason: "the corpus is empty", board: "applied", matched: 4 });
    expect(s.tournament.eloMeta).toEqual({ source: "ta-board", asOf: "2027-01-14" });
  });

  it("never mixes the replay into a field rated from the board once play has begun", async () => {
    const prior = field(false);
    Object.values(prior.players).slice(0, 3).forEach((p, i) => { p.elo = { overall: 2000 + i, hard: null, clay: null, grass: null }; });
    prior.tournament.eloMeta = { source: "ta-board", asOf: "2027-01-14" };
    const s = field(true), loadReplay = offers({ "Di Deuce": 1700.5 });
    await freezeElo(s, prior, { now: WEEK_TWO, inWindow: true, loadBoard: noBoard, loadReplay });
    expect(loadReplay).not.toHaveBeenCalled();
    expect(overall(s)).toEqual([2000, 2001, 2002, null]);
  });

  it("leaves another edition's ratings alone", async () => {
    const s = field(false), loadReplay = offers(FIRST);
    await freezeElo(s, null, { now: MORNING, inWindow: false, loadBoard: noBoard, loadReplay });
    expect(loadReplay).not.toHaveBeenCalled();
    expect(overall(s)).toEqual([null, null, null, null]);
  });
});

describe("replayAt", () => {
  const row = (date: number, winner: string, loser: string, event = "Brisbane"): EloMatchRow => ({
    tourneyName: event, tourneyDate: date, surface: "Hard", winnerId: winner, loserId: loser,
    winnerName: winner, loserName: loser, round: "F", level: "A", score: "6-4 6-4",
  });
  const corpus = (rows: EloMatchRow[], gaps: SeasonGap[] = []): EloCorpus => {
    const sorted = sortEloRows(rows);
    return { rows: sorted, files: 2, parsed: rows.length, gaps, holes: corpusHoles(sorted), fetched: [], fingerprint: "abc" };
  };
  // A match every 30 days from November, so nothing is a hole.
  const history = [row(20261101, "Ann Ace", "Bea Break"), row(20261201, "Bea Break", "Cy Chip"), row(20261230, "Ann Ace", "Cy Chip"), row(20270110, "Cy Chip", "Ann Ace")];

  it("rates from every match before the first day, as backfill-elo will once the corpus lists the edition", () => {
    const live = replayAt(corpus(history), "ATP", "australian-open", 2027, 20270117);
    if ("unusable" in live) throw new Error(live.unusable);
    expect(live.cutoff).toBe(20270117);
    // The same corpus a week later, with the edition in it under its start date: the same table.
    const listed = corpus([...history, row(20270117, "Ann Ace", "Bea Break", "Australian Open")]);
    const later = replayAt(listed, "ATP", "australian-open", 2027, 20270125);
    if ("unusable" in later) throw new Error(later.unusable);
    expect(later.cutoff).toBe(20270117);
    expect([...later.byName]).toEqual([...live.byName]);
    expect([...live.byName]).toEqual([...computeRatingsAsOfSorted(listed.rows, 20270117, ELO_CONFIG.ATP).byName]);
  });

  it.each<[string, EloCorpus, string]>([
    ["an empty corpus", corpus([]), "the corpus is empty"],
    ["a corpus that ends long before the tournament", corpus(history.slice(0, 1)), "the corpus ends 20261101, 77 days before 20270117"],
    ["a hole before the tournament", corpus([row(20260601, "Ann Ace", "Bea Break"), ...history]), "the corpus has a hole before it, from 20260601 to 20261101"],
    ["a cache still being filled", corpus(history, [{ file: "ATP_1999.csv", year: 1999, reason: BUDGET_SPENT }]), "the corpus is still filling (1 season files to go, next ATP_1999.csv)"],
    ["last season not topped up yet", corpus(history, [{ file: "ATP_2026.csv", year: 2026, reason: LEFT_TO_TOP_UP }]), "the corpus is still filling (1 season files to go, next ATP_2026.csv)"],
    ["a season file left out for its unjoined player ids", corpus(history, [{ file: "ATP_2026.topup.csv", year: 2026, reason: OTHER_EDITION }]),
      `the corpus is without ATP_2026.topup.csv: ${OTHER_EDITION}`],
  ])("is unusable with %s", (_, c, why) => {
    expect(replayAt(c, "ATP", "australian-open", 2027, 20270117)).toEqual({ unusable: why });
  });

  it("does not wait for this season's own file, which may not be published yet", () => {
    const c = corpus(history, [{ file: "ATP_2027.csv", year: 2027, reason: LEFT_TO_TOP_UP }]);
    expect(replayAt(c, "ATP", "australian-open", 2027, 20270117)).toHaveProperty("cutoff", 20270117);
  });
});

describe("firstDay", () => {
  it("is the day of the earliest scheduled match, and today while nothing is scheduled", () => {
    const s = field(false);
    expect(firstDay(s, new Date("2027-01-14T09:00:00Z"))).toBe(20270114);
    s.matches["0"].scheduledStart = Date.UTC(2027, 0, 17, 0, 0) / 1000;
    s.matches["1"] = match({ id: "1", status: "scheduled", scheduledStart: Date.UTC(2027, 0, 18, 0, 0) / 1000 });
    expect(firstDay(s, new Date("2027-01-14T09:00:00Z"))).toBe(20270117);
  });
});

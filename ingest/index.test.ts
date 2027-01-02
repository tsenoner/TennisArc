// `pnpm ingest` end to end, with the three upstream sources replaced: what it writes, what it says and
// how it exits. The script runs on import, so each test imports it afresh.
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Snapshot } from "../src/model";

const sofa = vi.hoisted(() => ({
  openContext: vi.fn(), resolveSeasonId: vi.fn(), fetchTournament: vi.fn(), fetchTeamCountry: vi.fn(), close: vi.fn(),
}));
const ta = vi.hoisted(() => ({ fetchElo: vi.fn() }));
// Our own replay reads the Elo cache and may download season files: never in a test.
// The replay is mocked whole: the real one would top the corpus up from TML. What freezeElo remembers
// between runs is kept in memory here, and on disk beside the Elo cache in production.
const live = vi.hoisted(() => {
  const tried = new Map<string, string[]>();
  return {
    liveReplay: vi.fn(),
    toppedUpSince: vi.fn(async () => false),
    replayAttempts: (snap: { tour: string }) => ({
      get: () => tried.get(snap.tour) ?? [], set: (ids: string[]) => { tried.set(snap.tour, ids); }, at: () => undefined,
    }),
  };
});
vi.mock("./elo-live", () => live);
vi.mock("./sofascore", () => sofa);
vi.mock("./elo", async (original) => ({ ...(await original<object>()), ...ta }));
vi.mock("./players", async (original) => ({ ...(await original<object>()),
  fetchPlayers: vi.fn(async () => { throw new Error("players HTTP 404 for WTA"); }) }));

// Letters only in the names: the name join drops digits.
const word = (n: number) => [...String(n)].map((d) => "abcdefghij"[Number(d)]).join("");
const NOW = new Date("2027-01-19T12:00:00.000Z");   // inside the Australian Open window, before drawBy
const sec = NOW.getTime() / 1000;

/** Tennis Abstract's board: 200 players rated from `top` down, every entrant among them but those in `without`. */
const board = (top = 2100, without = [1]) => new Map(Array.from({ length: 200 }, (_, n) => n).filter((n) => !without.includes(n))
  .map((n) => [`player${word(n)}`, { name: `Player ${word(n)}`, elo: { overall: top - n, hard: 2000, clay: 1900, grass: 1800 } }]));

/** A 128-draw as SofaScore's cuptrees serve it on day one: match 1 finished, match 2 live, the rest of
 *  round one still to come; later rounds are empty slots. Without entrants, the skeleton before the draw. */
function cuptrees(entrants = 128, begun = true) {
  return { cupTrees: [{ rounds: [64, 32, 16, 8, 4, 2, 1].map((size, r) => ({
    description: `Round ${r}`,
    blocks: Array.from({ length: size }, (_, i) => ({
      order: i + 1, finished: begun && !!entrants && r === 0 && i === 0, eventInProgress: begun && !!entrants && r === 0 && i === 1,
      seriesStartDateTimestamp: sec + 86_400, events: r === 0 ? [1000 + i] : [],
      participants: r > 0 ? [] : [2 * i, 2 * i + 1].filter((n) => n < entrants).map((n) => ({
        order: (n % 2) + 1, winner: begun && i === 0 && n === 0,
        team: { id: 500 + n, name: `Player ${word(n)}`, slug: `p-${n}`, ranking: n + 1 },
      })),
    })),
  })) }] };
}
const events = new Map([
  [1000, { detail: { customId: "abc", winnerCode: 1, status: { type: "finished" }, time: { period1: 2400, period2: 2700, period3: 2500 },
    homeTeam: { country: { alpha3: "USA" } }, awayTeam: { country: { alpha3: "FRA" } },
    homeScore: { period1: 6, period2: 6, period3: 6 }, awayScore: { period1: 4, period2: 3, period3: 2 } }, stats: null }],
  [1001, { detail: { status: { type: "inprogress" }, startTimestamp: sec - 3600, changes: { changeTimestamp: sec - 60 },
    homeTeam: { country: { alpha3: "ESP" } }, awayTeam: { country: { alpha3: "ITA" } } }, stats: null }],
]);

let dir: string, log: string[];
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "ingest-"));
  await mkdir(join(dir, "public/data/slams"), { recursive: true });
  await writeFile(join(dir, "public/data/index.json"), JSON.stringify({ schemaVersion: 2, generatedAt: "", slams: [] }));
  vi.spyOn(process, "cwd").mockReturnValue(dir);
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  log = [];
  for (const level of ["log", "warn", "error"] as const)
    vi.spyOn(console, level).mockImplementation((...a) => { log.push(a.map(String).join(" ")); });
  sofa.openContext.mockImplementation(async () => ({ browser: { close: sofa.close }, page: { waitForTimeout: async () => {} } }));
  sofa.resolveSeasonId.mockResolvedValue(77);
  sofa.fetchTournament.mockImplementation(async () => ({ cuptrees: cuptrees(), events }));
  sofa.fetchTeamCountry.mockImplementation(async (_page, id: number) => (id % 2 ? "GER" : null));
  ta.fetchElo.mockImplementation(async () => board());
  live.liveReplay.mockImplementation(async () => ({ unusable: "no corpus in this test" }));
  live.toppedUpSince.mockImplementation(async () => false);
});
afterEach(async () => {
  vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.resetModules(); vi.clearAllMocks();
  process.exitCode = undefined;
  await rm(dir, { recursive: true, force: true });
});

/** Run the script to its end and report what it left behind. Forgets the run before it first: the script
 *  runs once per import, and the end of a run is told by the last line of the log. */
async function ingest(env: Record<string, string> = {}, now = NOW) {
  vi.resetModules(); log.length = 0;
  vi.setSystemTime(now);
  for (const k of ["SLAM", "BACKFILL_YEARS", "BACKFILL_SLAMS"]) vi.stubEnv(k, env[k] ?? "");
  await import("./index");
  await vi.waitFor(() => { if (!/index\.json:|reindex:|skipping refresh|nothing to refresh|no tour published|refusing/.test(log.at(-1) ?? "")) throw new Error("still running"); });
  await new Promise((r) => setTimeout(r, 5));
  const files = (await readdir(join(dir, "public/data/slams"), { recursive: true })).filter((f) => f.endsWith(".json")).sort();
  return { files, exitCode: process.exitCode ?? 0, index: JSON.parse(await readFile(join(dir, "public/data/index.json"), "utf8")) };
}
const snapshot = async (file: string): Promise<Snapshot> => JSON.parse(await readFile(join(dir, "public/data/slams", file), "utf8"));

describe("pnpm ingest", () => {
  it("writes both tours of the slam in progress and lists them in the manifest", async () => {
    const { files, exitCode, index } = await ingest();
    expect(files).toEqual(["2027/atp-australian-open.json", "2027/wta-australian-open.json"]);
    expect(exitCode).toBe(0);
    expect(index).toMatchObject({ schemaVersion: 2, generatedAt: NOW.toISOString() });
    expect(index.slams.map((s: { tour: string; status: string }) => `${s.tour} ${s.status}`)).toEqual(["ATP live", "WTA live"]);
    expect(sofa.close).toHaveBeenCalledTimes(2);

    const snap = await snapshot(files[0]);
    expect(snap.generatedAt).toBe(NOW.toISOString());
    expect(snap.tournament).toMatchObject({ year: 2027, sofaUniqueTournamentId: 2363, sofaSeasonId: 77, drawSize: 128 });
    expect(Object.keys(snap.matches)).toHaveLength(127);
    expect(snap.matches["0-0"]).toMatchObject({ status: "finished", winner: "p1", durationSec: 7600, sofaCustomId: "abc" });
    expect(snap.matches["0-1"]).toMatchObject({ status: "live", durationSec: 3600, durationProvisional: true });
    expect(snap.matches["0-2"]).toMatchObject({ status: "scheduled", scheduledStart: sec + 86_400 });
    expect(snap.players["500"].elo?.overall).toBe(2100);
    expect(snap.players["501"].elo).toBeNull();
    // The draw's first board came with a match already over: dated, and marked as read after the start.
    expect(snap.tournament.eloMeta).toEqual({ source: "ta-board", asOf: "2027-01-19", afterStart: true });
    // Countries: from the match detail for the four who played, else looked up off the team.
    expect(snap.players["500"].country).toBe("USA");
    expect(snap.players["505"].country).toBe("GER");
    expect(snap.players["504"].country).toBe("");
    expect(sofa.fetchTeamCountry).toHaveBeenCalledTimes(2 * 124);
  });

  it("keeps going without ratings or birthdates when their source fails", async () => {
    const { files } = await ingest();
    expect(log.some((l) => l.includes("birthdate enrichment skipped: Error: players HTTP 404"))).toBe(true);
    expect((await snapshot(files[1])).players["500"].birthdate).toBeNull();
  });

  it("reuses the previous snapshot's countries and its suspension flags", async () => {
    await ingest();
    const file = "2027/atp-australian-open.json", prior = await snapshot(file);
    prior.players["504"].country = "SUI";
    prior.matches["0-0"].wasSuspended = true;
    await writeFile(join(dir, "public/data/slams", file), JSON.stringify(prior));
    sofa.fetchTeamCountry.mockClear();
    await ingest();
    const next = await snapshot(file);
    expect(next.players["504"].country).toBe("SUI");
    expect(next.matches["0-0"].wasSuspended).toBe(true);
    expect(log).toContain("australian-open ATP: 1 suspension flag(s) carried forward");
    expect(sofa.fetchTeamCountry).toHaveBeenCalledTimes(61 + 62);   // only those still unknown
  });

  it("keeps the ratings of the first refresh through the tournament, whatever the board does later", async () => {
    await ingest();
    const file = "2027/atp-australian-open.json";
    // A week on the board has moved, and lists the one entrant it didn't: only that gap is filled.
    ta.fetchElo.mockImplementation(async () => board(2300, []));
    await ingest({}, new Date("2027-01-26T12:00:00.000Z"));
    let next = await snapshot(file);
    expect([next.players["500"].elo?.overall, next.players["501"].elo?.overall, next.players["627"].elo?.overall]).toEqual([2100, 2299, 1973]);
    expect(next.tournament.eloMeta).toEqual({ source: "ta-board", asOf: "2027-01-19", afterStart: true });
    expect(next.generatedAt).toBe("2027-01-26T12:00:00.000Z");
    expect(log).toContain("australian-open ATP: ELO filled 1/1 from the board (0 unmatched) — 127 rating(s) kept from the last snapshot");
    // With every entrant rated the board isn't read again; and had it been, a dead page would cost nothing.
    ta.fetchElo.mockRejectedValue(new Error("elo HTTP 503 for ATP"));
    ta.fetchElo.mockClear();
    await ingest({}, new Date("2027-01-27T12:00:00.000Z"));
    next = await snapshot(file);
    expect([next.players["500"].elo?.overall, next.players["501"].elo?.overall]).toEqual([2100, 2299]);
    expect(ta.fetchElo).not.toHaveBeenCalled();
    expect(log).toContain("australian-open ATP: ELO board not read (frozen since the first match) — 128 rating(s) kept from the last snapshot");
  });

  it("publishes the ratings it had when the board can't be read, and says why", async () => {
    await ingest();
    ta.fetchElo.mockRejectedValue(new Error("elo HTTP 503 for ATP"));
    const { files, exitCode } = await ingest({}, new Date("2027-01-20T12:00:00.000Z"));
    const next = await snapshot(files[0]);
    expect(exitCode).toBe(0);
    expect(next.generatedAt).toBe("2027-01-20T12:00:00.000Z");
    expect(Object.values(next.players).filter((p) => p.elo).length).toBe(127);
    expect(next.tournament.eloMeta).toEqual({ source: "ta-board", asOf: "2027-01-19", afterStart: true });
    expect(log).toContain("australian-open ATP: ELO board not used (the board could not be read: elo HTTP 503 for ATP) — 127 rating(s) kept from the last snapshot");
  });

  describe("before the first match", () => {
    /** Our own table: every entrant but player 1, rated from 1900.5 down, frozen at the first day. */
    const replayed = (top = 1900.5) => ({
      cutoff: 20270120,
      byName: new Map(Array.from({ length: 128 }, (_, n) => n).filter((n) => n !== 1)
        .map((n) => [`player${word(n)}`, { name: `Player ${word(n)}`, overall: top - n, hard: top - n, clay: null, grass: null }])),
    });
    beforeEach(() => { sofa.fetchTournament.mockImplementation(async () => ({ cuptrees: cuptrees(128, false), events: new Map() })); });

    it("rates the field from our own replay, once a day, and never reads the board", async () => {
      live.liveReplay.mockImplementation(async () => replayed());
      const { files, exitCode } = await ingest();
      let snap = await snapshot(files[0]);
      expect(exitCode).toBe(0);
      expect([snap.players["500"].elo?.overall, snap.players["501"].elo, snap.players["627"].elo?.overall]).toEqual([1900.5, null, 1773.5]);
      expect(snap.tournament.eloMeta).toEqual({ source: "replay", asOf: "2027-01-20", computed: "2027-01-19" });
      expect(log).toContain("australian-open ATP: ELO applied 127 from our own replay as of 2027-01-20 — 0 rating(s) kept from the last snapshot");
      expect(ta.fetchElo).not.toHaveBeenCalled();

      // Half an hour later: nothing is replayed.
      live.liveReplay.mockClear(); vi.resetModules(); log.length = 0;
      await ingest({}, new Date("2027-01-19T12:30:00.000Z"));
      expect(live.liveReplay).not.toHaveBeenCalled();
      expect(log).toContain("australian-open ATP: ELO already replayed today (as of 2027-01-20) — 127 rating(s) kept from the last snapshot");

      // The next morning the last results are in: replayed again.
      live.liveReplay.mockImplementation(async () => replayed(1910.5)); vi.resetModules();
      await ingest({}, new Date("2027-01-20T06:00:00.000Z"));
      snap = await snapshot(files[0]);
      expect(snap.players["500"].elo?.overall).toBe(1910.5);
      expect(snap.tournament.eloMeta).toEqual({ source: "replay", asOf: "2027-01-20", computed: "2027-01-20" });
    });

    it("publishes the draw when there is no replay and no board, and says what stood in", async () => {
      ta.fetchElo.mockRejectedValue(new Error("elo HTTP 403 for ATP"));
      const { files, exitCode } = await ingest();
      expect(exitCode).toBe(0);
      expect(files).toEqual(["2027/atp-australian-open.json", "2027/wta-australian-open.json"]);
      expect(Object.keys((await snapshot(files[0])).matches)).toHaveLength(127);
      expect(log).toContain("australian-open ATP: ELO replay not used (no corpus in this test) — falling back to the ratings already published");
      expect(log).toContain("australian-open ATP: ELO board not used (the board could not be read: elo HTTP 403 for ATP) — 0 rating(s) kept from the last snapshot");
    });

    it("keeps the replay's ratings when a later replay can't be used, whatever the board says", async () => {
      live.liveReplay.mockImplementation(async () => replayed());
      const { files } = await ingest();
      live.liveReplay.mockImplementation(async () => ({ unusable: "the corpus has a hole before it, from 20260601 to 20261101" }));
      vi.resetModules(); log.length = 0; ta.fetchElo.mockClear();
      await ingest({}, new Date("2027-01-20T06:00:00.000Z"));
      const snap = await snapshot(files[0]);
      expect(snap.players["500"].elo?.overall).toBe(1900.5);
      expect(snap.tournament.eloMeta).toEqual({ source: "replay", asOf: "2027-01-20", computed: "2027-01-19" });
      expect(ta.fetchElo).not.toHaveBeenCalled();
      expect(log).toContain("australian-open ATP: ELO replay not used (the corpus has a hole before it, from 20260601 to 20261101) — falling back to the ratings already published");
    });

    it("ends as it would have when the replay or the top-up throws: the same ratings, the same stamp, the same exit status", async () => {
      live.liveReplay.mockImplementation(async () => replayed());
      const { files } = await ingest();
      const before = await snapshot(files[0]);
      live.liveReplay.mockImplementation(async () => { throw new Error("ENOSPC: no space left on device"); });
      live.toppedUpSince.mockImplementation(async () => { throw new Error("EIO"); });
      for (const now of ["2027-01-19T18:00:00.000Z", "2027-01-20T06:00:00.000Z"]) { // the day's replay stands; then a new day's replay fails
        vi.resetModules();
        const run = await ingest({}, new Date(now));
        expect(run.exitCode).toBe(0);
        expect(run.files).toEqual(files);
        const after = await snapshot(files[0]);
        expect(Object.values(after.players).map((p) => p.elo)).toEqual(Object.values(before.players).map((p) => p.elo));
        expect(after.tournament.eloMeta).toEqual(before.tournament.eloMeta);
      }
      expect(live.toppedUpSince).toHaveBeenCalled();
      expect(live.liveReplay.mock.calls.length).toBeGreaterThan(2);
    });
  });

  it("does nothing between slams", async () => {
    const { files, exitCode } = await ingest({}, new Date("2027-03-01T12:00:00Z"));
    expect([files, exitCode]).toEqual([[], 0]);
    expect(sofa.openContext).not.toHaveBeenCalled();
  });

  it("exits cleanly while the draw isn't out yet", async () => {
    sofa.resolveSeasonId.mockResolvedValue(null);
    expect(await ingest({}, new Date("2027-01-09T12:00:00Z"))).toMatchObject({ files: [], exitCode: 0 });
    sofa.resolveSeasonId.mockResolvedValue(77);
    sofa.fetchTournament.mockResolvedValue({ cuptrees: cuptrees(0), events: new Map() });
    expect(await ingest({}, new Date("2027-01-09T12:00:00Z"))).toMatchObject({ files: [], exitCode: 0 });
    expect(log.at(-1)).toContain("no published draw yet");
  });

  it("fails once the draw is overdue", async () => {
    sofa.resolveSeasonId.mockResolvedValue(null);
    expect(await ingest({}, new Date("2027-01-24T12:00:00Z"))).toMatchObject({ files: [], exitCode: 1 });
    expect(log.some((l) => l.includes("overdue (the draw was due 2027-01-23)"))).toBe(true);
  });

  it("publishes one tour when the other fails, and closes every browser", async () => {
    sofa.fetchTournament.mockRejectedValueOnce(new Error("HTTP 403"));
    const { files, exitCode, index } = await ingest();
    expect(files).toEqual(["2027/wta-australian-open.json"]);
    expect(exitCode).toBe(0);
    expect(index.slams).toHaveLength(1);
    expect(sofa.close).toHaveBeenCalledTimes(2);
  });

  it("backfills named past editions, without today's ratings", async () => {
    const { files, exitCode } = await ingest({ BACKFILL_YEARS: "2024,2025", BACKFILL_SLAMS: "wimbledon" });
    expect(files).toEqual(["2024/atp-wimbledon.json", "2024/wta-wimbledon.json", "2025/atp-wimbledon.json", "2025/wta-wimbledon.json"]);
    expect(exitCode).toBe(0);
    expect((await snapshot(files[0])).players["500"].elo).toBeNull();
    expect(log).toContain("wimbledon ATP: ELO board not read (outside the tournament's window) — 0 rating(s) kept from the last snapshot");
    expect(ta.fetchElo).not.toHaveBeenCalled();
  });

  it("re-scrapes an earlier slam of this year with the ratings it had, not today's board", async () => {
    await ingest();
    ta.fetchElo.mockImplementation(async () => board(2300, []));
    ta.fetchElo.mockClear();
    const { files } = await ingest({ BACKFILL_YEARS: "2027", BACKFILL_SLAMS: "australian-open" }, new Date("2027-09-01T12:00:00.000Z"));
    const next = await snapshot(files[0]);
    expect(next.generatedAt).toBe("2027-09-01T12:00:00.000Z");
    expect([next.players["500"].elo?.overall, next.players["501"].elo]).toEqual([2100, null]);
    expect(next.tournament.eloMeta).toEqual({ source: "ta-board", asOf: "2027-01-19", afterStart: true });
    expect(ta.fetchElo).not.toHaveBeenCalled();
  });

  it("refuses a backfill that names no known edition", async () => {
    const { files, exitCode } = await ingest({ BACKFILL_YEARS: "2024", BACKFILL_SLAMS: "wimbeldon" });
    expect([files, exitCode]).toEqual([[], 1]);
    expect(sofa.openContext).not.toHaveBeenCalled();
  });
});

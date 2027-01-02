import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { cp, mkdir, mkdtemp, readFile, readdir, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { SlamIndex, Snapshot } from "../src/model";
import { pickDefaultSlam } from "../src/slams";
import { snap, writeSnap } from "./fixtures/snapshot";
import { event, row } from "./fixtures/tour-rows";
import { reindex } from "./reindex";
import { readSnapshot } from "./snapshots";
import { HttpError } from "./sources";
import { buildBracket } from "./tour-bracket";
import { builtFromResults, cachedCsv, ingestEvents, mergeRows, writeEvent, type CsvCache } from "./tour";

const REPO_ROOT = fileURLToPath(new URL("..", import.meta.url));
const FIXTURES = fileURLToPath(new URL("./fixtures/tour/", import.meta.url));
const HOUR = 3_600_000;
const STAMP = "2027-01-02T00:00:00.000Z";

let dir: string;
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), "tour-")); vi.spyOn(console, "log").mockImplementation(() => {}); vi.spyOn(console, "warn").mockImplementation(() => {}); });
afterEach(async () => { vi.restoreAllMocks(); await rm(dir, { recursive: true, force: true }); });

const a = { id: "a", name: "Ay", seed: 1 }, b = { id: "b", name: "Bee" };
const tiny = (over = {}) => event([row("F", a, b)], over);
const built = (over = {}): Snapshot => buildBracket(tiny(over)).snapshot;

describe("cachedCsv", () => {
  const now = Date.parse("2027-01-02T12:00:00Z");
  const cache = (over: Partial<CsvCache> = {}): CsvCache => ({ dir, maxAgeMs: 6 * HOUR, offline: false, now, ...over });
  const aged = async (name: string, text: string, hours: number): Promise<void> => {
    await writeFile(join(dir, name), text);
    const t = new Date(now - hours * HOUR);
    await utimes(join(dir, name), t, t);
  };

  it("answers from a fresh copy without a request", async () => {
    await aged("2026.csv", "cached", 5);
    const fetcher = vi.fn();
    expect(await cachedCsv("https://x/2026.csv", cache(), fetcher)).toBe("cached");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("downloads once the copy is too old, bounded by a timeout, and keeps the new file", async () => {
    await aged("2026.csv", "old", 7);
    const fetcher = vi.fn().mockResolvedValue("new");
    expect(await cachedCsv("https://x/2026.csv", cache(), fetcher)).toBe("new");
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0][0]).toBe("https://x/2026.csv");
    expect(fetcher.mock.calls[0][3]).toBeGreaterThan(0);
    expect(await readFile(join(dir, "2026.csv"), "utf8")).toBe("new");
  });

  it("creates the cache directory for a first download", async () => {
    const fresh = join(dir, "not", "there");
    expect(await cachedCsv("https://x/2027.csv", cache({ dir: fresh }), vi.fn().mockResolvedValue("first"))).toBe("first");
    expect(await readFile(join(fresh, "2027.csv"), "utf8")).toBe("first");
  });

  it("falls back to the old copy when the download fails, and to nothing when there is none", async () => {
    await aged("2026.csv", "old", 48);
    const down = vi.fn().mockRejectedValue(new Error("host down"));
    expect(await cachedCsv("https://x/2026.csv", cache(), down)).toBe("old");
    expect(await cachedCsv("https://x/2025.csv", cache(), down)).toBeNull();
  });

  it("reads a file the host has not published as absent, and does not ask again until a copy would be stale", async () => {
    const missing = vi.fn().mockRejectedValue(new HttpError(404, "results CSV HTTP 404 for 2027.csv"));
    expect(await cachedCsv("https://x/2027.csv", cache(), missing)).toBeNull();
    expect(await readdir(dir)).toEqual(["2027.csv.absent"]);
    // the marker was written "now" by the real clock: a cycle half an hour later believes it
    const later = Date.now() + HOUR / 2;
    expect(await cachedCsv("https://x/2027.csv", cache({ now: later }), missing)).toBeNull();
    expect(missing).toHaveBeenCalledTimes(1);
    // past the maximum age it asks again, and a file that has appeared replaces the marker
    const published = vi.fn().mockResolvedValue("rows");
    expect(await cachedCsv("https://x/2027.csv", cache({ now: later + 7 * HOUR }), published)).toBe("rows");
    expect((await readdir(dir)).sort()).toEqual(["2027.csv"]);
  });

  it("never asks when offline, however old the copy", async () => {
    await aged("2026.csv", "ancient", 24 * 400);
    const fetcher = vi.fn();
    expect(await cachedCsv("https://x/2026.csv", cache({ offline: true }), fetcher)).toBe("ancient");
    expect(await cachedCsv("https://x/2027.csv", cache({ offline: true }), fetcher)).toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe("writeEvent", () => {
  const file = "slams/2026/atp-testville.json";

  it("writes a new event with the stamp it is given", async () => {
    expect(await writeEvent(built(), STAMP, dir)).toBe("written");
    const s = await readSnapshot(file, dir);
    expect(s.generatedAt).toBe(STAMP);
    expect(builtFromResults(s)).toBe(true);
  });

  it("leaves an unchanged event alone, stamp and bytes", async () => {
    await writeEvent(built(), STAMP, dir);
    const before = await readFile(join(dir, file), "utf8");
    expect(await writeEvent(built(), "2027-01-03T00:00:00.000Z", dir)).toBe("unchanged");
    expect(await readFile(join(dir, file), "utf8")).toBe(before);
  });

  it("rewrites an event whose rows changed", async () => {
    await writeEvent(built(), STAMP, dir);
    const corrected = buildBracket(event([row("F", a, b, { score: "7-5 6-4" })])).snapshot;
    expect(await writeEvent(corrected, "2027-01-03T00:00:00.000Z", dir)).toBe("written");
    expect((await readSnapshot(file, dir)).generatedAt).toBe("2027-01-03T00:00:00.000Z");
  });

  it("leaves what the qualifying pass wrote onto its file alone: no rewrite for it, and kept through one", async () => {
    await writeEvent(built(), STAMP, dir);
    const first = await readSnapshot(file, dir);
    const [id] = Object.keys(first.players);
    const withQualifying: Snapshot = { ...first, players: { ...first.players, [id]: { ...first.players[id], entry: "Q" } }, qualifying: [] };
    await writeSnap(dir, 2026, "atp-testville.json", withQualifying);
    expect(await writeEvent(built(), "2027-01-03T00:00:00.000Z", dir)).toBe("unchanged");
    expect(await readSnapshot(file, dir)).toEqual(withQualifying);
    const corrected = buildBracket(event([row("F", a, b, { score: "7-5 6-4" })])).snapshot;
    expect(await writeEvent(corrected, "2027-01-04T00:00:00.000Z", dir)).toBe("written");
    expect(await readSnapshot(file, dir)).toMatchObject({ generatedAt: "2027-01-04T00:00:00.000Z", qualifying: [], players: { [id]: { entry: "Q" } } });
  });

  it("never replaces a snapshot it did not build", async () => {
    const sofa = snap("ATP", 2026, "testville", "Testville", "Hard", "2026-03-01T00:00:00.000Z");
    await writeSnap(dir, 2026, "atp-testville.json", sofa);
    expect(await writeEvent(built(), STAMP, dir)).toBe("foreign");
    expect(await readSnapshot(file, dir)).toEqual(sofa);
  });

  it("never replaces a file it cannot read", async () => {
    await mkdir(join(dir, "slams", "2026"), { recursive: true });
    await writeFile(join(dir, file), "{ not json");
    expect(await writeEvent(built(), STAMP, dir)).toBe("foreign");
    expect(await readFile(join(dir, file), "utf8")).toBe("{ not json");
  });

  it("never writes a Grand Slam's slug, with or without a file there", async () => {
    const forged = built({ slug: "wimbledon" });
    expect(await writeEvent(forged, STAMP, dir)).toBe("slam");
    expect(await readdir(dir)).toEqual([]);
    const real = snap("ATP", 2026, "wimbledon", "Wimbledon", "Grass", "2026-07-13T00:00:00.000Z");
    await writeSnap(dir, 2026, "atp-wimbledon.json", real);
    expect(await writeEvent(forged, STAMP, dir)).toBe("slam");
    expect(await readSnapshot("slams/2026/atp-wimbledon.json", dir)).toEqual(real);
  });
});

describe("ingestEvents", () => {
  it("goes on past an event that is still being played and one that cannot be built", async () => {
    const c = { id: "c", name: "Cee" }, d = { id: "d", name: "Dee" };
    const live = event([row("SF", a, b)], { slug: "live-one" });
    const holed = event([row("F", a, b), row("QF", a, c), row("QF", b, d)], { slug: "holed" }); // no semi-finals
    const t = await ingestEvents([live, holed, tiny()], STAMP, dir);
    expect(t).toEqual({ built: 1, written: 1, unchanged: 0, inProgress: 1, failed: 1, kept: 0 });
    expect(await readdir(join(dir, "slams", "2026"))).toEqual(["atp-testville.json"]);
    expect(await ingestEvents([tiny()], "2027-01-05T00:00:00.000Z", dir)).toMatchObject({ built: 1, written: 0, unchanged: 1 });
  });
});

describe("mergeRows", () => {
  it("adds the ongoing file's rows for that season, once", () => {
    const season = [row("SF", a, b)];
    const ongoing = [row("SF", a, b), row("F", a, b), row("F", a, b, { tourneyId: "2027-1" })];
    expect(mergeRows(season, ongoing, 2026).map((r) => `${r.tourneyId} ${r.round}`)).toEqual(["2026-1 SF", "2026-1 F"]);
  });
});

describe("the other scripts meet a tour event", () => {
  it("tells a snapshot built from results from one the SofaScore ingest wrote", () => {
    expect(builtFromResults(built())).toBe(true);
    expect(builtFromResults(snap("ATP", 2026, "wimbledon", "Wimbledon", "Grass", "2026-07-13T00:00:00.000Z"))).toBe(false);
  });

  it("reindex lists it with its tier, dates and champion, complete once its own dates have passed", async () => {
    await writeEvent(built({ tier: "500" }), "2026-01-12T00:00:00.000Z", dir);
    await writeSnap(dir, 2026, "atp-wimbledon.json", snap("ATP", 2026, "wimbledon", "Wimbledon", "Grass", "2026-07-13T00:00:00.000Z"));
    const idx = await reindex(dir);
    expect(idx.slams.map((s) => s.slam)).toEqual(["testville", "wimbledon"]);
    expect(idx.slams[0]).toEqual({
      tour: "ATP", year: 2026, slam: "testville", name: "Testville", surface: "Hard", status: "complete",
      generatedAt: "2026-01-12T00:00:00.000Z", drawSize: 2, tier: "500", start: "2026-01-05", end: "2026-01-11", champion: "Ay",
    });
    expect(idx.slams[1]).not.toHaveProperty("tier");
  });
});

// The page opens on a Grand Slam while none of the tour's other events is in play, and this path never
// says one is: an event is built only once its final is in, and a built event is `complete` even while
// its own week is still running. Both readers of the manifest are asked: slams.ts, and the script in
// index.html that asks for the first draw before the bundle has arrived.
describe("what the page opens on, with tour events in the manifest", () => {
  const earlyDraw = async (index: SlamIndex): Promise<string[]> => {
    const script = readFileSync(join(REPO_ROOT, "index.html"), "utf8").match(/<script id="early-data"[^>]*>([\s\S]*?)<\/script>/)![1];
    const asked: string[] = [];
    const fetch = async (url: string) => { asked.push(url); return { ok: true, json: async () => index }; };
    new Function("document", "window", "location", "fetch", script)({ currentScript: { dataset: { base: "" } } }, {}, { pathname: "/" }, fetch);
    await new Promise((r) => setTimeout(r, 0));
    return asked;
  };

  it("is the last Grand Slam: not an event that ended after it, nor one whose week is not over, nor one in play", async () => {
    const day = (d: number) => ({ tourneyId: "2099-7", date: d });
    await writeSnap(dir, 2098, "atp-us-open.json", snap("ATP", 2098, "us-open", "US Open", "Hard", "2098-09-14T00:00:00.000Z"));
    const later = event([row("F", a, b, { tourneyId: "2098-5", date: 20981109 })], { year: 2098, slug: "ended-later", tier: "1000" });
    const thisWeek = event([row("F", a, b, day(20990108)), row("SF", a, { id: "c" }, day(20990107)), row("SF", b, { id: "d" }, day(20990107))], { year: 2099, slug: "this-week", tier: "500" });
    const inPlay = event([row("SF", a, b, day(20990107))], { year: 2099, slug: "in-play" });
    // the stamp is the clock the manifest is classified by: the day of this-week's final, inside its window
    expect(await ingestEvents([later, thisWeek, inPlay], "2099-01-08T20:00:00.000Z", dir)).toMatchObject({ written: 2, inProgress: 1 });
    const index = await reindex(dir);
    expect(index.slams.map((s) => `${s.year} ${s.slam} ${s.tier ?? "slam"} ${s.status}`)).toEqual(
      ["2099 this-week 500 complete", "2098 ended-later 1000 complete", "2098 us-open slam complete"]);
    expect(pickDefaultSlam(index, "ATP")).toEqual({ year: 2098, slam: "us-open" });
    expect(await earlyDraw(index)).toEqual(["/data/index.json", "/data/slams/2098/atp-us-open.json"]);
  });
});

// The two backfills walk every snapshot of a year. A tour event has no slam name to find rows by and no
// slam window to freeze Elo at: they must pass it by without a request and without touching the file.
describe("the backfills pass a tour event by", () => {
  it.each(["backfill-durations.ts", "backfill-elo.ts"])("%s", async (script) => {
    const data = join(dir, "public", "data");
    await writeEvent(built(), "2026-01-12T00:00:00.000Z", data);
    const file = join(data, "slams", "2026", "atp-testville.json");
    const before = await readFile(file, "utf8");
    const r = spawnSync(join(REPO_ROOT, "node_modules", ".bin", "tsx"), [join(REPO_ROOT, "ingest", script), "2026"], { cwd: dir, encoding: "utf8" });
    if (r.error) throw r.error;
    expect(r.stderr).toBe(""); // a download attempt that failed, or a crash, would speak here
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/1 tour events/);
    expect(await readFile(file, "utf8")).toBe(before);
  }, 30_000);
});

// The entry script itself, as the publish pipeline runs it: offline against a cache holding the fixtures.
describe("ingest:tour CLI", () => {
  const run = (cwd: string, cacheDir: string, ...args: string[]) => spawnSync(
    join(REPO_ROOT, "node_modules", ".bin", "tsx"), [join(REPO_ROOT, "ingest", "tour.ts"), ...args],
    { cwd, encoding: "utf8", env: { ...process.env, TOUR_OFFLINE: "1", TOUR_CACHE_DIR: cacheDir } },
  );

  const BUILT = ["atp-larkhaven.json", "atp-port-merrow.json", "atp-saltmere.json", "wta-larkhaven.json", "wta-quillby.json"];

  it("builds every finished event, skips a Grand Slam, and a second run changes nothing", async () => {
    const cacheDir = join(dir, "cache"), data = join(dir, "public", "data", "slams", "2026");
    await cp(FIXTURES, cacheDir, { recursive: true });
    const sofa = snap("ATP", 2026, "australian-open", "Australian Open", "Hard", "2026-02-01T00:00:00.000Z");
    await writeSnap(join(dir, "public", "data"), 2026, "atp-australian-open.json", sofa);

    const first = run(dir, cacheDir, "2026");
    if (first.error) throw first.error;
    expect(first.stderr).toBe("");
    expect(first.status).toBe(0);
    expect((await readdir(data)).sort()).toEqual(["atp-australian-open.json", ...BUILT]);
    expect(JSON.parse(await readFile(join(data, "atp-australian-open.json"), "utf8"))).toEqual(sofa);
    expect(first.stdout).toMatch(/done — 5 built, 5 written, 0 unchanged/);

    const before = await Promise.all(BUILT.map((f) => readFile(join(data, f), "utf8")));
    const second = run(dir, cacheDir, "2026");
    expect(second.status).toBe(0);
    expect(second.stdout).toMatch(/done — 5 built, 0 written, 5 unchanged/);
    expect(await Promise.all(BUILT.map((f) => readFile(join(data, f), "utf8")))).toEqual(before);
  }, 60_000);

  it("fails only when no file at all could be read", async () => {
    const r = run(dir, join(dir, "empty-cache"), "2026");
    if (r.error) throw r.error;
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/no season file could be read/);
  }, 30_000);
});

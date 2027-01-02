// index.html asks for the manifest and the first draw before the bundle has arrived, and api.ts adopts the
// answers. The page's script can't import the app's rules, so this holds the two together: the script must
// ask for exactly what the app is about to ask for, and the app must never fetch it a second time.
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchIndex, fetchSnapshot } from "./api";
import { seasonIndex } from "./fixtures/season";
import { makeSyntheticSnapshot } from "./fixtures/synthetic";
import { snapshotPath, type AvailableSlam, type SlamIndex, type Tour } from "./model";
import { parseRoute, resolveRoute } from "./route";
import { withDataBase } from "../vite.config";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const html = read("../index.html");
const realIndex = JSON.parse(read("../public/data/index.json")) as SlamIndex;

type Early = Record<string, Promise<unknown>>;
const page = globalThis as { __tennisarcEarly?: Early };
afterEach(() => { delete page.__tennisarcEarly; vi.unstubAllGlobals(); });

const settle = () => new Promise((r) => setTimeout(r, 0));
const entry = (tour: Tour, year: number, slam: string, status: AvailableSlam["status"] = "complete"): AvailableSlam =>
  ({ tour, year, slam, name: slam, surface: "Grass", status, generatedAt: "t", drawSize: 128 }) as AvailableSlam;
const indexOf = (slams: AvailableSlam[]): SlamIndex => ({ schemaVersion: 2, generatedAt: "t", slams });

/** Run the page's script as a browser would at `pathname`, against a network that answers from `files`
 *  (URL → JSON; anything else is a 404). Returns the URLs it asked for, in order. */
async function runPage(
  pathname: string, files: Record<string, unknown>, page_ = html,
): Promise<{ asked: string[]; fetch: ReturnType<typeof vi.fn> }> {
  const tag = page_.match(/<script id="early-data" data-base="([^"]*)">([\s\S]*?)<\/script>/);
  if (!tag) throw new Error("index.html has no early-data script");
  const asked: string[] = [];
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    asked.push(url);
    expect(init).toEqual({ cache: "no-cache" }); // what api.ts would have sent
    return (url in files ? { ok: true, json: async () => files[url] } : { ok: false, status: 404 }) as unknown as Response;
  });
  vi.stubGlobal("fetch", fetch);
  const document = { currentScript: { dataset: { base: tag[1].replace(/&quot;/g, '"').replace(/&amp;/g, "&") } } };
  new Function("document", "window", "location", "fetch", tag[2])(document, globalThis, { pathname }, fetch);
  await settle();
  return { asked, fetch };
}

/** What the app asks for on a cold load of `pathname`: the manifest, then the draw the address resolves to
 *  (bootstrap prefetches a fully named draw before the manifest has vouched for it). */
function appAsksFor(pathname: string, index: SlamIndex, base: string): string[] {
  const want = parseRoute(pathname, "");
  const named = want.tour && want.year && want.slam;
  const { tour, year, slam } = named ? { tour: want.tour!, year: want.year!, slam: want.slam! } : resolveRoute(want, index);
  return [`${base}/index.json`, ...(year ? [`${base}/${snapshotPath(tour, year, slam)}`] : [])];
}

const PATHS = [
  "/", "/atp", "/wta", "/WTA/", "/atp/2026", "/wta/2025/wimbledon", "/ATP/2026/us-open/", "/atp/2026/wimbledon/extra",
  "/atp/2031/wimbledon", "/atp/2026/queens", "/nope/2025/roland-garros", "/nope", "/atp/0000/wimbledon", "/wta/26/wimbledon",
  // the tour's other events: any name of the right shape, whether or not the tour has it
  "/atp/2026/indian-wells", "/wta/2026/doha", "/atp/2026/no-such-event", "/WTA/2026/s-hertogenbosch/", "/atp/2025/indian-wells",
  "/nope/2026/indian-wells", "/atp/2026/Indian-Wells", "/atp/2026/a", "/wta/2026/queens!", `/atp/2026/${"a".repeat(41)}`, "/atp/indian-wells",
];
const MANIFESTS: Record<string, SlamIndex> = {
  "the shipped manifest": realIndex,
  "a slam in play": indexOf([
    entry("ATP", 2026, "wimbledon", "upcoming"), entry("ATP", 2026, "roland-garros", "live"),
    entry("ATP", 2026, "australian-open"), entry("WTA", 2026, "roland-garros", "live"), entry("WTA", 2025, "us-open"),
  ]),
  "nothing finished yet": indexOf([entry("ATP", 2027, "australian-open", "upcoming"), entry("ATP", 2026, "us-open", "upcoming")]),
  "one tour only": indexOf([entry("WTA", 2025, "roland-garros"), entry("WTA", 2025, "wimbledon")]),
  // a whole season down to the 250s (fixtures/season.ts): the default must be the same draw on both sides
  "a finished season": seasonIndex(),
  "a 1000 and a 250 in play the same week": seasonIndex({ status: { "ATP:2026:paris": "live", "ATP:2026:stockholm": "live", "WTA:2026:wuhan": "live" } }),
  "only a 250 in play": seasonIndex({ status: { "ATP:2026:stockholm": "live" } }),
  "two 250s in play": seasonIndex({ status: { "ATP:2026:lyon": "live", "ATP:2026:almaty": "live", "ATP:2026:brussels": "live" } }),
  "a Grand Slam and a 250 in play": seasonIndex({ status: { "ATP:2026:us-open": "live", "ATP:2026:winston-salem": "live" } }),
  "the next season announced": seasonIndex({ status: { "ATP:2026:atp-finals": "upcoming", "WTA:2026:wta-finals": "upcoming" } }),
  "tour events and no Grand Slam": indexOf(seasonIndex().slams.filter((s) => s.tier && s.tier !== "slam")),
  "dated and undated entries of one day": indexOf([
    entry("ATP", 2026, "wimbledon"), { ...entry("ATP", 2026, "eastbourne"), tier: "250", start: "2026-07-01" },
    { ...entry("ATP", 2026, "halle", "live"), tier: "500", start: "2026-06-15" }, { ...entry("ATP", 2026, "queens-club", "live"), tier: "500", start: "2026-06-15" },
  ]),
  "no draws at all": indexOf([]),
};

describe("index.html's early requests", () => {
  for (const [name, index] of Object.entries(MANIFESTS)) {
    it.each(PATHS)(`ask for what the app is about to (${name}) at %s`, async (pathname) => {
      const { asked } = await runPage(pathname, { "/data/index.json": index });
      expect(asked).toEqual(appAsksFor(pathname, index, "/data"));
    });
  }

  it("go to the live data host once the build has named it", async () => {
    const built = withDataBase(html, "https://cdn.example/data/");
    expect(built).not.toBe(html);
    const { asked } = await runPage("/", { "https://cdn.example/data/index.json": realIndex }, built);
    expect(asked).toEqual(appAsksFor("/", realIndex, "https://cdn.example/data"));
  });

  it("never break the page: a failing network or a manifest of the wrong shape is swallowed", async () => {
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);
    await runPage("/", {});                                      // 404s
    await runPage("/", { "/data/index.json": { schemaVersion: 2 } }); // no slams array
    vi.stubGlobal("fetch", () => { throw new Error("blocked"); });
    const tag = html.match(/<script id="early-data"[^>]*>([\s\S]*?)<\/script>/)!;
    expect(() => new Function("document", "window", "location", tag[1])(
      { currentScript: { dataset: {} } }, globalThis, { pathname: "/" })).not.toThrow();
    await settle();
    process.off("unhandledRejection", unhandled);
    expect(unhandled).not.toHaveBeenCalled();
  });
});

describe("the app adopts them", () => {
  const snap = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 4 });
  const pick = resolveRoute({}, realIndex);
  const drawUrl = (base: string) => `${base}/${snapshotPath(pick.tour, pick.year, pick.slam)}`;

  it("each answer once, so a cold load fetches the manifest and the draw exactly once", async () => {
    const { fetch } = await runPage("/", { "/data/index.json": realIndex, [drawUrl("/data")]: snap });
    expect(fetch).toHaveBeenCalledTimes(2);
    expect((await fetchIndex(undefined))?.data).toEqual(realIndex);
    expect(fetch).toHaveBeenCalledTimes(2); // adopted, not asked again
    await fetchIndex(undefined);            // a second read, even before the draw is asked for, is a real request
    expect(fetch).toHaveBeenCalledTimes(3);
    expect((await fetchSnapshot(pick.tour, pick.year, pick.slam, undefined))?.data).toEqual(snap);
    expect(fetch).toHaveBeenCalledTimes(3);
    await fetchSnapshot(pick.tour, pick.year, pick.slam, undefined); // and so is the next poll of the draw
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  it("from the live data host, falling back to the seed when that request failed", async () => {
    const built = withDataBase(html, "https://cdn.example");
    const { fetch } = await runPage("/atp/2026/wimbledon", {
      "https://cdn.example/index.json": realIndex, "/data/slams/2026/atp-wimbledon.json": snap,
    }, built);
    expect(await fetchIndex("https://cdn.example")).toEqual({ data: realIndex, source: "branch" });
    expect(await fetchSnapshot("ATP", 2026, "wimbledon", "https://cdn.example")).toEqual({ data: snap, source: "seed" });
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      "https://cdn.example/index.json", "https://cdn.example/slams/2026/atp-wimbledon.json", // the page
      "/data/slams/2026/atp-wimbledon.json",                                                 // the app's fallback
    ]);
  });

  it("and lets go of the rest at the first draw: an answer from page load never serves a later visit", async () => {
    const { fetch } = await runPage("/wta/2025/wimbledon", { "/data/index.json": realIndex });
    expect(Object.keys(page.__tennisarcEarly!)).toEqual(["/data/index.json", "/data/slams/2025/wta-wimbledon.json"]);
    await fetchSnapshot("ATP", 2026, "wimbledon", undefined); // the app wanted another draw
    expect(page.__tennisarcEarly).toBeUndefined();
    await fetchIndex(undefined);
    expect(fetch.mock.calls.map(([url]) => url).slice(2)).toEqual(["/data/slams/2026/atp-wimbledon.json", "/data/index.json"]);
  });
});

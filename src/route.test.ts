import { describe, it, expect } from "vitest";
import type { SlamIndex } from "./model";
import { parseRoute, buildRoute, resolveRoute, type Route } from "./route";
import type { ColorDim } from "./color";
import type { SeedSort } from "./derive/standings";

describe("parseRoute — path (the resource)", () => {
  it("reads tour/year/slam from a bare path", () => {
    expect(parseRoute("/atp/2025/wimbledon", "")).toEqual({
      tour: "ATP", year: 2025, slam: "wimbledon",
    });
  });

  it("uppercases the tour (case-insensitive)", () => {
    expect(parseRoute("/WtA/2024/roland-garros", "").tour).toBe("WTA");
  });

  it("ignores a trailing slash", () => {
    expect(parseRoute("/atp/2025/us-open/", "")).toEqual({
      tour: "ATP", year: 2025, slam: "us-open",
    });
  });

  it("leaves unknown tour unset", () => {
    expect(parseRoute("/xyz/2025/wimbledon", "").tour).toBeUndefined();
  });

  it("leaves a non-4-digit year unset", () => {
    expect(parseRoute("/atp/25/wimbledon", "").year).toBeUndefined();
    expect(parseRoute("/atp/abcd/wimbledon", "").year).toBeUndefined();
  });

  it("leaves an unknown slam unset", () => {
    expect(parseRoute("/atp/2025/not-a-slam", "").slam).toBeUndefined();
  });

  it("parses each path field independently (a bad middle segment doesn't poison the rest)", () => {
    expect(parseRoute("/atp/notyear/wimbledon", "")).toEqual({
      tour: "ATP", slam: "wimbledon",
    });
  });

  it("ignores extra path segments", () => {
    expect(parseRoute("/atp/2025/wimbledon/extra/stuff", "")).toEqual({
      tour: "ATP", year: 2025, slam: "wimbledon",
    });
  });

  it("returns empty for the bare root", () => {
    expect(parseRoute("/", "")).toEqual({});
  });
});

describe("parseRoute — query (the view)", () => {
  it("reads view and sub", () => {
    expect(parseRoute("/atp/2025/wimbledon", "?view=seed&sub=elo")).toEqual({
      tour: "ATP", year: 2025, slam: "wimbledon", view: "seed", sub: "elo",
    });
  });

  it("is order-independent", () => {
    const a = parseRoute("/atp/2025/wimbledon", "?view=seed&sub=elo");
    const b = parseRoute("/atp/2025/wimbledon", "?sub=elo&view=seed");
    expect(a).toEqual(b);
  });

  it("tolerates a missing leading '?'", () => {
    expect(parseRoute("/atp/2025/wimbledon", "view=country").view).toBe("country");
  });

  it("leaves an unknown view unset", () => {
    expect(parseRoute("/atp/2025/wimbledon", "?view=bogus").view).toBeUndefined();
  });

  it("leaves an unknown sub unset", () => {
    expect(parseRoute("/atp/2025/wimbledon", "?view=seed&sub=bogus").sub).toBeUndefined();
  });

  it("accepts sub under a non-seed view (inert — caller drops it on canonicalize)", () => {
    expect(parseRoute("/atp/2025/wimbledon", "?view=time&sub=elo")).toMatchObject({
      view: "time", sub: "elo",
    });
  });

  it("ignores unknown query keys", () => {
    expect(parseRoute("/atp/2025/wimbledon", "?utm_source=x&view=seed")).toEqual({
      tour: "ATP", year: 2025, slam: "wimbledon", view: "seed",
    });
  });
});

describe("buildRoute — canonical emission", () => {
  const base = { tour: "ATP", year: 2025, slam: "wimbledon" } as const;

  it("omits the query entirely for the default view (time)", () => {
    expect(buildRoute({ ...base, view: "time", sub: "seed" })).toBe("/atp/2025/wimbledon");
  });

  it("lowercases the tour", () => {
    expect(buildRoute({ tour: "WTA", year: 2024, slam: "roland-garros", view: "time", sub: "seed" }))
      .toBe("/wta/2024/roland-garros");
  });

  it("emits view=seed but omits the default sub", () => {
    expect(buildRoute({ ...base, view: "seed", sub: "seed" })).toBe("/atp/2025/wimbledon?view=seed");
  });

  it("emits both view and sub for the seed/elo combination, view first", () => {
    expect(buildRoute({ ...base, view: "seed", sub: "elo" })).toBe("/atp/2025/wimbledon?view=seed&sub=elo");
  });

  it("emits view=country", () => {
    expect(buildRoute({ ...base, view: "country", sub: "seed" })).toBe("/atp/2025/wimbledon?view=country");
  });

  it("never emits sub on a non-seed view, even when sub=elo", () => {
    expect(buildRoute({ ...base, view: "time", sub: "elo" })).toBe("/atp/2025/wimbledon");
    expect(buildRoute({ ...base, view: "country", sub: "elo" })).toBe("/atp/2025/wimbledon?view=country");
  });
});

describe("round-trip: build∘parse is identity on canonical URLs", () => {
  // Apply the same time/seed defaults the app's resolve step uses, so a parsed
  // Partial becomes a full Route to feed back into buildRoute.
  const fill = (p: ReturnType<typeof parseRoute>): Route => ({
    tour: p.tour ?? "ATP", year: p.year ?? 2025, slam: p.slam ?? "wimbledon",
    view: (p.view ?? "time") as ColorDim, sub: (p.sub ?? "seed") as SeedSort,
    match: p.match, player: p.player,
  });
  const split = (url: string): [string, string] => {
    const i = url.indexOf("?");
    return i < 0 ? [url, ""] : [url.slice(0, i), url.slice(i)];
  };

  const canonical = [
    "/atp/2025/wimbledon",
    "/wta/2024/roland-garros",
    "/atp/2025/wimbledon?view=seed",
    "/atp/2025/wimbledon?view=seed&sub=elo",
    "/atp/2025/wimbledon?view=country",
    "/wta/2026/australian-open?view=country",
    "/atp/2025/wimbledon?match=5-1",
    "/atp/2025/wimbledon?p=14548",
    "/atp/2025/wimbledon?view=seed&sub=elo&match=6-0&p=14548",
  ];

  for (const url of canonical) {
    it(`recovers ${url}`, () => {
      expect(buildRoute(fill(parseRoute(...split(url))))).toBe(url);
    });
  }
});

describe("resolveRoute — against the manifest", () => {
  const entry = (tour: "ATP" | "WTA", year: number, slam: string) =>
    ({ tour, year, slam, name: slam, surface: "Hard", status: "complete" as const, generatedAt: "t", drawSize: 128 });
  const index = (...slams: SlamIndex["slams"]): SlamIndex => ({ schemaVersion: 2, generatedAt: "t", slams });

  it("honours a view the manifest has, lens and sort included", () => {
    const want: Route = { tour: "WTA", year: 2025, slam: "wimbledon", view: "seed", sub: "elo" };
    expect(resolveRoute(want, index(entry("WTA", 2025, "wimbledon"), entry("WTA", 2026, "us-open")))).toEqual(want);
  });
  it("replaces a missing edition with the tour's default, filling the default lens and sort", () => {
    expect(resolveRoute({ tour: "ATP", year: 1999, slam: "us-open" }, index(entry("ATP", 2026, "wimbledon"))))
      .toEqual({ tour: "ATP", year: 2026, slam: "wimbledon", view: "time", sub: "seed" });
  });
  it("falls over to the other tour when the wanted one has nothing", () => {
    expect(resolveRoute({ tour: "ATP" }, index(entry("WTA", 2026, "wimbledon"))))
      .toMatchObject({ tour: "WTA", year: 2026, slam: "wimbledon" });
  });
  it("keeps the match and the player of a link whose own draw it resolved to", () => {
    const want: Route = { tour: "ATP", year: 2026, slam: "wimbledon", view: "time", sub: "seed", match: "6-0", player: "14548" };
    expect(resolveRoute(want, index(entry("ATP", 2026, "wimbledon")))).toEqual(want);
  });
  it("drops them when the link fell back to another draw: its ids mean nothing there", () => {
    const fallback = index(entry("ATP", 2026, "wimbledon"));
    for (const want of [{ tour: "ATP" as const, year: 1999, slam: "wimbledon" }, { tour: "WTA" as const, year: 2026, slam: "wimbledon" }, {}]) {
      const got = resolveRoute({ ...want, match: "6-0", player: "14548" }, fallback);
      expect(got).toEqual({ tour: "ATP", year: 2026, slam: "wimbledon", view: "time", sub: "seed" });
      expect(Object.keys(got)).not.toContain("match");
    }
  });
  it("keeps year 0 — the loading gate — when the manifest is empty", () => {
    expect(resolveRoute({}, index())).toMatchObject({ tour: "ATP", year: 0, slam: "" });
  });
});

describe("the card in the query: ?match= and ?p=", () => {
  it("reads the open match and the picked player, in any order, beside the lens", () => {
    expect(parseRoute("/atp/2026/wimbledon", "?p=14548&view=seed&match=6-0")).toEqual({
      tour: "ATP", year: 2026, slam: "wimbledon", view: "seed", match: "6-0", player: "14548",
    });
  });
  it("omits an id that could not be one: empty, too long, or carrying markup", () => {
    for (const bad of ["", "x".repeat(41), "<b>", "a b", "6-0/..", "%"]) {
      const got = parseRoute("/atp/2026/wimbledon", `?match=${encodeURIComponent(bad)}&p=${encodeURIComponent(bad)}`);
      expect(got).toEqual({ tour: "ATP", year: 2026, slam: "wimbledon" });
    }
  });
  it("writes them after the lens and the sort, and leaves old links exactly as they were", () => {
    const view = { tour: "ATP" as const, year: 2026, slam: "wimbledon", view: "country" as const, sub: "seed" as const };
    expect(buildRoute({ ...view, match: "6-0", player: "14548" })).toBe("/atp/2026/wimbledon?view=country&match=6-0&p=14548");
    expect(buildRoute({ ...view, player: "14548" })).toBe("/atp/2026/wimbledon?view=country&p=14548");
    expect(buildRoute(view)).toBe("/atp/2026/wimbledon?view=country");
  });
});

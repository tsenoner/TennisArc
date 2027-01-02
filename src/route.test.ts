import { describe, it, expect } from "vitest";
import type { SlamIndex } from "./model";
import { parseRoute, buildRoute, resolveRoute, type Route } from "./route";
import { seasonIndex } from "./fixtures/season";
import { pickDefaultSlam } from "./slams";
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

  it("reads any tournament's name: whether the tour has it is for the manifest to say", () => {
    expect(parseRoute("/atp/2025/not-a-slam", "").slam).toBe("not-a-slam");
    for (const slug of ["indian-wells", "s-hertogenbosch", "doha", "queens", "atp-finals", "us-open", "ab", "a".repeat(40), "500"]) {
      expect(parseRoute(`/atp/2026/${slug}`, "")).toEqual({ tour: "ATP", year: 2026, slam: slug });
    }
  });

  it("leaves a third segment that is not a name unset, and keeps the rest", () => {
    for (const bad of ["A", "a", "Indian-Wells", "WIMBLEDON", "a".repeat(41), "queens!", "indian_wells", "doha.json", "d%C3%B6ha", "a b", "%3Cb%3E"]) {
      expect(parseRoute(`/atp/2026/${bad}`, ""), bad).toEqual({ tour: "ATP", year: 2026 });
    }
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

  it("reads sub=match as the court-time lens's own value, apart from the seed sort", () => {
    expect(parseRoute("/atp/2025/wimbledon", "?sub=match")).toEqual({ tour: "ATP", year: 2025, slam: "wimbledon", time: "match" });
    expect(parseRoute("/atp/2025/wimbledon", "?view=time&sub=match")).toMatchObject({ view: "time", time: "match" });
    // under another lens it is nothing at all: not a sort, and not a mode kept for later
    for (const view of ["seed", "country"]) {
      for (const search of [`?view=${view}&sub=match`, `?sub=match&view=${view}`]) { // whichever comes first
        expect(parseRoute("/atp/2025/wimbledon", search)).toEqual({ tour: "ATP", year: 2025, slam: "wimbledon", view });
      }
    }
    expect(parseRoute("/atp/2025/wimbledon", "?sub=total").time).toBeUndefined(); // the default has no spelling
    expect(parseRoute("/atp/2025/wimbledon", "?view=seed&sub=elo").time).toBeUndefined();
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

describe("buildRoute — ?sub=match, the court-time lens one match at a time", () => {
  const base = { tour: "ATP", year: 2025, slam: "wimbledon", sub: "seed" } as const;

  it("is the whole query: the lens is the default one, so it has no view beside it", () => {
    expect(buildRoute({ ...base, view: "time", time: "match" })).toBe("/atp/2025/wimbledon?sub=match");
  });
  it("is left out for the summed time, said or not", () => {
    expect(buildRoute({ ...base, view: "time", time: "total" })).toBe("/atp/2025/wimbledon");
    expect(buildRoute({ ...base, view: "time" })).toBe("/atp/2025/wimbledon");
  });
  it("is never written under another lens, and never takes the seed sort's place", () => {
    expect(buildRoute({ ...base, view: "seed", time: "match" })).toBe("/atp/2025/wimbledon?view=seed");
    expect(buildRoute({ ...base, view: "seed", sub: "elo", time: "match" })).toBe("/atp/2025/wimbledon?view=seed&sub=elo");
    expect(buildRoute({ ...base, view: "country", time: "match" })).toBe("/atp/2025/wimbledon?view=country");
    expect(buildRoute({ ...base, view: "time", sub: "elo", time: "match" })).toBe("/atp/2025/wimbledon?sub=match");
  });
  it("comes before the card, as the seed sort does", () => {
    expect(buildRoute({ ...base, view: "time", time: "match", match: "6-0", player: "14548" }))
      .toBe("/atp/2025/wimbledon?sub=match&match=6-0&p=14548");
  });
});

describe("round-trip: build∘parse is identity on canonical URLs", () => {
  // Apply the same time/seed defaults the app's resolve step uses, so a parsed
  // Partial becomes a full Route to feed back into buildRoute.
  const fill = (p: ReturnType<typeof parseRoute>): Route => ({
    tour: p.tour ?? "ATP", year: p.year ?? 2025, slam: p.slam ?? "wimbledon",
    view: (p.view ?? "time") as ColorDim, sub: (p.sub ?? "seed") as SeedSort, time: p.time,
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
    // every Grand Slam address there ever was
    "/atp/2009/australian-open", "/wta/2009/roland-garros", "/atp/2020/us-open", "/wta/2026/wimbledon",
    // and the tour's other events
    "/atp/2026/indian-wells",
    "/wta/2026/doha?view=seed&sub=elo",
    "/atp/2026/s-hertogenbosch?view=country&match=4-1&p=14548",
    "/atp/2026/atp-finals?p=14548",
    "/atp/2025/wimbledon?sub=match",
    "/wta/2026/australian-open?sub=match&match=6-0",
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
  it("keeps the court-time mode it is handed (parseRoute reads it under its own lens only)", () => {
    const manifest = index(entry("ATP", 2026, "wimbledon"));
    const draw = { tour: "ATP" as const, year: 2026, slam: "wimbledon" };
    expect(resolveRoute({ ...draw, time: "match" }, manifest)).toEqual({ ...draw, view: "time", sub: "seed", time: "match" });
    expect(resolveRoute({ ...draw, view: "time", time: "match", match: "6-0" }, manifest))
      .toEqual({ ...draw, view: "time", sub: "seed", time: "match", match: "6-0" });
    // a fallback to another draw keeps it: it is about the lens, not about one draw
    expect(resolveRoute({ tour: "ATP", year: 1999, slam: "us-open", time: "match" }, manifest)).toMatchObject({ year: 2026, time: "match" });
    // and the summed time, the default, is written as it always was: not at all
    expect(Object.keys(resolveRoute({ ...draw, time: "total" }, manifest))).not.toContain("time");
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

describe("resolveRoute — the tour's other events", () => {
  const index = seasonIndex();
  const ATP_DEFAULT = pickDefaultSlam(index, "ATP")!;

  it("honours a tour event the manifest has, on either tour", () => {
    expect(resolveRoute(parseRoute("/atp/2026/indian-wells", "?view=seed"), index))
      .toEqual({ tour: "ATP", year: 2026, slam: "indian-wells", view: "seed", sub: "seed" });
    expect(resolveRoute(parseRoute("/wta/2026/doha", ""), index)).toMatchObject({ tour: "WTA", year: 2026, slam: "doha" });
  });
  it("falls back to the tour's default for a name the manifest has not, dropping the link's match and player", () => {
    const got = resolveRoute(parseRoute("/atp/2026/no-such-event", "?match=6-0&p=14548"), index);
    expect(got).toEqual({ tour: "ATP", ...ATP_DEFAULT, view: "time", sub: "seed" });
  });
  it("falls back for an event of another year, and for the other tour's event", () => {
    expect(resolveRoute(parseRoute("/atp/2025/indian-wells", ""), index)).toMatchObject({ tour: "ATP", ...ATP_DEFAULT });
    expect(resolveRoute(parseRoute("/atp/2026/wuhan", ""), index)).toMatchObject({ tour: "ATP", ...ATP_DEFAULT });
  });
  it("is canonical: what it resolved to builds the address it was given", () => {
    for (const url of ["/atp/2026/indian-wells", "/wta/2026/doha", "/atp/2026/s-hertogenbosch", "/atp/2019/wimbledon", "/wta/2026/us-open"]) {
      expect(buildRoute(resolveRoute(parseRoute(url, ""), index))).toBe(url);
    }
  });
  it("a bare tour opens its default, which a finished small event has not taken", () => {
    expect(ATP_DEFAULT).toEqual({ year: 2026, slam: "us-open" });
    expect(buildRoute(resolveRoute(parseRoute("/atp", ""), index))).toBe("/atp/2026/us-open");
  });
});

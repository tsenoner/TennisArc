import { describe, it, expect } from "vitest";
import {
  availableYears, entryFor, eventNames, missingSlam, pickDefaultSlam, pickSlam, slamsForYear, SLAM_ORDER, startDay, statusFor,
  tourEventsForYear,
} from "./slams";
import { seasonIndex } from "./fixtures/season";
import { tierOf, type AvailableSlam, type SlamIndex } from "./model";

const slam = (o: Partial<AvailableSlam>): AvailableSlam => ({
  tour: "ATP", year: 2026, slam: "roland-garros", name: "Roland Garros", surface: "Clay",
  status: "complete", generatedAt: "t", drawSize: 128, ...o,
});
const index = (slams: AvailableSlam[]): SlamIndex => ({ schemaVersion: 2, generatedAt: "t", slams });

describe("SLAM_ORDER", () => {
  it("is the calendar order", () => {
    expect(SLAM_ORDER).toEqual(["australian-open", "roland-garros", "wimbledon", "us-open"]);
  });
});

describe("availableYears", () => {
  it("returns distinct years descending for a tour", () => {
    const idx = index([slam({ year: 2024 }), slam({ year: 2026 }), slam({ year: 2026, slam: "wimbledon" }), slam({ tour: "WTA", year: 2025 })]);
    expect(availableYears(idx, "ATP")).toEqual([2026, 2024]);
  });
});

describe("slamsForYear", () => {
  it("returns all four slots in calendar order, marking which exist", () => {
    const idx = index([slam({ year: 2026, slam: "roland-garros" }), slam({ year: 2026, slam: "wimbledon", status: "live" })]);
    const slots = slamsForYear(idx, 2026, "ATP");
    expect(slots.map((s) => s.slam)).toEqual(SLAM_ORDER);
    expect(slots.find((s) => s.slam === "roland-garros")!.entry).not.toBeNull();
    expect(slots.find((s) => s.slam === "australian-open")!.entry).toBeNull();
    expect(slots.find((s) => s.slam === "wimbledon")!.entry!.status).toBe("live");
  });
});

describe("pickDefaultSlam", () => {
  it("prefers the most recent live slam for the tour", () => {
    const idx = index([slam({ year: 2026, slam: "roland-garros", status: "complete" }), slam({ year: 2026, slam: "wimbledon", status: "live" })]);
    expect(pickDefaultSlam(idx, "ATP")).toEqual({ year: 2026, slam: "wimbledon" });
  });
  it("falls back to the most recent complete slam", () => {
    const idx = index([slam({ year: 2024, slam: "us-open", status: "complete" }), slam({ year: 2026, slam: "roland-garros", status: "complete" })]);
    expect(pickDefaultSlam(idx, "ATP")).toEqual({ year: 2026, slam: "roland-garros" });
  });
  it("opens the latest tournament when every slam is complete", () => {
    const idx = index([
      slam({ year: 2021, slam: "us-open", status: "complete" }),
      slam({ year: 2026, slam: "roland-garros", status: "complete" }),
      slam({ year: 2024, slam: "wimbledon", status: "complete" }),
    ]);
    expect(pickDefaultSlam(idx, "ATP")).toEqual({ year: 2026, slam: "roland-garros" });
  });
  it("does not hijack the boot pick with an old slam once spurious 'live' is gone (issue #19 regression)", () => {
    // before the fix the 2021 US Open was wrongly 'live' and won the pick; now everything past is complete
    const idx = index([
      slam({ year: 2021, slam: "us-open", status: "complete" }),
      slam({ year: 2026, slam: "australian-open", status: "complete" }),
    ]);
    expect(pickDefaultSlam(idx, "ATP")).toEqual({ year: 2026, slam: "australian-open" });
  });
  it("returns null when the tour has no slams", () => {
    expect(pickDefaultSlam(index([slam({ tour: "WTA" })]), "ATP")).toBeNull();
  });
});

describe("statusFor", () => {
  it("returns the manifest status for a tour/year/slam and undefined when absent", () => {
    const idx = index([slam({ slam: "wimbledon", status: "live" })]);
    expect(statusFor(idx, { tour: "ATP", year: 2026, slam: "wimbledon" })).toBe("live");
    expect(statusFor(idx, { tour: "WTA", year: 2026, slam: "wimbledon" })).toBeUndefined();
    expect(statusFor(undefined, { tour: "ATP", year: 2026, slam: "wimbledon" })).toBeUndefined();
  });
});

describe("pickSlam", () => {
  const idx = index([slam({ year: 2025, slam: "wimbledon" }), slam({ year: 2026, slam: "roland-garros" })]);
  it("keeps the wanted edition when the tour has it", () => {
    expect(pickSlam(idx, "ATP", 2025, "wimbledon")).toEqual({ year: 2025, slam: "wimbledon" });
  });
  it("falls back to the tour's default when the edition is missing or only partly named", () => {
    const def = { year: 2026, slam: "roland-garros" };
    expect(pickSlam(idx, "ATP", 2026, "wimbledon")).toEqual(def);
    expect(pickSlam(idx, "ATP", 2025)).toEqual(def);
    expect(pickSlam(idx, "ATP", undefined, "wimbledon")).toEqual(def);
  });
  it("is null for a tour with no slams at all", () => {
    expect(pickSlam(idx, "WTA", 2026, "roland-garros")).toBeNull();
  });
});

// ---- the tour's other events (tiers, dates) ----

/** A tour event as a manifest writes it now. */
const event = (slug: string, tier: AvailableSlam["tier"], start: string, o: Partial<AvailableSlam> = {}): AvailableSlam =>
  slam({ slam: slug, name: slug, tier, start, year: Number(start.slice(0, 4)), ...o });

describe("startDay", () => {
  it("is an event's own first day", () => {
    expect(startDay({ year: 2026, slam: "doha", start: "2026-02-16" })).toBe("2026-02-16");
    expect(startDay({ year: 2026, slam: "wimbledon", start: "2026-06-29" })).toBe("2026-06-29");
  });
  it("is a Grand Slam's usual day of that year when its entry has no dates, in calendar order", () => {
    const days = SLAM_ORDER.map((s) => startDay({ year: 2019, slam: s }));
    expect(days.every((d) => /^2019-\d\d-\d\d$/.test(d))).toBe(true);
    expect([...days].sort()).toEqual(days);
    expect(new Set(days).size).toBe(4);
  });
  it("is the end of the year for anything else without dates", () => {
    expect(startDay({ year: 2026, slam: "doha" })).toBe("2026-12-31");
  });
});

describe("tourEventsForYear", () => {
  const idx = seasonIndex();
  it("is the year's other tournaments in the order they are played, never a Grand Slam", () => {
    for (const tour of ["ATP", "WTA"] as const) {
      const events = tourEventsForYear(idx, 2026, tour);
      const inFixture = idx.slams.filter((s) => s.tour === tour && s.year === 2026 && tierOf(s) !== "slam");
      expect(events).toHaveLength(inFixture.length);
      expect(events.length).toBeGreaterThan(20);
      expect(events.some((e) => (SLAM_ORDER as readonly string[]).includes(e.slam))).toBe(false);
      expect(events.every((e) => e.tour === tour && e.year === 2026)).toBe(true);
      const starts = events.map((e) => e.start!);
      expect([...starts].sort()).toEqual(starts);
    }
  });
  it("is empty for a year that has only its Grand Slams", () => {
    expect(tourEventsForYear(idx, 2019, "ATP")).toEqual([]);
  });
  it("puts the higher tier first of two that start the same day, then by name", () => {
    const idx2 = index([
      event("zagreb", "250", "2026-02-09"), event("dallas", "500", "2026-02-09"), event("adelaide", "250", "2026-02-09"),
      event("doha", "1000", "2026-02-09"),
    ]);
    expect(tourEventsForYear(idx2, 2026, "ATP").map((e) => e.slam)).toEqual(["doha", "dallas", "adelaide", "zagreb"]);
  });
});

describe("missingSlam", () => {
  const idx = seasonIndex();
  it("is a gap for a slam the tour's history skipped (2020 had no Wimbledon)", () => {
    expect(entryFor(idx, { tour: "ATP", year: 2020, slam: "wimbledon" })).toBeUndefined();
    expect(missingSlam(idx, "ATP", 2020, "wimbledon")).toBe("No draw");
  });
  it("is still to come for a slam later than everything the tour has", () => {
    expect(missingSlam(idx, "ATP", 2027, "australian-open")).toBe("Not played yet");
    const early = index([slam({ year: 2026, slam: "roland-garros" })]); // an old manifest, mid-season
    expect(missingSlam(early, "ATP", 2026, "wimbledon")).toBe("Not played yet");
    expect(missingSlam(early, "ATP", 2026, "us-open")).toBe("Not played yet");
    expect(missingSlam(early, "ATP", 2026, "australian-open")).toBe("No draw");
  });
});

describe("entryFor and eventNames", () => {
  const idx = seasonIndex();
  it("finds one draw's manifest entry, per tour", () => {
    expect(entryFor(idx, { tour: "ATP", year: 2026, slam: "indian-wells" })).toMatchObject({ tour: "ATP", tier: "1000", name: "Indian Wells" });
    expect(entryFor(idx, { tour: "WTA", year: 2026, slam: "indian-wells" })).toMatchObject({ tour: "WTA", tier: "1000" });
    expect(entryFor(idx, { tour: "ATP", year: 2025, slam: "indian-wells" })).toBeUndefined();
    expect(entryFor(undefined, { tour: "ATP", year: 2026, slam: "indian-wells" })).toBeUndefined();
  });
  it("names a Grand Slam whole and short, with or without a manifest", () => {
    expect(eventNames(idx, { tour: "ATP", year: 2026, slam: "wimbledon" })).toMatchObject({ name: "Wimbledon", abbr: "Wim" });
    expect(eventNames(undefined, { tour: "WTA", year: 1999, slam: "us-open" })).toMatchObject({ name: "US Open", abbr: "USO" });
  });
  it("names any other event by its manifest name, both ways", () => {
    expect(eventNames(idx, { tour: "ATP", year: 2026, slam: "s-hertogenbosch" })).toEqual({ name: "'s-Hertogenbosch", abbr: "'s-Hertogenbosch" });
  });
  it("calls an event the manifest doesn't have a tournament", () => {
    expect(eventNames(idx, { tour: "ATP", year: 2026, slam: "no-such-event" })).toEqual({ name: "Tournament", abbr: "Tournament" });
  });
});

describe("pickDefaultSlam with the tour's other events", () => {
  it("a live 1000 beats a live 250 of the same week, whichever started later", () => {
    const idx = index([
      slam({ year: 2026, slam: "us-open" }),
      event("paris", "1000", "2026-11-02", { status: "live" }), event("stockholm", "250", "2026-11-08", { status: "live" }),
    ]);
    expect(pickDefaultSlam(idx, "ATP")).toEqual({ year: 2026, slam: "paris" });
    expect(pickDefaultSlam(index([...idx.slams].reverse()), "ATP")).toEqual({ year: 2026, slam: "paris" });
  });
  it("the fixture's season says the same: Paris in play with Stockholm", () => {
    const idx = seasonIndex({ status: { "ATP:2026:paris": "live", "ATP:2026:stockholm": "live" } });
    expect(pickDefaultSlam(idx, "ATP")).toEqual({ year: 2026, slam: "paris" });
  });
  it("a live Grand Slam beats a live 1000", () => {
    const idx = index([slam({ year: 2026, slam: "wimbledon", status: "live", tier: "slam", start: "2026-06-29" }),
      event("later-thing", "1000", "2026-07-05", { status: "live" })]);
    expect(pickDefaultSlam(idx, "ATP")).toEqual({ year: 2026, slam: "wimbledon" });
  });
  it("a live 250 alone is the draw in play, and opens", () => {
    const idx = seasonIndex({ status: { "ATP:2026:stockholm": "live" } });
    expect(pickDefaultSlam(idx, "ATP")).toEqual({ year: 2026, slam: "stockholm" });
  });
  it("of two live draws of one tier, the one that started later", () => {
    const idx = index([event("lyon", "250", "2026-10-19", { status: "live" }), event("almaty", "250", "2026-10-21", { status: "live" })]);
    expect(pickDefaultSlam(idx, "ATP")).toEqual({ year: 2026, slam: "almaty" });
  });
  it("with nothing in play, a small event that finished after the last Grand Slam does not take the front page", () => {
    const idx = index([
      slam({ year: 2026, slam: "us-open", tier: "slam", start: "2026-08-30" }), slam({ year: 2026, slam: "wimbledon" }),
      event("stockholm", "250", "2026-11-08"), event("paris", "1000", "2026-11-02"), event("atp-finals", "finals", "2026-11-15"),
    ]);
    expect(pickDefaultSlam(idx, "ATP")).toEqual({ year: 2026, slam: "us-open" });
    // the whole season: every tour event after the US Open is complete, and none of them wins
    const season = seasonIndex();
    const later = season.slams.filter((s) => s.tour === "ATP" && s.status === "complete" && tierOf(s) !== "slam" && s.start! > "2026-08-30");
    expect(later.length).toBeGreaterThan(0);
    expect(pickDefaultSlam(season, "ATP")).toEqual({ year: 2026, slam: "us-open" });
    expect(pickDefaultSlam(season, "WTA")).toEqual({ year: 2026, slam: "us-open" });
  });
  it("an upcoming Grand Slam does not hide the last finished one", () => {
    const idx = index([slam({ year: 2027, slam: "australian-open", status: "upcoming" }), slam({ year: 2026, slam: "us-open" }),
      event("brisbane", "250", "2027-01-04")]);
    expect(pickDefaultSlam(idx, "ATP")).toEqual({ year: 2026, slam: "us-open" });
  });
  it("with no finished Grand Slam at all, the most recent of anything", () => {
    const idx = index([event("brisbane", "250", "2026-01-04"), event("doha", "500", "2026-02-16"),
      slam({ year: 2026, slam: "australian-open", status: "upcoming" })]);
    expect(pickDefaultSlam(idx, "ATP")).toEqual({ year: 2026, slam: "doha" });
    const none = index([event("brisbane", "250", "2026-01-04", { status: "upcoming" }), event("doha", "500", "2026-02-16", { status: "upcoming" })]);
    expect(pickDefaultSlam(none, "ATP")).toEqual({ year: 2026, slam: "doha" });
  });
  it("orders entries that have no dates by year and slam order, as an old manifest always was", () => {
    const old = (year: number, s: string, status: AvailableSlam["status"] = "complete") => slam({ year, slam: s, status });
    const idx = index([old(2025, "us-open"), old(2026, "australian-open"), old(2026, "wimbledon"), old(2026, "roland-garros"), old(2024, "us-open")]);
    expect(pickDefaultSlam(idx, "ATP")).toEqual({ year: 2026, slam: "wimbledon" });
    const live = index([old(2026, "roland-garros", "live"), old(2026, "wimbledon", "live"), old(2026, "us-open", "upcoming")]);
    expect(pickDefaultSlam(live, "ATP")).toEqual({ year: 2026, slam: "wimbledon" });
  });
  it("orders a dated entry against an undated one by the slam's usual day", () => {
    // a manifest half rewritten: the 2026 US Open has dates, Wimbledon has not
    const idx = index([slam({ year: 2026, slam: "wimbledon" }), slam({ year: 2026, slam: "us-open", tier: "slam", start: "2026-08-30" })]);
    expect(pickDefaultSlam(idx, "ATP")).toEqual({ year: 2026, slam: "us-open" });
  });
});

describe("pickSlam with the tour's other events", () => {
  const idx = seasonIndex();
  it("keeps a named tour event the tour has", () => {
    expect(pickSlam(idx, "ATP", 2026, "indian-wells")).toEqual({ year: 2026, slam: "indian-wells" });
    expect(pickSlam(idx, "WTA", 2026, "doha")).toEqual({ year: 2026, slam: "doha" });
  });
  it("falls back to the tour's default for an event it has not, or not in that year", () => {
    const def = pickDefaultSlam(idx, "ATP");
    expect(pickSlam(idx, "ATP", 2026, "no-such-event")).toEqual(def);
    expect(pickSlam(idx, "ATP", 2025, "indian-wells")).toEqual(def);
    expect(pickSlam(idx, "ATP", 2026, "wuhan")).toEqual(def); // the women's event only
  });
});

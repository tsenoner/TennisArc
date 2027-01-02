import { describe, it, expect } from "vitest";
import { fixture, row } from "./fixtures/tour-rows";
import { eventName, eventSlug, eventsOf, fillCountries, parseTourCsv, seasonOf, tierOfLevel } from "./tour-rows";

const ATP = parseTourCsv(fixture("2026.csv")), WTA = parseTourCsv(fixture("2026_wta.csv"));

describe("parseTourCsv", () => {
  it("reads a row's players, seeds, entries, score and minutes by header name", () => {
    const final = ATP.find((r) => r.tourneyId === "2026-451" && r.round === "F")!;
    expect(final).toMatchObject({ tourneyName: "Larkhaven", level: "500", surface: "Hard", indoor: false, bestOf: 3, drawSize: 32, score: "6-2 7-6(4)" });
    expect(final.winner).toMatchObject({ id: "LK01", name: "Arlo Alder-LK", seed: 1, entry: null, ioc: "ESP", rank: 1 });
    expect(final.minutes).toBe(68);
    expect(final.aces).toEqual([5, 5]);
    expect(final.doubleFaults).toEqual([3, 4]);
    expect(final.date).toBe(20260220);
    expect(new Set(ATP.flatMap((r) => [r.winner.entry, r.loser.entry]))).toEqual(new Set([null, "Q", "WC", "LL"]));
  });

  it("reads the women's file through its byte-order mark", () => {
    expect(fixture("2026_wta.csv").charCodeAt(0)).toBe(0xfeff);
    expect(WTA.length).toBeGreaterThan(50);
    expect(WTA[0].tourneyId).toMatch(/^2026-/);
  });

  it("gives nothing for a file without the columns, and drops a row it cannot place", () => {
    expect(parseTourCsv("a,b,c\n1,2,3\n")).toEqual([]);
    const header = "tourney_id,tourney_name,tourney_level,tourney_date,round,winner_id,loser_id,winner_name,loser_name,score";
    expect(parseTourCsv(`${header}\n2026-1,X,250,20260105,F,,B,,Bee,6-1 6-1\n2026-1,X,250,20260105,F,A,B,Ay,Bee,6-1 6-1\n`)).toHaveLength(1);
  });
});

describe("tierOfLevel", () => {
  it("maps both files' spellings and leaves every other level out", () => {
    expect(["M", "1000", "500", "250"].map(tierOfLevel)).toEqual(["1000", "1000", "500", "250"]);
    expect(["G", "F", "D", "A", "O", "125", "C", ""].map(tierOfLevel)).toEqual(Array(8).fill(null));
  });
});

describe("event identity", () => {
  it("slugs a name, and the two tours' names for one event meet", () => {
    expect(eventSlug("Indian Wells Masters")).toBe("indian-wells");
    expect(eventSlug("Indian Wells")).toBe("indian-wells");
    expect(eventSlug("Queen's Club")).toBe("queens-club");
    expect(eventSlug("'s-Hertogenbosch")).toBe("s-hertogenbosch");
    expect(eventSlug("Rio de Janeiro")).toBe("rio-de-janeiro");
    expect(eventSlug("Båstad")).toBe("bastad");
    expect(eventSlug("St. Petersburg")).toBe("st-petersburg");
    expect(eventSlug("Paris Masters")).toBe("paris");
  });

  it("keeps one slug for an event whose name changes between seasons", () => {
    expect(["Canada Masters", "Toronto", "Montreal"].map(eventSlug)).toEqual(["canada", "canada", "canada"]);
    expect(eventSlug("Rosmalen")).toBe("s-hertogenbosch");
  });

  it("names an event without the men's file's \"Masters\"", () => {
    expect(eventName("Miami Masters")).toBe("Miami");
    expect(eventName("Monte Carlo")).toBe("Monte Carlo");
  });

  it("reads the season from the id, not from a date", () => {
    expect(seasonOf("2026-404")).toBe(2026);
    expect(seasonOf("2026-M-DC-2026-QLS-M-NOR-GBR-01")).toBe(2026);
    expect(seasonOf("x")).toBeNull();
  });
});

describe("eventsOf", () => {
  it("keeps the 1000 / 500 / 250 knockouts and nothing else", () => {
    // the fixture (invented rows, see fixtures/tour/generate.ts) also holds a Grand Slam (G), a team event
    // (A, round robin), a cup tie (D) and a season finals (F)
    expect(new Set(ATP.map((r) => r.level))).toEqual(new Set(["500", "250", "G", "A", "D", "F"]));
    const { events, skipped, notes } = eventsOf("ATP", ATP);
    expect(events.map((e) => `${e.year}/${e.slug}/${e.tier}/${e.rows.length}`).sort()).toEqual(
      ["2026/larkhaven/500/31", "2026/port-merrow/250/27", "2026/saltmere/250/27"]);
    expect(skipped).toEqual([]);
    // one Port Merrow first-round row sits under Larkhaven's id in the file: it is read where it belongs
    expect(ATP.filter((r) => r.tourneyId === "2026-451")).toHaveLength(32);
    expect(notes).toEqual(["a Port Merrow R32 row (Lars Alder-PM d. Eske Birch-PM) under Larkhaven's id 2026-451: read as a row of Port Merrow (2026-8998)"]);
  });

  it("groups by tourney id across the many dates one event's rows carry", () => {
    const larkhaven = WTA.filter((r) => r.tourneyId === "2026-1003");
    expect(new Set(larkhaven.map((r) => r.date)).size).toBeGreaterThan(3);
    const { events } = eventsOf("WTA", WTA);
    expect(events.map((e) => e.slug)).toEqual(["larkhaven", "quillby"]);
    expect(events[0]).toMatchObject({ tour: "WTA", slug: "larkhaven", name: "Larkhaven", tier: "1000", year: 2026 });
    expect(events[0].rows).toHaveLength(larkhaven.length);
  });

  it("says why a tiered event is not a draw: round-robin rows, or a Grand Slam's slug", () => {
    const a = { id: "a" }, b = { id: "b" };
    const rr = [row("RR", a, b, { tourneyId: "2027-2084", tourneyName: "United Cup", level: "250" }), row("F", a, b, { tourneyId: "2027-2084", tourneyName: "United Cup", level: "250" })];
    const slam = [row("F", a, b, { tourneyId: "2026-9", tourneyName: "Wimbledon", level: "500" })];
    const { events, skipped } = eventsOf("WTA", [...rr, ...slam]);
    expect(events).toEqual([]);
    expect(skipped.map((s) => s.name)).toEqual(["United Cup", "Wimbledon"]);
    expect(skipped[0].why).toMatch(/round-robin/);
    expect(skipped[1].why).toMatch(/Grand Slam/);
  });

  it("takes an event's name and level from most of its rows, and reads a misfiled row as the event it names", () => {
    const a = { id: "a" }, b = { id: "b" }, c = { id: "c" };
    const rome = { tourneyId: "2026-416", tourneyName: "Rome Masters", level: "M" }, munich = { tourneyId: "2026-308", tourneyName: "Munich", level: "500" };
    const misfiled = row("SF", a, c, { ...munich, tourneyId: "2026-416" }); // first in the file, under Rome's id
    const { events, notes } = eventsOf("ATP", [misfiled, row("F", a, b, rome), row("SF", a, c, rome), row("F", a, b, munich)]);
    expect(events.map((e) => `${e.slug}/${e.tier}/${e.rows.length}`).sort()).toEqual(["munich/500/2", "rome/1000/2"]);
    expect(events.find((e) => e.slug === "munich")!.rows.every((r) => r.tourneyId === "2026-308")).toBe(true);
    expect(notes).toEqual(["a Munich SF row (a d. c) under Rome Masters's id 2026-416: read as a row of Munich (2026-308)"]);
    // with no event of that name in the file the row is dropped, and said to be
    const alone = eventsOf("ATP", [misfiled, row("F", a, b, rome), row("SF", a, c, rome)]);
    expect(alone.events.map((e) => `${e.slug}/${e.rows.length}`)).toEqual(["rome/2"]);
    expect(alone.notes[0]).toMatch(/left out \(no event of that name and level\)/);
  });

  it("fills a blank or broken country code from the player's nearest other row", () => {
    const x = (ioc: string) => ({ id: "x", ioc }), y = { id: "y", ioc: "ESP" };
    const rows = fillCountries([row("F", x(""), y, { date: 20260110 }), row("SF", x("RUS"), y, { date: 20260109 }), row("QF", x("2H"), y, { date: 20260801 }), row("R16", x("KAZ"), y, { date: 20260730 }), row("F", { id: "z", ioc: "" }, y)]);
    expect(rows.map((r) => r.winner.ioc)).toEqual(["RUS", "RUS", "KAZ", "KAZ", ""]);
  });

  it("gives the later of two events in one city and season a numbered slug, whatever the file order", () => {
    const a = { id: "a" }, b = { id: "b" };
    const second = row("F", a, b, { tourneyId: "2021-9002", tourneyName: "Adelaide", date: 20210222 });
    const first = row("F", a, b, { tourneyId: "2021-9001", tourneyName: "Adelaide", date: 20210104 });
    const other = row("F", a, b, { tourneyId: "2022-9001", tourneyName: "Adelaide", date: 20220103 });
    const slugs = (rows: typeof first[]) => Object.fromEntries(eventsOf("ATP", rows).events.map((e) => [e.tourneyId, e.slug]));
    expect(slugs([second, first, other])).toEqual({ "2021-9001": "adelaide", "2021-9002": "adelaide-2", "2022-9001": "adelaide" });
    expect(slugs([first, second, other])).toEqual(slugs([second, first, other]));
  });
});

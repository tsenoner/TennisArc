// @vitest-environment jsdom
// The tournament browser's HTML, read back as a page would hold it. What a season holds is read off the
// fixture manifest (fixtures/season.ts), not written down here.
import { describe, expect, it } from "vitest";
import { seasonIndex } from "../fixtures/season";
import { tierOf, type AvailableSlam, type SlamIndex, type Tour } from "../model";
import { availableYears, startDay, tourEventsForYear } from "../slams";
import { dateRange, renderBrowser, TIER_FILTERS, type BrowserModel } from "./browser";

const href = (d: { tour: Tour; year: number; slam: string }): string => `/${d.tour.toLowerCase()}/${d.year}/${d.slam}?x=1`;
const HERE = { tour: "ATP" as Tour, year: 2026, slam: "wimbledon" };
const model = (o: Partial<BrowserModel> = {}): BrowserModel =>
  ({ index: seasonIndex(), view: "season", tour: "ATP", year: 2026, tier: "all", here: HERE, href, ...o });
function dom(o: Partial<BrowserModel> = {}): HTMLElement {
  const el = document.createElement("div");
  el.innerHTML = renderBrowser(model(o));
  return el;
}
const all = <T extends Element = HTMLElement>(el: Element, sel: string): T[] => [...el.querySelectorAll<T>(sel)];
const text = (el: Element | null | undefined): string => (el?.textContent ?? "").trim();
const monthOf = (iso: string): string => new Date(`${iso}T00:00:00Z`).toLocaleString("en-GB", { month: "long", timeZone: "UTC" });
const one = (o: Partial<AvailableSlam>): AvailableSlam =>
  ({ tour: "ATP", year: 2026, slam: "doha", name: "Doha", surface: "Hard", status: "complete", generatedAt: "t", drawSize: 32, ...o });
const indexOf = (slams: AvailableSlam[]): SlamIndex => ({ schemaVersion: 2, generatedAt: "t", slams });

describe("a champion's name", () => {
  // Three capitals are no narrower than four letters ("DAR" is wider than "Dart" in the CI runner's font,
  // where the cut-text sweep found a box with a short form that could not fit it): no code for such a name.
  it("a family name of four letters or fewer is written once, with no shorter form; a longer one has its code", () => {
    const index = seasonIndex();
    const html = (champion: string) => {
      const i = { ...index, slams: index.slams.map((e) => (e.tour === "WTA" && e.slam === "guangzhou" ? { ...e, champion } : e)) };
      const el = document.createElement("div");
      el.innerHTML = renderBrowser({ index: i, view: "season", tour: "WTA", year: 2026, tier: "all", here: { tour: "ATP", year: 2026, slam: "wimbledon" }, href: () => "/" });
      return el.querySelector('a.tb-ev[data-slam="guangzhou"] .tb-state')!;
    };
    expect(html("Harriet Dart").querySelector(".fit")).toBeNull();
    expect(html("Harriet Dart").textContent).toBe("Dart");
    expect(html("Naomi Osaka").querySelector(".fit")!.getAttribute("data-short")).toBe("OSA");
  });
});

describe("dateRange", () => {
  it("writes a week inside one month with the month once", () => {
    expect(dateRange("2026-01-12", "2026-01-18")).toBe("12–18 Jan");
  });
  it("writes both months when the event runs across two", () => {
    expect(dateRange("2026-06-29", "2026-07-12")).toBe("29 Jun – 12 Jul");
    expect(dateRange("2026-12-28", "2027-01-03")).toBe("28 Dec – 3 Jan");
    expect(dateRange("2026-09-30", "2026-10-06")).toBe("30 Sep – 6 Oct"); // never "Sept": the same in every engine
  });
  it("writes one day for a first day alone, or a one-day event", () => {
    expect(dateRange("2026-01-12")).toBe("12 Jan");
    expect(dateRange("2026-01-12", "2026-01-12")).toBe("12 Jan");
  });
  it("reads the days as calendar days, whatever the viewer's zone", () => {
    expect(dateRange("2026-03-01", "2026-03-31")).toBe("1–31 Mar");
  });
});

describe("the dialog", () => {
  it("is a modal dialog with a name, a scrim that closes and a close button", () => {
    const el = dom();
    const dialog = el.querySelector('[role="dialog"]')!;
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(dialog.getAttribute("aria-label")).toBeTruthy();
    expect(el.querySelector('.tb-scrim[data-tb="close"]')).not.toBeNull();
    const close = el.querySelector<HTMLElement>('button.tb-close[data-tb="close"]')!;
    expect(close.getAttribute("aria-label")).toBe("Close");
  });
  it("has the two views and the two tours as pressed buttons, one of each pressed", () => {
    for (const view of ["season", "champions"] as const) for (const tour of ["ATP", "WTA"] as const) {
      const el = dom({ view, tour });
      expect(all(el, '[data-tb="view"]').map((b) => [b.dataset.view, b.getAttribute("aria-pressed")]))
        .toEqual([["season", String(view === "season")], ["champions", String(view === "champions")]]);
      expect(all(el, '[data-tb="view"]').map(text)).toEqual(["Season", "Grand Slam champions"]);
      expect(all(el, '[data-tb="tour"]').map((b) => [b.dataset.tour, b.getAttribute("aria-pressed")]))
        .toEqual([["ATP", String(tour === "ATP")], ["WTA", String(tour === "WTA")]]);
    }
  });
  it("says so in words when the tour has no draws at all", () => {
    const el = dom({ index: indexOf([one({ tour: "WTA" })]), tour: "ATP" });
    expect(text(el.querySelector(".tb-none"))).toMatch(/^No men’s draws yet\.$/);
    expect(el.querySelector("a")).toBeNull();
    expect(el.querySelector(".tb-rail")).toBeNull();
  });
  it("has no <select> anywhere: the rail is the year picker", () => {
    expect(dom().querySelector("select")).toBeNull();
    expect(dom({ view: "champions" }).querySelector("select")).toBeNull();
  });
});

describe("the season — the year rail", () => {
  const years = availableYears(seasonIndex(), "ATP").reverse(); // oldest first
  it("holds every year with a draw, oldest to newest", () => {
    const rail = dom().querySelector('.tb-rail[role="radiogroup"]')!;
    expect(rail.getAttribute("aria-label")).toBe("Year");
    expect(all(rail, '[role="radio"]').map(text)).toEqual(years.map(String));
    expect(years.length).toBeGreaterThan(10);
  });
  it("has exactly one chosen year, the only one in the tab order", () => {
    for (const year of [years[0], 2017, years[years.length - 1]]) {
      const radios = all(dom({ year }), '.tb-rail [role="radio"]');
      expect(radios.filter((r) => r.getAttribute("aria-checked") === "true").map(text)).toEqual([String(year)]);
      for (const r of radios) {
        const on = text(r) === String(year);
        expect(r.getAttribute("aria-checked")).toBe(String(on));
        expect(r.getAttribute("tabindex")).toBe(on ? "0" : "-1");
        expect(r.dataset.year).toBe(text(r));
      }
    }
  });
  it("marks the decade years, and only them", () => {
    const decades = all(dom(), ".tb-year.decade").map(text);
    expect(decades).toEqual(years.filter((y) => y % 10 === 0).map(String));
    expect(decades.length).toBeGreaterThan(0);
  });
  it("steps one year each way, and can't step past either end", () => {
    const steps = (year: number) => all<HTMLButtonElement>(dom({ year }), ".tb-step");
    const [prev, next] = steps(2017);
    expect([prev.getAttribute("aria-label"), next.getAttribute("aria-label")]).toEqual(["Previous year", "Next year"]);
    expect([prev.dataset.year, next.dataset.year]).toEqual(["2016", "2018"]);
    expect(prev.disabled || next.disabled).toBe(false);
    expect(steps(years[0]).map((b) => b.disabled)).toEqual([true, false]);
    expect(steps(years[years.length - 1]).map((b) => b.disabled)).toEqual([false, true]);
  });
  it("steps over a year the tour has no draw for", () => {
    const idx = indexOf([one({ year: 2019 }), one({ year: 2022 }), one({ year: 2026 })]);
    const [prev, next] = all(dom({ index: idx, year: 2022 }), ".tb-step");
    expect([prev.dataset.year, next.dataset.year]).toEqual(["2019", "2026"]);
  });
  it("is the other tour's years when the other tour is browsed", () => {
    const idx = indexOf([one({ tour: "WTA", year: 2024 }), one({ tour: "WTA", year: 2025 }), one({ year: 2026 })]);
    expect(all(dom({ index: idx, tour: "WTA", year: 2025 }), ".tb-year").map(text)).toEqual(["2024", "2025"]);
  });
});

describe("the season — its four Grand Slams", () => {
  it("is always four cells in calendar order", () => {
    for (const year of [2026, 2020, 2009]) {
      const cells = all(dom({ year }), ".tb-slams > li");
      expect(cells.map((li) => text(li.querySelector(".tb-slam-name .nm-full")))).toEqual(["Australian Open", "Roland Garros", "Wimbledon", "US Open"]);
      expect(cells.map((li) => li.querySelector(".tb-slam-name .fit")!.getAttribute("data-short"))).toEqual(["AO", "RG", "Wim", "USO"]);
    }
  });
  it("shows a missing one as words, never as a link (2020 had no Wimbledon)", () => {
    const cells = all(dom({ year: 2020 }), ".tb-slams > li");
    expect(cells.map((li) => !!li.querySelector("a"))).toEqual([true, true, false, true]);
    expect(text(cells[2].querySelector(".tb-state"))).toBe("No draw");
    expect(cells[2].querySelector("[href]")).toBeNull();
  });
  it("says a slam later than everything the tour has is not played yet", () => {
    const idx = indexOf(seasonIndex().slams.filter((s) => !(s.year === 2026 && s.slam === "us-open")).filter((s) => !s.tier || s.tier === "slam"));
    const cells = all(dom({ index: idx, year: 2026 }), ".tb-slams > li");
    expect(cells[3].querySelector("a")).toBeNull();
    expect(text(cells[3].querySelector(".tb-state"))).toBe("Not played yet");
  });
  it("names the champion by family name, once", () => {
    const idx = seasonIndex();
    const cells = all(dom({ index: idx, year: 2026 }), ".tb-slams > li");
    const champs = ["australian-open", "roland-garros", "wimbledon", "us-open"]
      .map((s) => idx.slams.find((e) => e.tour === "ATP" && e.year === 2026 && e.slam === s)!.champion!);
    cells.forEach((li, i) => {
      const family = champs[i].split(" ").slice(1).join(" "); // the fixture's champions are "Given Family"
      expect(text(li.querySelector(".tb-state"))).toBe(family);
      expect(li.querySelector("a")!.getAttribute("aria-label")).toContain(`won by ${champs[i]}`);
    });
  });
  it("reads View for a finished slam whose manifest entry names no champion", () => {
    const cells = all(dom({ year: 2019 }), ".tb-slams > li");
    expect(cells.map((li) => text(li.querySelector(".tb-state")))).toEqual(["View", "View", "View", "View"]);
    expect(cells.every((li) => li.querySelector("a[href]"))).toBe(true);
  });
  it("says a slam in play is in play, and an upcoming one when it starts if the manifest knows", () => {
    const idx = seasonIndex({ status: { "ATP:2026:wimbledon": "live", "ATP:2026:us-open": "upcoming", "ATP:2025:us-open": "upcoming" } });
    const state = (year: number) => all(dom({ index: idx, year }), ".tb-slams > li").map((li) => text(li.querySelector(".tb-state")));
    expect(state(2026).slice(2)).toEqual(["In play", "From 30 Aug"]);
    expect(state(2025)[3]).toBe("Upcoming");
    const live = dom({ index: idx, year: 2026 }).querySelector('a[data-slam="wimbledon"]')!;
    expect(live.getAttribute("aria-label")).toBe("Wimbledon 2026, in play");
    expect(live.querySelector(".live-dot")!.getAttribute("aria-hidden")).toBe("true"); // the words say it
  });
});

describe("the season — the rest of the calendar", () => {
  const idx = seasonIndex();
  const events = tourEventsForYear(idx, 2026, "ATP");

  it("lists every other tournament once, in the order they are played", () => {
    const rows = all<HTMLAnchorElement>(dom(), "a.tb-ev");
    expect(rows.map((a) => a.dataset.slam)).toEqual(events.map((e) => e.slam));
    expect(rows.map((a) => text(a.querySelector(".tb-name")))).toEqual(events.map((e) => e.name));
  });
  it("groups them under month headings, in calendar order", () => {
    const sections = all(dom(), ".tb-month");
    const months = [...new Set(events.map((e) => monthOf(startDay(e))))];
    expect(sections.map((s) => text(s.querySelector("h3")))).toEqual(months);
    for (const s of sections) {
      const month = text(s.querySelector("h3"));
      expect(all(s, "a.tb-ev").map((a) => a.dataset.slam)).toEqual(events.filter((e) => monthOf(startDay(e)) === month).map((e) => e.slam));
    }
  });
  it("gives each its dates, its tier as text, its surface as a word and its champion", () => {
    const row = dom().querySelector('a.tb-ev[data-slam="indian-wells"]')!;
    const e = events.find((x) => x.slam === "indian-wells")!;
    expect(text(row.querySelector(".tb-when"))).toBe(dateRange(e.start!, e.end));
    expect(text(row.querySelector(".tb-tier"))).toBe("1000");
    expect(text(row.querySelector(".tb-surface"))).toBe(e.surface);
    expect(text(row.querySelector(".tb-state"))).toBe(e.champion!.split(" ").pop());
    expect(row.getAttribute("aria-label")).toBe(`Indian Wells 2026, ATP 1000, ${e.surface}, ${dateRange(e.start!, e.end)}, won by ${e.champion}`);
    expect(text(dom().querySelector('a.tb-ev[data-slam="atp-finals"] .tb-tier'))).toBe("Finals");
  });
  it("offers the tier filters as pressed buttons, All first", () => {
    const chips = all(dom({ tier: "500" }), '.tb-tiers [data-tb="tier"]');
    expect(chips.map((c) => c.dataset.tier)).toEqual([...TIER_FILTERS]);
    expect(chips.map(text)).toEqual(["All", "1000", "500", "250"]);
    expect(chips.map((c) => c.getAttribute("aria-pressed"))).toEqual(["false", "false", "true", "false"]);
  });
  it("leaves only the chosen tier, still in calendar order and under its months", () => {
    for (const tier of ["1000", "500", "250"] as const) {
      const want = events.filter((e) => tierOf(e) === tier);
      expect(want.length).toBeGreaterThan(0);
      const el = dom({ tier });
      expect(all(el, "a.tb-ev").map((a) => a.dataset.slam)).toEqual(want.map((e) => e.slam));
      expect(all(el, "a.tb-ev .tb-tier").every((t) => text(t) === tier)).toBe(true);
      expect(all(el, ".tb-month h3").map(text)).toEqual([...new Set(want.map((e) => monthOf(startDay(e))))]);
      expect(all(el, ".tb-slams > li")).toHaveLength(4); // the Grand Slams stay
    }
  });
  it("says in words that a tier has none, and keeps the filters to go back with", () => {
    const el = dom({ index: indexOf([one({ tier: "250", start: "2026-02-16", end: "2026-02-22" })]), tier: "500" });
    expect(el.querySelector("a.tb-ev")).toBeNull();
    expect(text(el.querySelector(".tb-none"))).toBe("No 500 tournaments in 2026.");
    expect(all(el, '.tb-tiers [data-tb="tier"]')).toHaveLength(4);
  });
  it("says one plain line for a year that has only its Grand Slams, with no filters", () => {
    const el = dom({ year: 2019 });
    expect(text(el.querySelector(".tb-none"))).toBe("No other tournaments for 2019 yet.");
    expect(el.querySelector(".tb-tiers")).toBeNull();
    expect(el.querySelector(".tb-month")).toBeNull();
    expect(el.querySelector('[role="alert"]')).toBeNull(); // not an error
    expect(all(el, ".tb-slams > li")).toHaveLength(4);
  });
  it("shows an event in play and one still to come by their state, not a champion", () => {
    const st = seasonIndex({ status: { "ATP:2026:paris": "live", "ATP:2026:stockholm": "upcoming" } });
    const el = dom({ index: st });
    expect(text(el.querySelector('a.tb-ev[data-slam="paris"] .tb-state'))).toBe("In play");
    const start = st.slams.find((s) => s.tour === "ATP" && s.slam === "stockholm")!.start!;
    expect(text(el.querySelector('a.tb-ev[data-slam="stockholm"] .tb-state'))).toBe(`From ${dateRange(start)}`);
  });
  it("places an event without dates, and leaves its date cell empty rather than inventing one", () => {
    const el = dom({ index: indexOf([one({ tier: "250" })]) });
    const row = el.querySelector("a.tb-ev")!;
    expect(text(row.querySelector(".tb-when"))).toBe("");
    expect(row.getAttribute("aria-label")).toBe("Doha 2026, ATP 250, Hard, view the draw");
    expect(all(el, ".tb-month h3")).toHaveLength(1);
  });
  it("escapes a name from the manifest, in the text and in the attributes", () => {
    const name = 'A <b>& "B"';
    const el = dom({ index: indexOf([one({ slam: "a-b", name, tier: "250", start: "2026-02-16", champion: "<i>Given</i> O'<u>Family" })]) });
    const row = el.querySelector("a.tb-ev")!;
    expect(el.querySelector("b, i, u")).toBeNull();
    expect(text(row.querySelector(".tb-name"))).toBe(name);
    expect(row.getAttribute("aria-label")).toContain(name);
    expect(row.getAttribute("aria-label")).toContain("won by <i>Given</i> O'<u>Family");
  });
});

describe("the links", () => {
  it("are real links to what href() returned, and say which draw they are", () => {
    for (const o of [{}, { view: "champions" as const }, { year: 2012 }, { tour: "WTA" as Tour }]) {
      const links = all<HTMLAnchorElement>(dom(o), "a");
      expect(links.length).toBeGreaterThan(3);
      for (const a of links) {
        const d = { tour: a.dataset.tour as Tour, year: Number(a.dataset.year), slam: a.dataset.slam! };
        expect(a.dataset.tb).toBe("draw");
        expect(a.getAttribute("href")).toBe(href(d));
        expect(d.tour).toBe(o.tour ?? "ATP");
        expect(a.getAttribute("aria-label")).toBeTruthy();
        expect(text(a)).not.toMatch(/→|›|»/); // no arrows on links
      }
    }
  });
  it("mark the draw on screen, and only it", () => {
    const current = (o: Partial<BrowserModel>) => all(dom(o), '[aria-current="page"]').map((a) => `${a.dataset.tour}:${a.dataset.year}:${a.dataset.slam}`);
    expect(current({})).toEqual(["ATP:2026:wimbledon"]);
    expect(current({ view: "champions" })).toEqual(["ATP:2026:wimbledon"]);
    expect(current({ here: { tour: "ATP", year: 2026, slam: "indian-wells" } })).toEqual(["ATP:2026:indian-wells"]);
    expect(current({ here: { tour: "ATP", year: 2026, slam: "indian-wells" }, tier: "1000" })).toEqual(["ATP:2026:indian-wells"]);
  });
  it("mark nothing when the season, the tier or the tour on show does not hold the draw on screen", () => {
    const current = (o: Partial<BrowserModel>) => all(dom(o), "[aria-current]");
    expect(current({ year: 2025 })).toEqual([]);
    expect(current({ tour: "WTA" })).toEqual([]);
    expect(current({ tour: "WTA", view: "champions" })).toEqual([]);
    expect(current({ here: { tour: "ATP", year: 2026, slam: "indian-wells" }, tier: "250" })).toEqual([]);
  });
});

describe("the Grand Slam champions", () => {
  const idx = seasonIndex();
  const years = availableYears(idx, "ATP"); // newest first
  const board = (o: Partial<BrowserModel> = {}) => dom({ view: "champions", ...o }).querySelector("table.tb-board")!;

  it("is a table with a row a year, newest first", () => {
    const rows = all(board(), "tbody tr");
    expect(rows.map((r) => text(r.querySelector('th[scope="row"]')))).toEqual(years.map(String));
    expect(text(board().querySelector("caption"))).toMatch(/^Grand Slam champions, men/);
    expect(text(board({ tour: "WTA" }).querySelector("caption"))).toMatch(/^Grand Slam champions, women/);
  });
  it("has the year and the four slams as column headers, each slam in both forms", () => {
    const heads = all(board(), 'thead th[scope="col"]');
    expect(heads).toHaveLength(5);
    expect(text(heads[0])).toBe("Year");
    expect(heads.slice(1).map((h) => text(h.querySelector(".nm-full")))).toEqual(["Australian Open", "Roland Garros", "Wimbledon", "US Open"]);
    expect(heads.slice(1).map((h) => h.querySelector(".fit")!.getAttribute("data-short"))).toEqual(["AO", "RG", "Wim", "USO"]);
    expect(heads.slice(1).map(text)).toEqual(["Australian Open", "Roland Garros", "Wimbledon", "US Open"]); // said once
  });
  it("has four cells in every row: a link for each edition there is", () => {
    for (const row of all(board(), "tbody tr")) {
      const year = Number(text(row.querySelector("th")));
      const cells = all(row, "td");
      expect(cells).toHaveLength(4);
      cells.forEach((td, i) => {
        const slam = ["australian-open", "roland-garros", "wimbledon", "us-open"][i];
        const has = idx.slams.some((s) => s.tour === "ATP" && s.year === year && s.slam === slam);
        const a = td.querySelector<HTMLAnchorElement>("a");
        expect(!!a, `${slam} ${year}`).toBe(has);
        if (a) expect([a.dataset.year, a.dataset.slam]).toEqual([String(year), slam]);
      });
    }
  });
  it("shows an edition that never was as a dash that is not a link, and says why to a screen reader", () => {
    const row = all(board(), "tbody tr").find((r) => text(r.querySelector("th")) === "2020")!;
    const cell = all(row, "td")[2];
    expect(cell.querySelector("a, [href], button")).toBeNull();
    expect(text(cell)).toBe("–");
    const gap = cell.querySelector('[role="img"]')!;
    expect(gap.getAttribute("aria-label")).toBe("No draw");
  });
  it("names each champion by family name once, in full to a screen reader", () => {
    const row = all(board(), "tbody tr")[0];
    expect(text(row.querySelector("th"))).toBe("2026");
    all<HTMLAnchorElement>(row, "td a").forEach((a) => {
      const champ = idx.slams.find((s) => s.tour === "ATP" && s.year === 2026 && s.slam === a.dataset.slam)!.champion!;
      expect(text(a)).toBe(champ.split(" ").slice(1).join(" "));
      expect(a.getAttribute("aria-label")).toMatch(new RegExp(`2026, won by ${champ}$`));
    });
  });
  it("carries a long family name's shorter forms as attributes, never as more text", () => {
    const long = indexOf([one({ slam: "wimbledon", name: "Wimbledon", champion: "Felix Auger-Aliassime" }), one({ slam: "us-open", name: "US Open", champion: "Marketa Vondrousova" })]);
    const cells = all(board({ index: long }), "tbody td a");
    expect(cells.map(text)).toEqual(["Auger-Aliassime", "Vondrousova"]);
    expect(cells[0].querySelector("[data-short]")!.getAttribute("data-short")).toBe("A-Aliassime");
    expect(cells[0].querySelector("[data-shorter]")!.getAttribute("data-shorter")).toBe("AUG");
    expect(cells[1].querySelector("[data-short]")!.getAttribute("data-short")).toBe("VON");
  });
  it("shows an edition without a champion as a link all the same: View, in play, or when it starts", () => {
    const st = seasonIndex({ status: { "ATP:2026:us-open": "live", "ATP:2025:us-open": "upcoming" } });
    const cellsOf = (year: string) => all(all(board({ index: st }), "tbody tr").find((r) => text(r.querySelector("th")) === year)!, "td");
    expect(cellsOf("2019").map(text)).toEqual(["View", "View", "View", "View"]);
    expect(cellsOf("2019").every((td) => td.querySelector("a[href]"))).toBe(true);
    expect(text(cellsOf("2026")[3])).toBe("In play");
    expect(cellsOf("2026")[3].querySelector("a[href]")).not.toBeNull();
    expect(text(cellsOf("2025")[3])).toBe("Upcoming");
  });
  it("holds no tour event, no rail and no tier filter", () => {
    const el = dom({ view: "champions" });
    expect(el.querySelector(".tb-ev, .tb-rail, .tb-tiers, .tb-slams")).toBeNull();
    expect(all(el, "a").every((a) => ["australian-open", "roland-garros", "wimbledon", "us-open"].includes(a.dataset.slam!))).toBe(true);
  });
});

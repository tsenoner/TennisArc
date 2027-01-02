// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import type { SlamIndex } from "../model";
import { renderControls, renderLegend, renderLensBar } from "./controls";

describe("renderControls slam switcher", () => {
  const index: SlamIndex = {
    schemaVersion: 2, generatedAt: "t",
    slams: [
      { tour: "ATP", year: 2026, slam: "roland-garros", name: "Roland Garros", surface: "Clay", status: "complete", generatedAt: "t", drawSize: 128 },
      { tour: "ATP", year: 2026, slam: "wimbledon", name: "Wimbledon", surface: "Grass", status: "live", generatedAt: "t", drawSize: 128 },
    ],
  };
  const html = renderControls({ tour: "ATP", theme: "dark", index, year: 2026, slam: "wimbledon" });

  it("renders a slam segment per slot with the active one marked", () => {
    expect(html).toContain('data-action="slam"');
    expect(html).toContain('data-slam="wimbledon"');
    const el = document.createElement("div");
    el.innerHTML = html;
    expect([...el.querySelectorAll<HTMLElement>(".slam.active")].map((b) => b.dataset.slam)).toEqual(["wimbledon"]);
  });
  it("disables a slot with no data for the year", () => {
    expect(html).toMatch(/data-slam="australian-open"[^>]*disabled/);
  });
  it("shows all four slams of the year, and says why one can't be opened", () => {
    const el = document.createElement("div");
    el.innerHTML = renderControls({ tour: "ATP", theme: "dark", index, year: 2026, slam: "wimbledon", slamOpen: true });
    const menu = [...el.querySelectorAll<HTMLButtonElement>(".dd-pop .slam")];
    expect(menu.map((b) => b.dataset.slam)).toEqual(["australian-open", "roland-garros", "wimbledon", "us-open"]);
    const note = (b: Element) => b.querySelector(".slam-note")?.textContent ?? null;
    // later than every draw the tour has: still to come. Earlier than one: a gap, not a promise.
    expect(menu.map((b) => [b.disabled, note(b)])).toEqual([[true, "No draw"], [false, null], [false, null], [true, "Not played yet"]]);
    // the bar has no line for it: there the reason is the button's tooltip, and its name to a screen reader
    const bar = el.querySelector<HTMLButtonElement>('.slam-switch [data-slam="us-open"]')!;
    expect(bar.title).toBe("Not played yet");
    expect(bar.textContent).toBe("US Open, Not played yet");
    expect(el.querySelector('.slam-switch [data-slam="wimbledon"]')!.hasAttribute("title")).toBe(false);
  });
  it("calls no slam of an earlier year not played yet, whatever the tour's latest draw is", () => {
    const el = document.createElement("div");
    el.innerHTML = renderControls({ tour: "ATP", theme: "dark", index: { ...index, slams: [...index.slams,
      { ...index.slams[0], year: 2025, slam: "us-open", name: "US Open" }] }, year: 2025, slam: "us-open", slamOpen: true });
    expect([...el.querySelectorAll(".dd-pop .slam-note")].map((n) => n.textContent)).toEqual(["No draw", "No draw", "No draw"]);
  });
  it("renders a year stepper", () => {
    expect(html).toContain('data-action="year"');
    expect(html).toContain("2026");
  });
});

describe("renderControls", () => {
  const index: SlamIndex = {
    schemaVersion: 2, generatedAt: "t",
    slams: [{ tour: "ATP", year: 2026, slam: "wimbledon", name: "Wimbledon", surface: "Grass", status: "live", generatedAt: "t", drawSize: 128 }],
  };
  const at = (o: object = {}) => {
    const el = document.createElement("div");
    el.innerHTML = renderControls({ tour: "ATP", theme: "dark", index, year: 2026, slam: "wimbledon", ...o });
    return el;
  };

  it("marks the active tour, and every icon-only button has a name", () => {
    const el = at({ tour: "WTA" });
    expect(el.querySelector('[data-action="tour"].active')!.textContent).toBe("WTA");
    for (const b of el.querySelectorAll("button")) {
      expect(b.textContent!.trim() || b.getAttribute("aria-label"), b.outerHTML).toBeTruthy();
    }
  });

  it("offers Find a player first among the tools, named in words whether or not they show", () => {
    const find = at().querySelector(".tools button")!;
    expect(find.getAttribute("data-action")).toBe("find-player");
    expect(find.getAttribute("aria-label")).toBe("Find a player");
    expect(find.getAttribute("aria-haspopup")).toBe("dialog");
    expect(find.querySelector(".find-btn-words")!.textContent).toBe("Find a player");
    expect(find.querySelector("svg.icon")).not.toBeNull();
  });

  it("folds the same draw picker into a menu for narrow screens, named for the draw it shows", () => {
    const trigger = at().querySelector('[data-action="toggle-menu"]')!;
    // Both forms are always there, each whole (the year and the chevron with it): the stylesheet shows the
    // full one whenever it fits. The short one comes first, which is what lets it take the line when the
    // full one wraps away, and a screen reader never hears it.
    const [short, full] = trigger.querySelector(".dd-now")!.children;
    expect([short.className, short.textContent, short.getAttribute("aria-hidden")]).toEqual(["nm-short", "Wim 2026", "true"]);
    expect([full.className, full.textContent, full.getAttribute("aria-hidden")]).toEqual(["nm-full", "Wimbledon 2026", null]);
    expect(trigger.querySelectorAll(".dd-now > * > svg.icon")).toHaveLength(2);
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(at().querySelector('[role="menu"]')).toBeNull();
    const open = at({ slamOpen: true });
    expect(open.querySelector('[data-action="toggle-menu"]')!.getAttribute("aria-expanded")).toBe("true");
    expect(open.querySelectorAll('.dd-pop [data-action="slam"]')).toHaveLength(4);
    expect(open.querySelectorAll('.dd-pop [data-action="year"]')).toHaveLength(2);
  });

  it("gives the menu's items menu roles, and the bar's none", () => {
    const open = at({ slamOpen: true });
    expect(open.querySelector('.dd-pop [data-slam="wimbledon"]')!.getAttribute("role")).toBe("menuitemradio");
    expect(open.querySelector('.dd-pop [data-slam="wimbledon"]')!.getAttribute("aria-checked")).toBe("true");
    expect(open.querySelector('.dd-pop [data-action="year"]')!.getAttribute("role")).toBe("menuitem");
    expect(open.querySelector('.only-wide [role^="menuitem"]')).toBeNull();
  });

  it("offers no picker before the manifest is in", () => {
    expect(at({ index: undefined }).querySelector('[data-action="toggle-menu"]')).toBeNull();
  });
});

describe("renderLensBar", () => {
  it("names the three lenses and marks the active one", () => {
    const html = renderLensBar("seed");
    for (const name of ["Court time", "Seeds", "Nations"]) expect(html).toContain(name);
    expect(html).toMatch(/data-dim="seed"[^>]*aria-pressed="true"|aria-pressed="true"[^>]*data-dim="seed"/);
  });
});

describe("renderLegend", () => {
  it("keys the colours of the lens on show, and unplayed matches only when there are some", () => {
    expect(renderLegend("time")).toContain("Under 3h");
    expect(renderLegend("seed")).toContain("17–32");
    for (const dim of ["time", "seed", "country"] as const) {
      expect(renderLegend(dim, "seed", true)).toContain("Not played yet");
      expect(renderLegend(dim, "seed", false)).not.toContain("Not played yet");
    }
  });

  /** The key as a fan reads it: each swatch's class beside its words, in order. */
  const keyOf = (html: string): [string, string][] => {
    const el = document.createElement("div");
    el.innerHTML = html;
    return [...el.querySelectorAll(".legend-key")].map((k) => [k.querySelector("i")?.className ?? "", k.textContent ?? ""]);
  };

  it("court time: five swatches, least to most, each with its hours for the tour on screen", () => {
    expect(keyOf(renderLegend("time", "seed", true, "ATP"))).toEqual([
      ["legend-step t1", "Under 3h"], ["legend-step t2", "3 to 6h"], ["legend-step t3", "6 to 10h"],
      ["legend-step t4", "10 to 15h"], ["legend-step t5", "15h+"], ["legend-pending", "Not played yet"],
    ]);
    expect(keyOf(renderLegend("time", "seed", false, "WTA")).map(([, words]) => words))
      .toEqual(["Under 2h", "2 to 4h", "4 to 6h", "6 to 9h", "9h+"]);
    // what the hours measure reaches a screen reader, which can't see the lens switch above
    expect(renderLegend("time")).toContain(`<span class="sr-only">Hours on court so far: </span>`);
  });

  it("court time, one match at a time: the same five swatches, each with the length of a match it stands for", () => {
    expect(keyOf(renderLegend("time", "seed", true, "ATP", "match"))).toEqual([
      ["legend-step t1", "Under 1h30"], ["legend-step t2", "1h30 to 2h30"], ["legend-step t3", "2h30 to 3h30"],
      ["legend-step t4", "3h30 to 4h30"], ["legend-step t5", "4h30+"], ["legend-pending", "Not played yet"],
    ]);
    expect(keyOf(renderLegend("time", "seed", false, "WTA", "match")).map(([, words]) => words))
      .toEqual(["Under 1h", "1h to 1h30", "1h30 to 2h", "2h to 2h30", "2h30+"]);
    expect(renderLegend("time", "seed", false, "ATP", "match")).toContain(`<span class="sr-only">Length of each match: </span>`);
    // said or not, the summed key is the one it always was; and the mode is the court-time lens's alone
    expect(renderLegend("time", "seed", true, "ATP", "total")).toBe(renderLegend("time", "seed", true, "ATP"));
    expect(renderLegend("seed", "seed", true, "ATP", "match")).toBe(renderLegend("seed", "seed", true, "ATP"));
  });

  it("seeds: four swatches, best band first, each pointing at its own step of the ramp", () => {
    expect(keyOf(renderLegend("seed", "seed", false))).toEqual([
      ["", "Seed"], ["legend-step s4", "1–4"], ["legend-step s3", "5–8"], ["legend-step s2", "9–16"], ["legend-step s1", "17–32"],
    ]);
    expect(keyOf(renderLegend("seed", "elo", false))[0]).toEqual(["", "Elo rank"]);
  });

  it("never shows a swatch without words, and hides the swatch itself from screen readers", () => {
    for (const dim of ["time", "seed", "country"] as const) {
      const el = document.createElement("div");
      el.innerHTML = renderLegend(dim, "seed", true, "WTA");
      for (const i of el.querySelectorAll("i")) {
        expect(i.getAttribute("aria-hidden")).toBe("true");
        expect(i.parentElement!.textContent!.trim()).not.toBe("");
      }
    }
  });
});

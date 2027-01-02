// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import type { SlamIndex } from "../model";
import { renderControls, renderLegend, renderLensBar } from "./controls";

describe("renderControls draw title", () => {
  const index: SlamIndex = {
    schemaVersion: 2, generatedAt: "t",
    slams: [
      { tour: "ATP", year: 2026, slam: "roland-garros", name: "Roland Garros", surface: "Clay", status: "complete", generatedAt: "t", drawSize: 128 },
      { tour: "ATP", year: 2026, slam: "wimbledon", name: "Wimbledon", surface: "Grass", status: "live", generatedAt: "t", drawSize: 128 },
      { tour: "ATP", year: 2026, slam: "indian-wells", name: "Indian Wells", surface: "Hard", status: "complete", generatedAt: "t", drawSize: 96, tier: "1000" },
    ],
  };
  const at = (slam: string) => {
    const el = document.createElement("div");
    el.innerHTML = renderControls({ tour: "ATP", theme: "dark", index, year: 2026, slam });
    return el;
  };

  it("is the one way to another draw: no bar of slams, no year stepper, no menu in the header", () => {
    const el = at("wimbledon");
    expect(el.querySelectorAll('[data-action="browse"]')).toHaveLength(1);
    expect(el.querySelector('[data-action="slam"], [data-action="year"], [data-slam], [role="menu"], .tb')).toBeNull();
  });
  it("names a tour event by the manifest's name, which has no short form of its own", () => {
    const [short, full] = at("indian-wells").querySelector(".dd-now")!.children;
    expect([short.textContent, full.textContent]).toEqual(["Indian Wells 2026", "Indian Wells 2026"]);
  });
  it("offers no title while the draw is not resolved", () => {
    const el = document.createElement("div");
    el.innerHTML = renderControls({ tour: "ATP", theme: "dark", index });
    expect(el.querySelector('[data-action="browse"]')).toBeNull();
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

  it("titles the draw on screen with a button that opens the tournament browser, in both forms", () => {
    const trigger = at().querySelector('[data-action="browse"]')!;
    // Both forms are always there, each whole (the year and the chevron with it): the stylesheet shows the
    // full one whenever it fits. The short one comes first, which is what lets it take the line when the
    // full one wraps away, and a screen reader never hears it.
    const [short, full] = trigger.querySelector(".dd-now")!.children;
    expect([short.className, short.textContent, short.getAttribute("aria-hidden")]).toEqual(["nm-short", "Wim 2026", "true"]);
    expect([full.className, full.textContent, full.getAttribute("aria-hidden")]).toEqual(["nm-full", "Wimbledon 2026", null]);
    expect(trigger.querySelectorAll(".dd-now > * > svg.icon")).toHaveLength(2);
    expect(trigger.matches("button.dd-trig")).toBe(true);
    expect(trigger.getAttribute("aria-haspopup")).toBe("dialog");
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
  });

  it("says so on the title while the browser is open; the browser itself is not the header's", () => {
    const open = at({ browserOpen: true });
    expect(open.querySelector('[data-action="browse"]')!.getAttribute("aria-expanded")).toBe("true");
    expect(open.querySelector('[role="dialog"], [role="menu"]')).toBeNull();
  });

  it("offers no title before the manifest is in", () => {
    expect(at({ index: undefined }).querySelector('[data-action="browse"]')).toBeNull();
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

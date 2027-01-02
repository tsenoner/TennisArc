// @vitest-environment jsdom
// The tournament browser as a dialog: driven directly through createBrowser(), with the app stood in for by
// a root that holds the title button, a header redraw and a `go` that only records where it was sent.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { seasonIndex } from "../fixtures/season";
import type { SlamIndex } from "../model";
import { availableYears, pickDefaultSlam } from "../slams";
import { createBrowser, type TournamentBrowser } from "./browser";
import { initialState, type AppState, type DrawRef } from "./state";

let root: HTMLElement, state: AppState, ac: AbortController, browser: TournamentBrowser;
let drawHeader: ReturnType<typeof vi.fn>, go: ReturnType<typeof vi.fn<(d: DrawRef) => void>>;
const trigger = () => root.querySelector<HTMLElement>('[data-action="browse"]')!;
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
const $ = <T extends HTMLElement = HTMLElement>(sel: string) => dialog()!.querySelector<T>(sel)!;
const all = (sel: string) => [...dialog()!.querySelectorAll<HTMLElement>(sel)];
const active = () => document.activeElement as HTMLElement;
const chosenYear = () => $('.tb-year[aria-checked="true"]').textContent;
const press = (el: HTMLElement, init: MouseEventInit = {}) =>
  el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ...init }));
const key = (k: string, init: KeyboardEventInit = {}, on: EventTarget = active()) => {
  const e = new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...init });
  on.dispatchEvent(e);
  return e;
};

function mount(index: SlamIndex = seasonIndex(), draw: DrawRef = { tour: "ATP", year: 2026, slam: "wimbledon" }): void {
  root = document.createElement("div");
  root.innerHTML = `<button data-action="browse">Wimbledon 2026</button><button class="other">Other</button>`;
  document.body.appendChild(root);
  state = Object.assign(initialState({}, "dark"), { index, ...draw });
  ac = new AbortController();
  drawHeader = vi.fn();
  go = vi.fn<(d: DrawRef) => void>();
  browser = createBrowser({ root, state, signal: ac.signal, drawHeader, go });
}
beforeEach(() => mount());
afterEach(() => { ac.abort(); document.body.replaceChildren(); });

describe("opening", () => {
  it("puts the dialog in the page outside the app, and the app out of reach behind it", () => {
    expect(dialog()).toBeNull();
    trigger().focus();
    browser.toggle();
    expect(dialog()).not.toBeNull();
    expect(root.contains(dialog())).toBe(false);
    expect(document.body.contains(dialog())).toBe(true);
    expect(root.hasAttribute("inert")).toBe(true);
    expect(state.browserOpen).toBe(true);
    expect(drawHeader).toHaveBeenCalledTimes(1); // the title says it is open
  });
  it("lands on the season of the draw on screen, with that draw under the keyboard", () => {
    browser.toggle();
    expect($('[data-tb="view"][aria-pressed="true"]').dataset.view).toBe("season");
    expect($('[data-tb="tour"][aria-pressed="true"]').dataset.tour).toBe("ATP");
    expect(chosenYear()).toBe("2026");
    const here = $('[aria-current="page"]');
    expect([here.dataset.tour, here.dataset.year, here.dataset.slam]).toEqual(["ATP", "2026", "wimbledon"]);
    expect(active()).toBe(here);
  });
  it("lands on a tour event's own line when that is the draw on screen", () => {
    ac.abort(); document.body.replaceChildren();
    mount(seasonIndex(), { tour: "WTA", year: 2026, slam: "doha" });
    browser.toggle();
    expect($('[data-tb="tour"][aria-pressed="true"]').dataset.tour).toBe("WTA");
    expect(active().matches('a.tb-ev[data-slam="doha"][aria-current="page"]')).toBe(true);
  });
  it("starts again from the draw on screen every time: what was chosen last time is not kept", () => {
    browser.toggle();
    press($('[data-tb="view"][data-view="champions"]'));
    press($('[data-tb="tour"][data-tour="WTA"]'));
    browser.toggle();
    expect(dialog()).toBeNull();
    browser.toggle();
    expect($('[data-tb="view"][aria-pressed="true"]').dataset.view).toBe("season");
    expect($('[data-tb="tour"][aria-pressed="true"]').dataset.tour).toBe("ATP");
    expect($('[data-tb="tier"][aria-pressed="true"]').dataset.tier).toBe("all");
  });
  it("does nothing before the manifest has arrived", () => {
    state.index = undefined;
    browser.toggle();
    expect(dialog()).toBeNull();
    expect(state.browserOpen).toBe(false);
    expect(root.hasAttribute("inert")).toBe(false);
  });
});

describe("closing", () => {
  const closed = () => {
    expect(dialog()).toBeNull();
    expect(document.querySelector(".tb-scrim")).toBeNull();
    expect(state.browserOpen).toBe(false);
    expect(root.hasAttribute("inert")).toBe(false);
  };
  it("Escape closes it, hands focus back to the title, and goes no further", () => {
    const later = vi.fn();
    window.addEventListener("keydown", later, { signal: ac.signal }); // the app's own Escape (it would close the card)
    browser.toggle();
    const e = key("Escape");
    closed();
    expect(active()).toBe(trigger());
    expect(e.defaultPrevented).toBe(true);
    expect(later).not.toHaveBeenCalled();
    expect(drawHeader).toHaveBeenCalledTimes(2); // and the title says it is closed
  });
  it("Escape is the browser's wherever focus sits, and nobody's once it is closed", () => {
    const later = vi.fn();
    window.addEventListener("keydown", later, { signal: ac.signal });
    browser.toggle();
    key("Escape", {}, document.body);
    closed();
    key("Escape", {}, document.body);
    expect(later).toHaveBeenCalledTimes(1);
  });
  it("the close button and a press outside (the scrim) close it and give focus back", () => {
    for (const sel of ["button.tb-close", ".tb-scrim"]) {
      browser.toggle();
      press(document.querySelector<HTMLElement>(sel)!);
      closed();
      expect(active()).toBe(trigger());
    }
  });
  it("toggle() closes an open one and gives focus back", () => {
    browser.toggle(); browser.toggle();
    closed();
    expect(active()).toBe(trigger());
  });
  it("Back or Forward closes it without moving focus", () => {
    browser.toggle();
    const other = root.querySelector<HTMLElement>(".other")!;
    window.dispatchEvent(new PopStateEvent("popstate"));
    closed();
    expect(active()).not.toBe(trigger());
    expect(other.isConnected).toBe(true);
  });
  it("unmounting the app takes the dialog and the inert with it", () => {
    browser.toggle();
    ac.abort();
    closed();
    expect(document.body.querySelector('[role="dialog"], .tb-scrim')).toBeNull();
  });
});

describe("picking a draw", () => {
  it("a plain press opens that draw in the app and closes the browser", () => {
    browser.toggle();
    const link = $('a.tb-ev[data-slam="indian-wells"]');
    const e = new MouseEvent("click", { bubbles: true, cancelable: true });
    link.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(true); // the app goes there itself: no page load
    expect(go).toHaveBeenCalledTimes(1);
    expect(go).toHaveBeenCalledWith({ tour: "ATP", year: 2026, slam: "indian-wells" });
    expect(dialog()).toBeNull();
    expect(root.hasAttribute("inert")).toBe(false);
    expect(active()).toBe(trigger());
  });
  it("is closed before the app is sent, so the app redraws a page that can be reached", () => {
    browser.toggle();
    go.mockImplementation(() => { expect(state.browserOpen).toBe(false); expect(root.hasAttribute("inert")).toBe(false); });
    press($('a.tb-slam[data-slam="roland-garros"]'));
    expect(go).toHaveBeenCalledWith({ tour: "ATP", year: 2026, slam: "roland-garros" });
  });
  it("goes to the tour and the year that were browsed, from the champions too", () => {
    browser.toggle();
    press($('[data-tb="tour"][data-tour="WTA"]'));
    press($('[data-tb="view"][data-view="champions"]'));
    press($('a.tb-cell[data-year="2014"][data-slam="us-open"]'));
    expect(go).toHaveBeenCalledWith({ tour: "WTA", year: 2014, slam: "us-open" });
  });
  it("leaves a press meant for a new tab or a copy to the link: nothing opens here and the browser stays", () => {
    browser.toggle();
    // jsdom would try to follow the link; note whether the browser stopped it, then stop it here
    const seen: boolean[] = [];
    document.addEventListener("click", (e) => { seen.push(e.defaultPrevented); e.preventDefault(); }, { signal: ac.signal });
    const link = () => $('a.tb-ev[data-slam="indian-wells"]');
    for (const init of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { altKey: true }, { button: 1 }]) press(link(), init);
    expect(seen).toEqual([false, false, false, false, false]);
    expect(go).not.toHaveBeenCalled();
    expect(dialog()).not.toBeNull();
    expect(state.browserOpen).toBe(true);
  });
  it("every draw's link is built for the lens on screen", () => {
    state.colorDim = "seed"; state.seedSort = "elo";
    browser.toggle();
    expect($('a.tb-ev[data-slam="indian-wells"]').getAttribute("href")).toBe("/atp/2026/indian-wells?view=seed&sub=elo");
    expect($('a.tb-slam[data-slam="us-open"]').getAttribute("href")).toBe("/atp/2026/us-open?view=seed&sub=elo");
  });
});

describe("choosing inside it", () => {
  beforeEach(() => browser.toggle());

  it("a view, a tour and a tier redraw it with that choice pressed", () => {
    press($('[data-tb="view"][data-view="champions"]'));
    expect($('[data-tb="view"][aria-pressed="true"]').dataset.view).toBe("champions");
    expect(dialog()!.querySelector("table.tb-board")).not.toBeNull();
    press($('[data-tb="view"][data-view="season"]'));
    press($('[data-tb="tier"][data-tier="500"]'));
    expect($('[data-tb="tier"][aria-pressed="true"]').dataset.tier).toBe("500");
    expect(all("a.tb-ev .tb-tier").map((t) => t.textContent)).toSatisfy((tiers: string[]) => tiers.length > 0 && tiers.every((t) => t === "500"));
    press($('[data-tb="tour"][data-tour="WTA"]'));
    expect($('[data-tb="tour"][aria-pressed="true"]').dataset.tour).toBe("WTA");
    expect(all("a").every((a) => a.dataset.tour === "WTA")).toBe(true);
    expect(go).not.toHaveBeenCalled(); // browsing is not going
    expect(state.tour).toBe("ATP");
  });
  it("keeps focus on the control that was pressed, through the redraw", () => {
    for (const sel of ['[data-tb="view"][data-view="champions"]', '[data-tb="view"][data-view="season"]', '[data-tb="tour"][data-tour="WTA"]',
      '[data-tb="tier"][data-tier="250"]', '[data-tb="tier"][data-tier="all"]', '[data-tb="tour"][data-tour="ATP"]']) {
      const before = $(sel);
      before.focus();
      press(before);
      expect(before.isConnected, sel).toBe(false); // it was drawn again
      expect(active(), sel).toBe($(sel));
      expect(active().dataset.fk, sel).toBe(before.dataset.fk);
    }
  });
  it("keeps focus on a pressed control that the engine did not focus itself (Safari does not focus a pressed button)", () => {
    expect(active().matches('[aria-current="page"]')).toBe(true); // where opening left it
    press($('[data-tb="tier"][data-tier="500"]'));
    expect(active().dataset.fk ?? active().className).toBe("tier-500");
    press($('[data-tb="view"][data-view="champions"]'));
    expect(active().dataset.fk ?? active().className).toBe("view-champions");
  });
  it("a year pressed on the rail becomes the chosen one and holds the focus", () => {
    press($('.tb-year[data-year="2019"]'));
    expect(chosenYear()).toBe("2019");
    expect(active()).toBe($('.tb-year[aria-checked="true"]'));
    expect(dialog()!.querySelector(".tb-none")!.textContent).toContain("2019");
  });
  it("the step buttons move one year and keep the focus while there is a year to step to", () => {
    const prev = () => $('.tb-step[data-fk="step-left"]');
    prev().focus(); press(prev());
    expect(chosenYear()).toBe("2025");
    expect(active()).toBe(prev());
    press(prev());
    expect(chosenYear()).toBe("2024");
    const next = () => $('.tb-step[data-fk="step-right"]');
    next().focus(); press(next()); press(next());
    expect(chosenYear()).toBe("2026");
    expect((next() as HTMLButtonElement).disabled).toBe(true);
    expect(dialog()!.contains(active())).toBe(true); // the step is gone: focus stays in the dialog, not on <body>
    press(next()); // and a press on it does nothing
    expect(chosenYear()).toBe("2026");
  });
  it("the tour that has no draw for the season on show falls to its own default season", () => {
    ac.abort(); document.body.replaceChildren();
    const index = seasonIndex();
    index.slams = index.slams.filter((s) => !(s.tour === "WTA" && s.year === 2026));
    mount(index);
    browser.toggle();
    press($('[data-tb="tour"][data-tour="WTA"]'));
    const fallback = pickDefaultSlam(index, "WTA")!.year;
    expect(fallback).not.toBe(2026);
    expect(chosenYear()).toBe(String(fallback));
    expect(all(".tb-year").map((y) => y.textContent)).toEqual(availableYears(index, "WTA").reverse().map(String));
    press($('[data-tb="tour"][data-tour="ATP"]')); // and back: the men have that season too, so it stays
    expect(chosenYear()).toBe(String(fallback));
  });
});

// jsdom lays nothing out, so the rail is given a size here: years 48px wide and 2px apart on a line that
// holds six of them, which is what the controller reads to place the chosen year.
describe("the rail's place", () => {
  const YEAR = 48, GAP = 2, RAIL = 6 * (YEAR + GAP) - GAP;
  const years = availableYears(seasonIndex(), "ATP").reverse();
  const FULL = years.length * (YEAR + GAP) - GAP, END = FULL - RAIL;
  const sized = <K extends "offsetLeft" | "offsetWidth" | "clientWidth" | "scrollWidth">(prop: K, of: (el: HTMLElement) => number) =>
    vi.spyOn(HTMLElement.prototype, prop, "get").mockImplementation(function (this: HTMLElement) { return of(this); });
  beforeEach(() => {
    sized("offsetLeft", (el) => (el.matches(".tb-year") ? years.indexOf(Number(el.dataset.year)) * (YEAR + GAP) : 0));
    sized("offsetWidth", (el) => (el.matches(".tb-year") ? YEAR : 0));
    sized("clientWidth", (el) => (el.matches(".tb-rail") ? RAIL : 0));
    sized("scrollWidth", (el) => (el.matches(".tb-rail") ? FULL : 0));
    browser.toggle();
  });
  afterEach(() => vi.restoreAllMocks());
  const rail = () => $(".tb-rail");
  const more = () => ["more-before", "more-after"].filter((c) => rail().classList.contains(c)).join(" ");
  /** Where the chosen year's middle is on the rail's line, from its left edge. */
  const middleOfChosen = () => years.indexOf(Number(chosenYear())) * (YEAR + GAP) + YEAR / 2 - rail().scrollLeft;

  it("the latest year stands against the end of a full rail: no half of it is left empty", () => {
    expect(chosenYear()).toBe("2026");
    expect(rail().scrollLeft).toBe(END);                    // as far as the rail goes, and no further
    expect(middleOfChosen()).toBe(RAIL - YEAR / 2);         // the last year, whole, at the right edge
    expect(more()).toBe("more-before");                     // years run on to the left only
  });
  it("a year with years on both sides to fill the rail stands in its middle", () => {
    press($('.tb-year[data-year="2017"]'));
    expect(middleOfChosen()).toBe(RAIL / 2);
    expect(more()).toBe("more-before more-after");
  });
  it("the oldest year stands against the start", () => {
    press($(`.tb-year[data-year="${years[0]}"]`));
    expect(rail().scrollLeft).toBe(0);
    expect(middleOfChosen()).toBe(YEAR / 2);
    expect(more()).toBe("more-after");
  });
  it("a year near an end stays whole in view, as near the middle as the end allows", () => {
    press($(`.tb-year[data-year="${years[1]}"]`));
    expect(rail().scrollLeft).toBe(0);
    press($(`.tb-year[data-year="${years[years.length - 2]}"]`));
    expect(rail().scrollLeft).toBe(END);
  });
  it("a rail moved by hand fades the ends that have years out of sight", () => {
    rail().scrollLeft = 0;
    rail().dispatchEvent(new Event("scroll"));
    expect(more()).toBe("more-after");
    rail().scrollLeft = 100;
    rail().dispatchEvent(new Event("scroll"));
    expect(more()).toBe("more-before more-after");
  });
  it("a rail that changes width places the chosen year again (a phone turned)", () => {
    rail().scrollLeft = 0; // as a narrower rail leaves it: the latest year out of sight
    window.dispatchEvent(new Event("resize"));
    expect(rail().scrollLeft).toBe(END);
    expect(more()).toBe("more-before");
    browser.toggle();
    expect(() => window.dispatchEvent(new Event("resize"))).not.toThrow(); // closed: nothing to place
  });
  it("a tour with fewer years than the rail holds is not scrolled or faded at all", () => {
    ac.abort(); document.body.replaceChildren();
    const index = seasonIndex();
    index.slams = index.slams.filter((s) => s.year >= 2024);
    mount(index);
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(function (this: HTMLElement) { return this.matches(".tb-rail") ? RAIL : 0; });
    browser.toggle();
    expect(rail().scrollLeft).toBe(0);
    expect(more()).toBe("");
  });
});

describe("the keyboard", () => {
  beforeEach(() => browser.toggle());
  const years = availableYears(seasonIndex(), "ATP").reverse();
  const rail = () => { $('.tb-year[aria-checked="true"]').focus(); };
  const onChosen = () => { expect(active()).toBe($('.tb-year[aria-checked="true"]')); expect(active().getAttribute("tabindex")).toBe("0"); };

  it("the arrows step the year on the rail, and the focus goes with the choice", () => {
    rail();
    expect(key("ArrowLeft").defaultPrevented).toBe(true);
    expect(chosenYear()).toBe("2025"); onChosen();
    key("ArrowLeft");
    expect(chosenYear()).toBe("2024"); onChosen();
    key("ArrowRight");
    expect(chosenYear()).toBe("2025"); onChosen();
    key("ArrowUp");
    expect(chosenYear()).toBe("2024"); onChosen();
    key("ArrowDown");
    expect(chosenYear()).toBe("2025"); onChosen();
  });
  it("Home and End go to the first and the last year", () => {
    rail();
    expect(key("Home").defaultPrevented).toBe(true);
    expect(chosenYear()).toBe(String(years[0])); onChosen();
    key("End");
    expect(chosenYear()).toBe(String(years[years.length - 1])); onChosen();
  });
  it("stops at either end of the history, keeping its place", () => {
    rail();
    key("End"); key("ArrowRight");
    expect(chosenYear()).toBe(String(years[years.length - 1])); onChosen();
    key("Home"); key("ArrowLeft");
    expect(chosenYear()).toBe(String(years[0])); onChosen();
  });
  it("leaves the arrows alone anywhere but the rail, and other keys on it", () => {
    expect(key("ArrowLeft").defaultPrevented).toBe(false); // on the current draw's link
    expect(chosenYear()).toBe("2026");
    rail();
    expect(key("a").defaultPrevented).toBe(false);
    expect(chosenYear()).toBe("2026");
  });
  it("Tab goes round inside the dialog: from the last stop to the first, and back", () => {
    const stops = all('a[href], button:not([disabled]):not([tabindex="-1"])');
    const first = stops[0], last = stops[stops.length - 1];
    expect(first.matches('[data-tb="view"]')).toBe(true);
    expect(last.matches("a.tb-ev")).toBe(true);
    last.focus();
    expect(key("Tab").defaultPrevented).toBe(true);
    expect(active()).toBe(first);
    expect(key("Tab", { shiftKey: true }).defaultPrevented).toBe(true);
    expect(active()).toBe(last);
  });
  it("every Tab is walked by the dialog, one stop at a time (Safari's own Tab passes links by)", () => {
    const stops = all('a[href], button:not([disabled]):not([tabindex="-1"])');
    const at = stops.indexOf($(".tb-close"));
    $(".tb-close").focus();
    expect(key("Tab").defaultPrevented).toBe(true);
    expect(active()).toBe(stops[at + 1]);
    expect(key("Tab", { shiftKey: true }).defaultPrevented).toBe(true);
    expect(active()).toBe(stops[at]);
  });
  it("the rail is one stop for Tab: only the chosen year is in the tab order", () => {
    const inOrder = all('.tb-year:not([tabindex="-1"])');
    expect(inOrder.map((y) => y.textContent)).toEqual(["2026"]);
  });
  it("Tab wraps in the champions view too, whose last stop is its oldest edition", () => {
    press($('[data-tb="view"][data-view="champions"]'));
    const stops = all('a[href], button:not([disabled]):not([tabindex="-1"])');
    const last = stops[stops.length - 1];
    expect(last.matches(`a.tb-cell[data-year="${years[0]}"]`)).toBe(true);
    last.focus();
    key("Tab");
    expect(active()).toBe(stops[0]);
  });
});

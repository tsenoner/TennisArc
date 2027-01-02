// @vitest-environment jsdom
// Whole-app journeys through createApp(): switching draws, history, refresh, races and timers. Every
// draw is a distinct, named snapshot and all time is fake. Pinning, zoom and layout are in app.test.ts.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { installDomShims, JOIN_NAMES, JOIN_RECORD, setHidden } from "./fixtures/dom";
import { makeSyntheticSnapshot } from "./fixtures/synthetic";
import type { AvailableSlam, SlamIndex, Snapshot, Tour } from "./model";
import { createApp } from "./app";

const NOW = new Date("2026-06-15T12:00:00.000Z");
const nowSec = NOW.getTime() / 1000;
type Status = AvailableSlam["status"];
const entry = (tour: Tour, year: number, slam: string, status: Status = "complete"): AvailableSlam =>
  ({
    tour,
    year,
    slam,
    name: `${tour} ${slam} ${year}`,
    surface: "Clay",
    status,
    generatedAt: "2026-06-07T00:00:00.000Z",
    drawSize: 8,
  }) as AvailableSlam;
const indexOf = (slams: AvailableSlam[]): SlamIndex => ({
  schemaVersion: 1,
  generatedAt: "2026-06-07T00:00:00.000Z",
  slams,
});
const FULL = () =>
  indexOf([
    entry("ATP", 2026, "roland-garros"),
    entry("ATP", 2026, "wimbledon", "upcoming"),
    entry("ATP", 2025, "australian-open"),
    entry("ATP", 2025, "roland-garros"),
    entry("WTA", 2026, "wimbledon", "upcoming"),
    entry("WTA", 2026, "australian-open"),
  ]);
/** One DISTINCT draw per key — the title names it, so a view can never be mistaken for another. */
const snapFor = (tour: Tour, year: number, slam: string, completedRounds?: number): Snapshot => {
  const s = makeSyntheticSnapshot({ tour, drawSize: 8, seed: 3, completedRounds });
  s.tournament = {
    ...s.tournament,
    name: `${tour} ${slam} ${year}`,
    slam: slam as Snapshot["tournament"]["slam"],
    year,
  };
  return s;
};
const clone = <T>(x: T): T => structuredClone(x);

interface Net {
  index: () => unknown;
  snap: (tour: Tour, year: number, slam: string) => unknown | Promise<unknown>;
  live: (tour: string, slam: string) => unknown | Promise<unknown>;
  pbp: () => unknown;
}
let calls: string[] = [];
const hits = (re: RegExp) => calls.filter((u) => re.test(u)).length;
function net(o: Partial<Net> = {}): void {
  const n: Net = { index: FULL, snap: snapFor, live: () => ({ matches: [] }), pbp: () => null, ...o };
  globalThis.fetch = (async (u: unknown) => {
    const url = String(u);
    calls.push(url);
    let body: unknown;
    const m = /slams\/(\d+)\/(atp|wta)-([a-z-]+)\.json/.exec(url);
    if (url.includes("/api/pbp")) body = await n.pbp();
    else if (url.includes("/api/live")) {
      const q = new URL(url, "http://x").searchParams;
      body = await n.live(q.get("tour")!, q.get("slam")!);
    } else if (url.includes("index.json")) body = await n.index();
    else if (m) body = await n.snap(m[2].toUpperCase() as Tour, Number(m[1]), m[3]);
    return { ok: body != null, status: body != null ? 200 : 500, json: async () => clone(body) };
  }) as unknown as typeof fetch;
}
const deferred = <T>() => {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
};

let store: Map<string, string>;
let disposers: Array<() => void> = [];
let root: HTMLElement;
beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  store = installDomShims();
  calls = [];
  net();
});
afterEach(() => {
  disposers.forEach((d) => d());
  disposers = [];
  setHidden(false);
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
  history.replaceState(null, "", "/");
});
const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
async function mount(path = "/atp/2026/roland-garros", settle = 20): Promise<() => void> {
  history.replaceState(null, "", path);
  document.body.innerHTML = `<div id="app"></div>`;
  root = document.getElementById("app")!;
  const d = createApp(root);
  disposers.push(d);
  await tick(settle);
  return d;
}
const $ = <T extends HTMLElement = HTMLElement>(s: string) => root.querySelector<T>(s);
const click = (s: string | Element) => {
  const el = typeof s === "string" ? $(s) : s;
  if (!el) throw new Error(`no ${s}`);
  el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
};
const lens = (d: string) => click(`[data-action="colordim"][data-dim="${d}"]`);
/** The tournament browser, which is outside the app root: the dialog itself, or something in it. */
const tb = <T extends HTMLElement = HTMLElement>(s = "") => document.querySelector<T>(`.tb ${s}`.trim());
const browse = () => click('[data-action="browse"]');
/** Pick another draw the way a visitor does: the draw's title opens the browser, and the draw is a link in
 *  its season (another year's season is a step along the year rail first). */
const pickDraw = (slam: string, year?: number) => {
  if (!tb()) browse();
  if (year != null) click(tb(`.tb-year[data-year="${year}"]`) ?? `.tb-year[data-year="${year}"]`);
  click(tb(`a[data-tb="draw"][data-slam="${slam}"]`) ?? `a[data-tb="draw"][data-slam="${slam}"]`);
};
const pop = (url: string, state: unknown = null) => {
  history.replaceState(state, "", url);
  window.dispatchEvent(new PopStateEvent("popstate", { state }));
};
const title = () => document.title;
const url = () => location.pathname + location.search + location.hash;
const noBack = () => vi.spyOn(history, "back").mockImplementation(() => {});
const hide = (h: boolean) => {
  setHidden(h);
  document.dispatchEvent(new Event("visibilitychange"));
};
const rowOf = (notId: string) =>
  [...root.querySelectorAll<HTMLElement>(".lb-row")].find((r) => r.dataset.occupant !== notId)!;
const champ = () => $('path.arc[data-id="r"]')!.dataset.occupant!;

describe("switching draws", () => {
  it("ATP -> WTA keeps the slam when that tour has it, and loads and names the other draw", async () => {
    await mount("/atp/2026/wimbledon");
    click('[data-tour="WTA"]');
    expect(url()).toBe("/wta/2026/wimbledon");
    await tick(20);
    expect(title()).toContain("WTA wimbledon 2026");
  });
  it("ATP -> WTA falls back to the tour's default slam when the current one is absent", async () => {
    await mount();
    click('[data-tour="WTA"]');
    await tick(20);
    expect(url()).toBe("/wta/2026/australian-open");
    expect(title()).toContain("WTA australian-open 2026");
  });
  it("loads an uncached WTA draw on switch", async () => {
    let on = false;
    net({ snap: (t, y, s) => (t === "WTA" && !on ? null : snapFor(t, y, s)) }); // the warm-up fails
    await mount("/atp/2026/wimbledon");
    on = true;
    click('[data-tour="WTA"]');
    expect($(".loading")!.textContent).toBe("Loading the women’s draw");
    expect(title()).toBe("TennisArc");
    await tick(20);
    expect(title()).toContain("WTA wimbledon 2026");
  });
  it("warms the other tour in the background; its failure never touches the current view", async () => {
    const wta = deferred<unknown>();
    net({ snap: (t, y, s) => (t === "WTA" ? wta.promise : snapFor(t, y, s)) });
    await mount();
    expect(hits(/wta-australian-open/)).toBe(1);
    const chart = $(".chart svg");
    wta.resolve(null);
    await tick(5);
    expect($(".chart svg")).toBe(chart);
  });
  it("a background success for another view never repaints or re-stamps the current one", async () => {
    const wta = deferred<unknown>();
    net({ snap: (t, y, s) => (t === "WTA" ? wta.promise : snapFor(t, y, s)) });
    await mount();
    const chart = $(".chart svg");
    wta.resolve(snapFor("WTA", 2026, "australian-open"));
    await tick(5);
    expect($(".chart svg")).toBe(chart);
  });
  it("a year in the browser is a step on the way to a draw: nothing loads until a draw is picked", async () => {
    await mount();
    browse();
    const asked = calls.length;
    click(tb('.tb-year[data-year="2025"]')!);
    expect(url()).toBe("/atp/2026/roland-garros");
    expect(calls.length).toBe(asked);
    expect(tb()).not.toBeNull(); // still open, on the season that was asked for
    expect(tb('.tb-year[aria-checked="true"]')!.dataset.year).toBe("2025");
    expect(document.activeElement).toBe(tb('.tb-year[aria-checked="true"]'));
    expect([...document.querySelectorAll<HTMLElement>('.tb a[data-tb="draw"]')].map((a) => `${a.dataset.year} ${a.dataset.slam}`))
      .toEqual(["2025 australian-open", "2025 roland-garros"]);
    click(tb('a[data-tb="draw"][data-slam="roland-garros"]')!);
    expect(url()).toBe("/atp/2025/roland-garros");
    await tick(20);
    expect(title()).toContain("ATP roland-garros 2025");
  });
  it("picking a draw loads the uncached draw, closes the browser and clears pin, nation and match", async () => {
    await mount();
    lens("country");
    click(".ct-row");
    expect($(".ct-row.on")).not.toBeNull();
    pickDraw("wimbledon");
    expect(tb()).toBeNull();
    await tick(20);
    expect(title()).toContain("ATP wimbledon 2026");
    expect($(".ct-row.on")).toBeNull();
  });
  it("switching away from a failed view starts from the spinner, not the Retry state", async () => {
    net({ snap: (t, y, s) => (s === "roland-garros" ? null : snapFor(t, y, s)) });
    await mount();
    expect($(".load-error")).not.toBeNull();
    pickDraw("wimbledon");
    expect($(".load-error")).toBeNull();
    expect($(".loading")).not.toBeNull();
  });
  it("a Grand Slam the season has no draw for is there, says why, and is not a link", async () => {
    await mount();
    browse();
    expect(tb(".tb-slams")!.children).toHaveLength(4);
    expect(tb('[data-slam="us-open"], [data-slam="australian-open"]')).toBeNull();
    // later than every draw the tour has: still to come. Earlier than one: a gap, not a promise.
    expect([...document.querySelectorAll(".tb .tb-slam.none")].map((c) => c.textContent))
      .toEqual(["Australian OpenNo draw", "US OpenNot played yet"]);
    expect(document.querySelector(".tb .tb-slam.none")!.closest("a")).toBeNull();
  });
  it("a slam switch while zoomed: the next zoom pushes its own entry", async () => {
    await mount();
    const push = vi.spyOn(history, "pushState");
    click(".corner");
    pickDraw("wimbledon");
    await tick(20);
    push.mockClear();
    click(".corner");
    expect(push).toHaveBeenCalledTimes(1);
  });
});

describe("lens and sort", () => {
  it("the seed/ELO toggle reorders, writes the URL, and Back restores it", async () => {
    await mount();
    lens("seed");
    click('[data-sort="elo"]');
    expect(url()).toBe("/atp/2026/roland-garros?view=seed&sub=elo");
    expect($('[data-sort="elo"]')!.getAttribute("aria-pressed")).toBe("true");
    pop("/atp/2026/roland-garros?view=seed");
    expect($('[data-sort="elo"]')!.getAttribute("aria-pressed")).toBe("false");
  });
  it("the court-time switch swaps the list, recolours the wheel, writes the URL, and Back restores it", async () => {
    await mount();
    const fills = () => [...document.querySelectorAll(".arc")].map((a) => a.getAttribute("fill")).join();
    const summed = fills();
    expect($(".leaderboard h2")!.textContent).toBe("Most time on court");
    click('[data-action="time-mode"][data-mode="match"]');
    expect(url()).toBe("/atp/2026/roland-garros?sub=match");
    expect($('[data-mode="match"]')!.getAttribute("aria-pressed")).toBe("true");
    expect($(".leaderboard h2")!.textContent).toBe("Longest matches");
    expect($(".legend")!.textContent).toContain("Length of each match");
    expect(fills()).not.toBe(summed);
    // another lens has no use for it; coming back finds the mode as it was left
    lens("seed");
    expect(url()).toBe("/atp/2026/roland-garros?view=seed");
    lens("time");
    expect(url()).toBe("/atp/2026/roland-garros?sub=match");
    pop("/atp/2026/roland-garros");
    expect($('[data-mode="total"]')!.getAttribute("aria-pressed")).toBe("true");
    expect($(".leaderboard h2")!.textContent).toBe("Most time on court");
    expect(fills()).toBe(summed);
  });
  it("a row of the longest matches opens that match, and the address keeps the mode beside it", async () => {
    await mount("/atp/2026/roland-garros?sub=match");
    const row = $<HTMLElement>(".lm-row")!;
    click(row);
    expect(url()).toBe(`/atp/2026/roland-garros?sub=match&match=${row.dataset.match}`);
    expect($(".match-card")).not.toBeNull();
    expect($(".leaderboard h2")!.textContent).toBe("Longest matches"); // the list stays as it was under the card
  });
  it("leaving the country lens drops the nation", async () => {
    await mount();
    lens("country");
    click(".ct-row");
    lens("time");
    lens("country");
    expect($(".ct-row.on")).toBeNull();
  });
  it("a lens change while zoomed replaces, never pushes", async () => {
    await mount();
    click(".corner");
    const push = vi.spyOn(history, "pushState");
    lens("seed");
    expect(push).not.toHaveBeenCalled();
    expect(url()).toMatch(/view=seed#r\.0\.0$/);
  });
  it("blank-country players select the — nation from an arc", async () => {
    net({
      snap: (t, y, s) => {
        const x = snapFor(t, y, s);
        for (const p of Object.values(x.players)) p.country = "";
        return x;
      },
    });
    await mount();
    lens("country");
    click('path.arc[data-id="r.0"]');
    expect($(".ct-row.on")).not.toBeNull();
  });
});

describe("tournament browser keyboard and focus", () => {
  /** A key pressed where the keyboard is: inside the dialog, from where it rises to the window. */
  const press = (k: string, shiftKey = false) => {
    const e = new KeyboardEvent("keydown", { key: k, shiftKey, bubbles: true, cancelable: true });
    (document.activeElement ?? document.body).dispatchEvent(e);
    return e;
  };
  it("opens as a dialog onto the draw on screen, with the page behind it out of reach", async () => {
    await mount();
    browse();
    expect(tb()!.getAttribute("role")).toBe("dialog");
    expect(tb()!.getAttribute("aria-modal")).toBe("true");
    expect(root.contains(tb())).toBe(false);
    expect(root.hasAttribute("inert")).toBe(true);
    expect($('[data-action="browse"]')!.getAttribute("aria-expanded")).toBe("true");
    const here = document.activeElement as HTMLElement;
    expect(here).toBe(tb('a[aria-current="page"]'));
    expect([here.dataset.year, here.dataset.slam, here.getAttribute("href")]).toEqual(["2026", "roland-garros", "/atp/2026/roland-garros"]);
    expect(tb('.tb-year[aria-checked="true"]')!.dataset.year).toBe("2026");
  });
  it("the arrow keys, Home and End step the year rail, and stop at its ends", async () => {
    await mount();
    browse();
    const chosen = () => tb('.tb-year[aria-checked="true"]')!;
    chosen().focus();
    expect(press("ArrowLeft").defaultPrevented).toBe(true);
    expect(chosen().dataset.year).toBe("2025");
    expect(document.activeElement).toBe(chosen());
    press("ArrowLeft"); // no year further back
    expect(chosen().dataset.year).toBe("2025");
    press("End");
    expect(chosen().dataset.year).toBe("2026");
    press("ArrowRight");
    expect(chosen().dataset.year).toBe("2026");
    press("Home");
    expect(chosen().dataset.year).toBe("2025");
    expect(document.activeElement).toBe(chosen());
    expect(url()).toBe("/atp/2026/roland-garros"); // a year is not a draw
  });
  it("Tab stays inside it: off the last stop to the first, and back", async () => {
    await mount();
    browse();
    const stops = [...document.querySelectorAll<HTMLElement>('.tb a[href], .tb button:not([disabled]):not([tabindex="-1"])')];
    const first = stops[0], last = stops[stops.length - 1];
    last.focus();
    expect(press("Tab").defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(first);
    expect(press("Tab", true).defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(last);
    expect(tb()).not.toBeNull();
  });
  it("Escape closes it and returns focus to the title, and takes nothing else with it", async () => {
    await mount();
    click('path.arc[data-id="r.0"]');
    expect($(".match-card")).not.toBeNull();
    browse();
    press("Escape");
    expect(tb()).toBeNull();
    expect(root.hasAttribute("inert")).toBe(false);
    expect(document.activeElement).toBe($('[data-action="browse"]'));
    expect($('[data-action="browse"]')!.getAttribute("aria-expanded")).toBe("false");
    expect($(".match-card")).not.toBeNull(); // the card is the next press's
  });
  it("the close button closes it and returns focus to the title", async () => {
    await mount();
    browse();
    click(tb('button[data-tb="close"]')!);
    expect(tb()).toBeNull();
    expect(document.activeElement).toBe($('[data-action="browse"]'));
  });
  it("choosing a draw closes it and returns focus to the title", async () => {
    await mount();
    pickDraw("wimbledon");
    expect(tb()).toBeNull();
    expect(url()).toBe("/atp/2026/wimbledon");
    expect(document.activeElement).toBe($('[data-action="browse"]'));
    await tick(20);
    expect(document.activeElement).toBe($('[data-action="browse"]')); // and it is still there once the draw is
  });
  it("a press beside it closes it, one inside does not; Back closes it too", async () => {
    await mount();
    browse();
    click(tb(".tb-head")!);
    expect(tb()).not.toBeNull();
    click(document.querySelector(".tb-scrim")!);
    expect(tb()).toBeNull();
    expect(url()).toBe("/atp/2026/roland-garros");
    browse();
    pop("/atp/2026/roland-garros?view=seed");
    expect(tb()).toBeNull();
    expect(root.hasAttribute("inert")).toBe(false);
  });
  it("a press on a draw with a modifier is left to the link: a new tab, and the browser stays", async () => {
    await mount();
    browse();
    const e = new MouseEvent("click", { bubbles: true, cancelable: true, metaKey: true });
    tb('a[data-tb="draw"][data-slam="wimbledon"]')!.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(false);
    expect(tb()).not.toBeNull();
    expect(url()).toBe("/atp/2026/roland-garros");
  });
});

describe("theme, help, dispose", () => {
  it("the theme toggle repaints and persists", async () => {
    await mount();
    const g = $(".ctrl.theme")!.innerHTML;
    click('[data-action="theme"]');
    expect($(".ctrl.theme")!.innerHTML).not.toBe(g);
    expect(store.get("tennisarc-theme")).toBe("light");
    expect(document.documentElement.dataset.theme).toBe("light");
  });
  it("dispose removes the help host, the tip, inert and every timer", async () => {
    net({ index: () => indexOf([entry("ATP", 2026, "roland-garros", "live")]) });
    const d = await mount();
    const kids = document.body.children.length;
    click('[data-action="toggle-help"]');
    expect(root.hasAttribute("inert")).toBe(true);
    d();
    expect(root.hasAttribute("inert")).toBe(false);
    expect(document.body.children.length).toBe(kids - 2);
    await tick(0); // jsdom reports a focus change on a 0 ms timer of its own
    expect(vi.getTimerCount()).toBe(0);
  });
  it.each(["index", "snap"] as const)("an app disposed while its %s loads touches nothing when it arrives", async (part) => {
    const late = deferred<unknown>();
    net({ [part]: () => late.promise });
    const d = await mount("/"); // the manifest would turn this into a full address
    d();
    const before = [root.innerHTML, location.href, document.title];
    late.resolve(part === "index" ? FULL() : snapFor("ATP", 2026, "wimbledon"));
    await tick(20);
    expect([root.innerHTML, location.href, document.title]).toEqual(before);
    expect(vi.getTimerCount()).toBe(0);
  });
  it("a redraw with Help open keeps aria-expanded honest", async () => {
    await mount();
    click('[data-action="toggle-help"]');
    pop("/atp/2026/roland-garros?view=seed");
    expect($(".ctrl.help")!.getAttribute("aria-expanded")).toBe("true");
  });
  it("closing Help before its chunk arrives renders nothing", async () => {
    await mount();
    click('[data-action="toggle-help"]');
    click('[data-action="toggle-help"]');
    vi.useRealTimers();
    await new Promise((r) => setTimeout(r, 60));
    expect(document.querySelector(".help-sheet")).toBeNull();
  });
});

describe("hovering the wheel", () => {
  it("repeated moves over one arc never rewrite the tip or re-query the arcs", async () => {
    await mount();
    const a = $('path.arc[data-id="r.0"]')!;
    const mv = () => a.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerType: "mouse" }));
    mv();
    const named = document.querySelector(".tip b");
    expect(named).not.toBeNull();
    const q = vi.spyOn(root, "querySelectorAll");
    mv();
    mv();
    expect(document.querySelector(".tip b")).toBe(named);
    expect(q).not.toHaveBeenCalled();
  });
  it("a pointerleave on an ARC (it does not bubble) already clears the preview", async () => {
    await mount();
    const arc = $('path.arc[data-id="r.0"]')!;
    arc.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerType: "mouse" }));
    expect(root.querySelectorAll(".arc-hl").length).toBeGreaterThan(0);
    arc.dispatchEvent(new PointerEvent("pointerleave", { bubbles: false }));
    expect(root.querySelectorAll(".arc-hl").length).toBe(0);
  });
  it("a mouse move never hit-tests by coordinates", async () => {
    await mount();
    const p = vi.spyOn(document, "elementFromPoint");
    $('path.arc[data-id="r.0"]')!.dispatchEvent(
      new PointerEvent("pointermove", { bubbles: true, pointerType: "mouse" }),
    );
    expect(p).not.toHaveBeenCalled();
  });
});

describe("popstate", () => {
  it("to an uncached draw loads it, clearing pin, match and a stale failure", async () => {
    await mount();
    click(rowOf(champ()));
    click('path.arc[data-id="r.0.0"]');
    pop("/atp/2025/roland-garros");
    await tick(20);
    expect(title()).toContain("ATP roland-garros 2025");
    expect($(".match-card")).toBeNull();
    expect($(".row-pinned")).toBeNull();
  });
  it("enters focus from a bare hash, owns that entry, and scrubs a hash that resolves to nothing", async () => {
    await mount();
    pop("/atp/2026/roland-garros#r.0.0");
    expect($('.corner[data-id=""]')).not.toBeNull();
    const push = vi.spyOn(history, "pushState");
    click('.corner.tr');
    expect(push).not.toHaveBeenCalled();
    pop("/atp/2026/roland-garros#r.9.9");
    expect($('.corner[data-id=""]')).toBeNull();
    expect(location.hash).toBe("");
  });
  it("leaving the zoom scrubs the hash at once and keeps a lens chosen while zoomed", async () => {
    await mount();
    const back = noBack();
    click(".corner");
    lens("seed");
    click('.corner[data-id=""]');
    expect(back).toHaveBeenCalledTimes(1);
    expect(location.hash).toBe("");
    pop("/atp/2026/roland-garros");
    expect(url()).toBe("/atp/2026/roland-garros?view=seed");
    pop("/atp/2026/roland-garros");
    expect(url()).toBe("/atp/2026/roland-garros");
    expect($('[data-dim="time"]')!.getAttribute("aria-pressed")).toBe("true");
  });
  it("before the manifest arrives is ignored", async () => {
    const ix = deferred<unknown>();
    net({ index: () => ix.promise });
    const err = vi.fn();
    window.addEventListener("error", err);
    await mount();
    pop("/atp/2025/roland-garros");
    window.removeEventListener("error", err);
    expect(err).not.toHaveBeenCalled();
  });
});

const LIVE = () => indexOf([entry("ATP", 2026, "roland-garros", "live"), entry("ATP", 2026, "wimbledon", "live")]);

describe("retry and refresh", () => {
  it("Retry after a switch reloads the view on screen, not the one the page was opened with", async () => {
    let ok = false;
    net({ snap: (t, y, sl) => (sl === "wimbledon" && !ok ? null : snapFor(t, y, sl)) });
    await mount();
    pickDraw("wimbledon");
    await tick(20);
    expect($(".load-error")).not.toBeNull();
    ok = true;
    click(".retry");
    await tick(20);
    expect(url()).toBe("/atp/2026/wimbledon");
    expect(title()).toContain("ATP wimbledon 2026");
  });
  it("an older view's refresh finishing does not end the current view's 'updating…'", async () => {
    const gates: Record<string, Promise<unknown>> = {};
    net({
      index: LIVE,
      snap: async (t, y, sl) => {
        if (t === "ATP") await gates[sl];
        return snapFor(t, y, sl);
      },
    });
    await mount();
    pickDraw("wimbledon");
    await tick(20);
    pickDraw("roland-garros");
    await tick(20);
    const rg = deferred<unknown>(),
      w = deferred<unknown>();
    gates["roland-garros"] = rg.promise;
    gates.wimbledon = w.promise;
    click(".status-refresh");
    pickDraw("wimbledon");
    click(".status-refresh");
    await tick(5);
    rg.resolve(0);
    await tick(5);
    lens("seed");
    expect($(".status-label")!.textContent).toBe("updating…");
    w.resolve(0);
    await tick(5);
    expect($(".status-label")!.textContent).toMatch(/^Updated/);
  });
  it("Retry shows the spinner, re-reads the manifest and refocuses itself on a second failure", async () => {
    net({ snap: () => null });
    await mount();
    const n = hits(/index\.json/);
    const b = $(".retry")!;
    b.focus();
    click(b);
    expect($(".load-error")).toBeNull();
    await tick(20);
    expect(hits(/index\.json/)).toBeGreaterThan(n);
    expect(document.activeElement).toBe($(".retry"));
  });
  it("the chip says updating…, ignores a second press, keeps focus and restores the label", async () => {
    let gate: Promise<unknown> | null = null;
    net({
      index: LIVE,
      snap: async (t, y, s) => {
        if (gate) await gate;
        return snapFor(t, y, s);
      },
    });
    await mount();
    const d = deferred<unknown>();
    gate = d.promise;
    const n = hits(/atp-roland/);
    const ix = hits(/index\.json/);
    $(".status-refresh")!.focus();
    click(".status-refresh");
    click(".status-refresh");
    expect($(".status-label")!.textContent).toBe("updating…");
    expect(document.activeElement).toBe($(".status-refresh"));
    const chart = $(".chart svg");
    click(".status-refresh");
    expect($(".chart svg")).toBe(chart);
    d.resolve(0);
    await tick(20);
    expect(hits(/atp-roland/)).toBe(n + 1);
    expect(hits(/index\.json/)).toBe(ix + 1);
    expect($(".status-label")!.textContent).toMatch(/^Updated/);
    expect(document.activeElement).toBe($(".status-refresh"));
  });
  it("a refresh brings the tournament browser up to date with the manifest, even when the draw itself is unchanged", async () => {
    let slams = [entry("ATP", 2026, "roland-garros", "live")];
    net({ index: () => indexOf(slams) });
    await mount();
    /** What the browser, opened now, says of one Grand Slam of the season: its cell, a link only when it has a draw. */
    const cell = (name: string) => {
      browse();
      const at = [...document.querySelectorAll<HTMLElement>(".tb .tb-slam")].find((c) => c.textContent!.startsWith(name))!;
      const seen = { link: at.matches("a[href]"), says: at.querySelector(".tb-state")!.textContent };
      click(tb('button[data-tb="close"]')!);
      return seen;
    };
    expect(cell("Roland Garros")).toEqual({ link: true, says: "In play" });
    expect(cell("Wimbledon")).toEqual({ link: false, says: "Not played yet" });
    slams = [entry("ATP", 2026, "roland-garros"), entry("ATP", 2026, "wimbledon", "upcoming")];
    click(".status-refresh");
    await tick(20);
    expect(cell("Roland Garros")).toEqual({ link: true, says: "View" });
    expect(cell("Wimbledon")).toEqual({ link: true, says: "Upcoming" });
  });
  it("a failed refresh keeps the bracket and says so until data arrives", async () => {
    let ok = true;
    net({ index: LIVE, snap: (t, y, s) => (ok ? snapFor(t, y, s) : null) });
    await mount();
    ok = false;
    click(".status-refresh");
    await tick(20);
    expect($(".status-label")!.textContent).toBe("update failed");
    expect($("path.arc")).not.toBeNull();
    ok = true;
    click(".status-refresh");
    await tick(20);
    expect($(".status-label")!.textContent).toMatch(/^Updated/);
  });
  it("a refresh that lands after a view switch never repaints the new view", async () => {
    let gate: Promise<unknown> | null = null;
    net({
      index: LIVE,
      snap: async (t, y, s) => {
        if (gate && s === "roland-garros" && y === 2026) await gate;
        return snapFor(t, y, s);
      },
    });
    await mount();
    const d = deferred<unknown>();
    gate = d.promise;
    click(".status-refresh");
    pickDraw("wimbledon");
    await tick(20);
    const chart = $(".chart svg");
    d.resolve(0);
    await tick(20);
    expect($(".chart svg")).toBe(chart);
  });
  it("an older payload never replaces newer data", async () => {
    let gen = "2026-06-10T00:00:00.000Z";
    let nm = "NEW";
    net({
      index: LIVE,
      snap: (t, y, s) => {
        const x = snapFor(t, y, s);
        x.generatedAt = gen;
        x.tournament.name = nm;
        return x;
      },
    });
    await mount();
    gen = "2026-06-09T00:00:00.000Z";
    nm = "OLD";
    click(".status-refresh");
    await tick(20);
    expect(title()).toContain("NEW");
    lens("seed");
    expect(title()).toContain("NEW");
  });
  it.each([
    ["an older payload", "old"],
    ["a failure", "fail"],
  ])("a background poll that returns %s leaves the DOM untouched", async (_n, how) => {
    let mode = "";
    const idx = () => indexOf([entry("ATP", 2026, "roland-garros", "live")]);
    net({
      index: idx,
      snap: (t, y, sl) => {
        if (mode === "fail") return null;
        const x = snapFor(t, y, sl);
        if (mode === "old") x.generatedAt = "2020-01-01T00:00:00.000Z";
        return x;
      },
    });
    await mount();
    const chart = $(".chart svg");
    mode = how;
    await tick(90_020);
    expect($(".chart svg")).toBe(chart);
  });
  it("an error already on screen is not rebuilt by each failed poll", async () => {
    net({ index: () => indexOf([entry("ATP", 2026, "roland-garros", "live")]), snap: () => null });
    await mount(undefined, 1300);
    const e = $(".load-error");
    expect(e).not.toBeNull();
    await tick(90_020);
    expect($(".load-error")).toBe(e);
  });
});

/** Match 0-0 is the joinable one: undecided in the snapshot, live in the overlay. */
const liveSnap = (t: Tour, y: number, s: string): Snapshot => {
  const x = snapFor(t, y, s, 0);
  const m = x.matches["0-0"];
  x.players[m.p1!].name = JOIN_NAMES[0];
  x.players[m.p2!].name = JOIN_NAMES[1];
  return x;
};
const rec = (o: object = {}) => ({ ...JOIN_RECORD, setsWon: [0, 0], sets: [[3, 2]], srv: 1, ...o });
const liveArcs = () => root.querySelectorAll("path.arc.live").length;

describe("live overlay gating and races", () => {
  it("an open tip follows the score without the pointer moving", async () => {
    let sets = [[3, 2]];
    net({ index: LIVE, snap: liveSnap, live: () => ({ matches: [rec({ sets })] }) });
    await mount();
    $("path.arc.live")!.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerType: "mouse" }));
    expect(document.querySelector(".tip")!.textContent).toMatch(/3-2|2-3/);
    sets = [[4, 2]];
    await tick(15_000);
    expect(document.querySelector(".tip")!.textContent).toMatch(/4-2|2-4/);
  });
  it("records that land after a view switch are dropped", async () => {
    let gate: Promise<unknown> | null = null;
    net({
      index: LIVE,
      snap: liveSnap,
      live: async (_t, s) => {
        if (s === "roland-garros") {
          if (gate) await gate;
          return { matches: [rec()] };
        }
        return { matches: [] };
      },
    });
    await mount();
    expect(liveArcs()).toBeGreaterThan(0);
    const d = deferred<unknown>();
    gate = d.promise;
    await tick(15_000);
    pickDraw("wimbledon");
    await tick(20);
    d.resolve(0);
    await tick(20);
    expect(liveArcs()).toBe(0);
  });
  it("a finished slam stops applying its last live patch", async () => {
    let live = true;
    net({
      index: () => indexOf([entry("ATP", 2026, "roland-garros", live ? "live" : "complete")]),
      snap: liveSnap,
      live: () => ({ matches: [rec()] }),
    });
    await mount();
    expect(liveArcs()).toBeGreaterThan(0);
    live = false;
    click(".status-refresh");
    await tick(20);
    expect(liveArcs()).toBe(0);
  });
  it("a hung /api/live delays the first paint by at most 1.2s, and its late answer still joins", async () => {
    const d = deferred<unknown>();
    net({ index: LIVE, snap: liveSnap, live: () => d.promise });
    await mount(undefined, 1100);
    expect($("path.arc")).toBeNull();
    await tick(200);
    expect($("path.arc")).not.toBeNull();
    expect(liveArcs()).toBe(0);
    d.resolve({ matches: [rec()] });
    await tick(10);
    expect(liveArcs()).toBeGreaterThan(0);
  });
  it("that late answer is dropped after a view switch", async () => {
    const d = deferred<unknown>();
    net({ index: LIVE, snap: liveSnap, live: (_t, s) => (s === "roland-garros" ? d.promise : { matches: [] }) });
    await mount(undefined, 1300);
    pickDraw("wimbledon");
    await tick(20);
    d.resolve({ matches: [rec()] });
    await tick(10);
    expect(liveArcs()).toBe(0);
  });
  it("single flight: a poll tick during a pending refresh adds no request", async () => {
    let gate: Promise<unknown> | null = null;
    net({
      index: LIVE,
      snap: async (t, y, s) => {
        if (gate) await gate;
        return liveSnap(t, y, s);
      },
    });
    await mount();
    const d = deferred<unknown>();
    gate = d.promise;
    const n = hits(/atp-roland/);
    click(".status-refresh");
    await tick(90_000);
    expect(hits(/atp-roland/)).toBe(n + 1);
    d.resolve(0);
    await tick(5);
  });
});

describe("polling and wall-clock timers", () => {
  it("an upcoming view re-reads only the manifest; an archival one nothing", async () => {
    await mount("/atp/2026/wimbledon");
    let ix = hits(/index\.json/),
      sn = hits(/slams\//);
    await tick(90_000);
    expect(hits(/index\.json/)).toBe(ix + 1);
    expect(hits(/slams\//)).toBe(sn);
    pickDraw("roland-garros");
    await tick(20);
    ix = hits(/index\.json/);
    await tick(90_000);
    expect(hits(/index\.json/)).toBe(ix);
  });
  it("a live view re-reads the manifest on each poll", async () => {
    net({ index: LIVE, snap: liveSnap });
    await mount();
    const ix = hits(/index\.json/);
    await tick(90_000);
    expect(hits(/index\.json/)).toBe(ix + 1);
  });
  it("a manifest failure keeps the old manifest", async () => {
    let ok = true;
    net({ index: () => (ok ? LIVE() : null), snap: liveSnap });
    await mount();
    ok = false;
    await tick(90_000);
    const n = hits(/atp-roland/);
    await tick(90_000);
    expect(hits(/atp-roland/)).toBe(n + 1);
  });
  it("a tab return re-reads the manifest, live overlay and points, and brings the freshness up to date", async () => {
    // written 44½ minutes ago: the minute spent hidden takes it past the 45 after which live data is doubted
    const generatedAt = new Date(NOW.getTime() - 44.5 * 60_000).toISOString();
    net({ index: LIVE, snap: (t, y, s) => ({ ...liveSnap(t, y, s), generatedAt }) });
    await mount();
    expect($(".status-label")!.textContent).toBe("Updated 11:15");
    const chart = $(".chart svg");
    hide(true);
    hide(false);
    await tick(5);
    expect($(".chart svg")).toBe(chart);
    hide(true);
    await tick(61_000);
    const ix = hits(/index\.json/),
      lv = hits(/api\/live/);
    hide(false);
    expect($(".status-label")!.textContent).toBe("Updated 11:15, may be out of date");
    expect($(".chart svg")).toBe(chart); // the wheel itself says nothing new, so it stays
    await tick(5);
    expect(hits(/index\.json/)).toBe(ix + 1);
    expect(hits(/api\/live/)).toBeGreaterThan(lv);
  });
  it("the freshness label ticks in place: a live draw's data going out of date is said without a redraw", async () => {
    net({
      index: LIVE,
      snap: (t, y, s) => {
        const x = snapFor(t, y, s);
        x.generatedAt = new Date(NOW.getTime() - 44 * 60_000).toISOString();
        return x;
      },
    });
    await mount();
    expect($(".status-label")!.textContent).toBe("Updated 11:16"); // a time of day: nothing to count up
    const chart = $(".chart svg");
    await tick(120_000);
    expect($(".status-label")!.textContent).toBe("Updated 11:16, may be out of date");
    expect($(".chart svg")).toBe(chart);
  });
  it("a finished draw's foot says 'Final results', and an upcoming one's keeps its time as the minutes pass", async () => {
    await mount(); // roland-garros, complete
    expect($(".status")!.textContent).toContain("Final results");
    expect($(".status-refresh")).toBeNull();
    await mount("/atp/2026/wimbledon"); // upcoming, written on 7 June
    expect($(".status-label")!.textContent).toBe("Updated 7 Jun"); // eight days back: the date alone
    await tick(120_000);
    expect($(".status-label")!.textContent).toBe("Updated 7 Jun");
  });
  const sched = (start: number, precise: boolean) =>
    net({
      snap: (t, y, s) => {
        const x = snapFor(t, y, s, 0);
        Object.assign(x.matches["0-0"], { scheduledStart: start, scheduledPrecise: precise });
        return x;
      },
    });
  const tags = () => root.querySelectorAll(".arc-sched").length;
  it("a published slot leaves the wheel 6h after its start with no interaction", async () => {
    sched(nowSec - 6 * 3600 + 60, true);
    await mount("/atp/2026/wimbledon");
    expect(tags()).toBeGreaterThan(0);
    await tick(70_000);
    expect(tags()).toBe(0);
  });
  it("a nominal slot leaves at the VENUE midnight (London = 23:00 UTC)", async () => {
    vi.setSystemTime(new Date("2026-06-15T22:59:00.000Z"));
    sched(nowSec, false);
    await mount("/atp/2026/wimbledon");
    expect(tags()).toBeGreaterThan(0);
    await tick(65_000);
    expect(tags()).toBe(0);
  });
  it("only a draw with a time to show redraws at midnight, even when just the overlay supplies it", async () => {
    vi.setSystemTime(new Date("2026-06-15T23:59:00.000Z"));
    const heldOver = rec({ stage: 3, interrupted: true, resumesAt: Date.UTC(2026, 5, 16, 11) / 1000 });
    net({
      index: LIVE,
      snap: (t, y, s) => { // everything decided but 0-0, which the snapshot still has in play
        const x = liveSnap(t, y, s), full = snapFor(t, y, s);
        x.matches = { ...full.matches, "0-0": { ...full.matches["0-0"], status: "live", winner: null } };
        return x;
      },
      live: async (_t, s) => ({ matches: s === "wimbledon" ? [heldOver] : [] }),
    });
    const tag = () => $(".arc-sched")?.textContent;
    await mount("/atp/2026/wimbledon");
    expect(tag()).toContain("Tmrw");
    await tick(62_000);
    expect(tag()).toContain("Today");

    vi.setSystemTime(new Date("2026-06-16T23:59:00.000Z"));
    await mount("/atp/2025/australian-open");
    const chart = $(".chart svg");
    expect(chart).toBeTruthy();
    await tick(62_000);
    expect($(".chart svg")).toBe(chart);
  });
  it("a resume slot only the overlay supplied outlasts a blip of the feed, and goes with the live scores once the feed is down", async () => {
    vi.setSystemTime(new Date("2026-06-15T12:00:00.000Z"));
    let up = true;
    const heldOver = rec({ stage: 3, interrupted: true, resumesAt: Date.UTC(2026, 5, 15, 12, 1) / 1000 });
    net({ index: LIVE, snap: liveSnap, live: async (_t, s) => (up && s === "wimbledon" ? { matches: [heldOver] } : null) });
    await mount("/atp/2026/wimbledon");
    expect(tags()).toBeGreaterThan(0);
    up = false;
    await tick(31_000); // two reads unanswered
    expect(tags()).toBeGreaterThan(0);
    expect($(".status-note")).toBeNull();
    await tick(15_000); // the third: the page now shows the half-hourly data alone, and says so
    expect(tags()).toBe(0);
    expect($(".status-note")!.textContent).toContain("Live scores are unavailable");
  });
});

describe("when the live scores stop answering", () => {
  const note = () => $(".status-note")?.textContent ?? "";
  const DOWN = "Live scores are unavailable. The scores here update every 30 minutes.";
  for (const [how, failed] of [["no answer", () => null], ["an answer naming an upstream failure", () => ({ matches: [], upstream: 403 })]] as const) {
    it(`${how}: the foot says so after the third read in a row, lets go of the last live scores, and clears on the next good one`, async () => {
      let up = true;
      net({ index: LIVE, snap: liveSnap, live: () => (up ? { matches: [rec()] } : failed()) });
      await mount("/atp/2026/wimbledon");
      expect(liveArcs()).toBe(1);
      up = false;
      await tick(15_000);
      await tick(15_000);
      expect(note()).toBe("");          // two misses are a blip
      expect(liveArcs()).toBe(1);       // and the last scores stay meanwhile
      await tick(15_000);
      expect(note()).toBe(DOWN);
      expect(liveArcs()).toBe(0);       // what is shown is what the notice says: the half-hourly data
      expect($(".status-label")!.textContent).toMatch(/^Updated /); // the time of that data, and the refresh, stay
      await tick(60_000);
      expect(note()).toBe(DOWN);
      up = true;
      await tick(15_000);
      expect(note()).toBe("");
      expect(liveArcs()).toBe(1);
    });
  }
  it("counts from the first paint, so a feed that never answered is said within three reads", async () => {
    net({ index: LIVE, snap: liveSnap, live: () => null });
    await mount("/atp/2026/wimbledon");
    expect(note()).toBe("");
    await tick(30_000);
    expect(note()).toBe(DOWN);
  });
  it("one good read between misses starts the count again", async () => {
    const answers = [null, null, { matches: [] }, null, null];
    let i = 0;
    net({ index: LIVE, snap: liveSnap, live: () => answers[Math.min(i++, answers.length - 1)] });
    await mount("/atp/2026/wimbledon"); // read 1 (a miss)
    await tick(15_000 * 4);             // reads 2–5: miss, good, miss, miss
    expect(note()).toBe("");
    await tick(15_000);                 // the third miss in a row
    expect(note()).toBe(DOWN);
  });
  it("keeps a draw's count while another draw is looked at: the notice is still there on coming back", async () => {
    const both = () => indexOf([entry("ATP", 2026, "wimbledon", "live"), entry("WTA", 2026, "wimbledon", "live")]);
    net({ index: both, snap: liveSnap, live: () => null });
    await mount("/atp/2026/wimbledon");
    await tick(30_000);
    expect(note()).toBe(DOWN);
    click('[data-tour="WTA"]');
    await tick(15_000);                 // the other draw's own count: one or two misses, a blip
    expect(note()).toBe("");
    click('[data-tour="ATP"]');
    await tick(0);
    expect(note()).toBe(DOWN);
    await tick(15_000);                 // one more miss here is the fourth or later, not the first
    expect(note()).toBe(DOWN);
  });
  it("says nothing on a draw that is not live, and nothing of a draw since left", async () => {
    net({ live: () => null });
    await mount("/atp/2026/wimbledon"); // upcoming
    await tick(120_000);
    expect(note()).toBe("");
  });
});

describe("when the data host doesn't answer", () => {
  const HOST = "https://cdn.example";
  /** The app built for a data host: it answers `host()` (null: unreachable), the site's own copy `seed`. */
  const hosted = (host: () => SlamIndex | null, seed: SlamIndex, snap: (t: Tour, y: number, s: string, fromHost: boolean) => unknown = (t, y, s) => snapFor(t, y, s)) => {
    vi.stubEnv("VITE_DATA_BASE_URL", HOST);
    globalThis.fetch = (async (u: unknown) => {
      const url = String(u), fromHost = url.startsWith(HOST);
      calls.push(url);
      const up = host();
      const m = /slams\/(\d+)\/(atp|wta)-([a-z-]+)\.json/.exec(url);
      let body: unknown = null;
      if (url.includes("/api/live")) body = { matches: [] };
      else if (fromHost && !up) body = null;
      else if (url.includes("index.json")) body = fromHost ? up : seed;
      else if (m) {
        const known = (fromHost ? up! : seed).slams.some((x) => x.tour.toLowerCase() === m[2] && x.year === Number(m[1]) && x.slam === m[3]);
        body = known ? snap(m[2].toUpperCase() as Tour, Number(m[1]), m[3], fromHost) : null;
      }
      return { ok: body != null, status: body != null ? 200 : 503, json: async () => clone(body) };
    }) as unknown as typeof fetch;
  };
  afterEach(() => vi.unstubAllEnvs());
  const note = () => $(".status-note")?.textContent ?? "";
  const SEED = () => indexOf([entry("ATP", 2026, "roland-garros"), entry("ATP", 2026, "wimbledon")]);
  const BRANCH = () => indexOf([...SEED().slams, entry("ATP", 2026, "us-open", "live")]);
  const ARCHIVED = "Live data is unreachable. This is an archived copy from 7 Jun 2026.";

  it("a link to a draw the archived list doesn't have keeps its address and says why, and Try again opens it once the host is back", async () => {
    let up = false;
    hosted(() => (up ? BRANCH() : null), SEED());
    await mount("/atp/2026/us-open?view=seed");
    expect(location.pathname + location.search).toBe("/atp/2026/us-open?view=seed"); // not rewritten to the default draw
    expect($(".load-error")!.textContent).toContain("Live data is unreachable, and the archived copy doesn’t have this draw.");
    expect($(".chart svg")).toBeNull();
    expect(title()).toBe("TennisArc");
    click(".retry"); // still down: the same notice, the same address
    await tick(20);
    expect($(".load-error")).not.toBeNull();
    expect(location.pathname).toBe("/atp/2026/us-open");
    up = true;
    click(".retry");
    await tick(20);
    expect($(".load-error")).toBeNull();
    expect(title()).toContain("us-open 2026");
    expect(location.pathname).toBe("/atp/2026/us-open");
    expect(note()).toBe("");
  });

  it("a draw the archive does have is shown from it, with the notice and Try again, and the notice clears on the next load that succeeds", async () => {
    let up = false;
    hosted(() => (up ? BRANCH() : null), SEED());
    await mount("/atp/2026/wimbledon");
    expect(title()).toContain("wimbledon 2026");
    expect(note()).toBe(ARCHIVED);
    expect($(".status-label")!.textContent).toBe("Try again");
    expect($(".status-final")).toBeNull(); // a finished draw too: its list of draws is the archive's
    click(".status-refresh"); // still down
    await tick(20);
    expect(note()).toBe(ARCHIVED);
    expect($(".status-label")!.textContent).toBe("Try again");
    up = true;
    click(".status-refresh");
    await tick(20);
    expect(note()).toBe("");
    expect($(".status")!.textContent).toContain("Final results");
  });

  it("the notice goes on its own once the data host answers again, with nothing pressed", async () => {
    let up = false;
    hosted(() => (up ? BRANCH() : null), SEED());
    await mount("/atp/2026/wimbledon"); // a finished draw: nothing else would ever ask again
    expect(note()).toBe(ARCHIVED);
    await tick(200_000);
    expect(note()).toBe(ARCHIVED);
    up = true;
    await tick(150_000); // the next read of the data, then the foot's own minute
    expect(note()).toBe("");
    expect($(".status")!.textContent).toContain("Final results");
  });

  it("a bare address still opens the archive's default draw, under the notice", async () => {
    hosted(() => null, SEED());
    await mount("/");
    expect(location.pathname).toBe("/atp/2026/wimbledon");
    expect(note()).toBe(ARCHIVED);
  });

  it("an outage after a good load never swaps newer data for the archive, and says nothing", async () => {
    let up = true;
    const newer = (t: Tour, y: number, s: string, fromHost: boolean) =>
      ({ ...snapFor(t, y, s, 1), generatedAt: fromHost ? "2026-06-15T11:50:00.000Z" : "2026-06-07T00:00:00.000Z" });
    const branch = () => ({ ...BRANCH(), generatedAt: "2026-06-15T11:50:00.000Z" });
    hosted(() => (up ? branch() : null), SEED(), newer);
    await mount("/atp/2026/us-open");
    expect(note()).toBe("");
    up = false;
    await tick(95_000); // a poll of the manifest and the draw, both answered by the archive
    expect(note()).toBe("");
    expect(title()).toContain("us-open 2026");
    expect($(".status-label")!.textContent).toBe("Updated 11:50");
  });

  it("the site's own copy is no archive where no data host is configured", async () => {
    net({ index: SEED });
    await mount("/atp/2026/us-open"); // a draw it doesn't know: the default, as ever
    expect(location.pathname).toBe("/atp/2026/wimbledon");
    expect(note()).toBe("");
    expect($(".status")!.textContent).toContain("Final results");
  });
});

describe("points on the card", () => {
  const arc = () => $('path.arc[data-match="0-0"]')!;
  const pts = () => [...root.querySelectorAll(".mc-pts")].map((e) => e.textContent);
  const setup = async (o: object, game: () => unknown) => {
    net({ index: LIVE, snap: liveSnap, live: () => ({ matches: [rec(o)] }), pbp: game });
    await mount();
    click(arc());
    await tick(10);
  };
  it("orients home/away when home is p2, and survives a redraw", async () => {
    await setup({ home: JOIN_RECORD.away, away: JOIN_RECORD.home }, () => ({ home: "40", away: "15" }));
    expect(pts()).toEqual(["15", "40"]);
    lens("seed");
    lens("country");
    expect(pts()).toEqual(["15", "40"]);
  });
  it("shows the serve dot in a normal game and none in a tiebreak", async () => {
    let sets = [[5, 5]];
    net({
      index: LIVE,
      snap: liveSnap,
      live: () => ({ matches: [rec({ sets })] }),
      pbp: () => ({ home: "3", away: "2" }),
    });
    await mount();
    click(arc());
    await tick(10);
    const visible = () => [...root.querySelectorAll<HTMLElement>(".mc-serve")].length;
    expect(visible()).toBe(1);
    sets = [[6, 6]];
    await tick(15_000);
    expect(visible()).toBe(0);
  });
  it("shows then clears the break point, on the row of whoever has it", async () => {
    let g = { home: "15", away: "40" };
    await setup({}, () => g);
    const chips = () => [...root.querySelectorAll<HTMLElement>(".mc-chip:not([hidden])")].map((c) => [c.dataset.side, c.textContent]);
    expect(chips()).toEqual([["p2", "break point"]]);
    g = { home: "15", away: "15" };
    await tick(8000);
    expect(chips()).toEqual([]);
  });
  it("points that land after the match was closed are not shown on the next one", async () => {
    const d = deferred<unknown>();
    await setup({}, () => d.promise);
    click(".match-card .card-close");
    d.resolve({ home: "30", away: "0" });
    await tick(10);
    expect($(".mc-pts")).toBeNull();
    click('path.arc[data-match="0-1"]');
    expect(pts().every((p) => p === "–" || p == null)).toBe(true);
  });
  it("a finished slam stops polling points", async () => {
    let live = true;
    net({
      index: () => indexOf([entry("ATP", 2026, "roland-garros", live ? "live" : "complete")]),
      snap: liveSnap,
      live: () => ({ matches: [rec()] }),
      pbp: () => ({ home: "0", away: "0" }),
    });
    await mount();
    click(arc());
    await tick(10);
    live = false;
    click(".status-refresh");
    await tick(20);
    const n = hits(/api\/pbp/);
    await tick(16_000);
    expect(hits(/api\/pbp/)).toBe(n);
  });
});

describe("untrusted text", () => {
  it("never reaches the page as markup, on any lens or in the match card", async () => {
    const evil = `<img src=x onerror="alert(1)">`;
    net({
      snap: (t, y, slam) => {
        const s = snapFor(t, y, slam, 1);
        s.tournament.name = evil;
        s.rounds.forEach((r) => (r.name = evil));
        for (const p of Object.values(s.players)) Object.assign(p, { name: `A ${evil}`, country: evil });
        Object.assign(s.matches["1-0"], { scheduledStart: nowSec + 3600, scheduledPrecise: true, scheduledCourt: evil });
        return s;
      },
    });
    await mount();
    const injected = () => root.querySelectorAll("[onerror]").length;
    for (const dim of ["time", "seed", "country"]) {
      lens(dim);
      if (dim === "country") click(".ct-row");
      expect(injected(), dim).toBe(0);
    }
    click('path.arc[data-match="1-0"]');
    expect($(".match-card")!.textContent).toContain(evil);
    expect(injected(), "scheduled match").toBe(0);
    click('path.arc[data-match="0-0"]');
    expect(injected(), "decided match").toBe(0);
    $('path.arc[data-match="0-0"]')!.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerType: "mouse" }));
    expect(document.querySelector(".tip")!.textContent).toContain(evil);
    expect(document.querySelectorAll("[onerror]").length, "tip").toBe(0);
    click(".mc-name");
    expect($(".player-card")!.textContent).toContain(evil);
    expect(injected(), "player card").toBe(0);
  });
});

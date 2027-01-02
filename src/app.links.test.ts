// @vitest-environment jsdom
// Links that restore what you see, Back that closes what you opened, and Share (issue #198).
// jsdom's history is real here: back() and forward() traverse, and their popstate lands a task later.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "./app";
import { surnameOf } from "./derive/player";
import { installDomShims } from "./fixtures/dom";
import { makeSyntheticSnapshot } from "./fixtures/synthetic";
import type { SlamIndex } from "./model";

const SNAP = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 3 });
const slam = (name: string) => ({
  tour: "ATP" as const, year: 2026, slam: name, name, surface: "Clay", status: "complete" as const,
  generatedAt: "2026-06-07T00:00:00.000Z", drawSize: 8,
});
const INDEX: SlamIndex = { schemaVersion: 1, generatedAt: "2026-06-07T00:00:00.000Z", slams: [slam("roland-garros"), slam("wimbledon")] };
const BASE = "/atp/2026/roland-garros";

// Read off the fixture, never assumed: the final, who won it, and a first-round match. What an ARC opens
// is read off the arc itself (tap), so these tests don't care which match the wheel hangs on which ring.
const FINAL = Object.values(SNAP.matches).find((m) => !m.nextMatchId)!;
const CHAMP = FINAL[FINAL.winner!]!;
const FIRST = SNAP.matches["0-0"];

const mounted: Array<() => void> = [];
let pops = 0;
const onPop = () => { pops++; };
beforeEach(() => {
  installDomShims();
  pops = 0;
  window.addEventListener("popstate", onPop); // ahead of the app's own listener, so it has answered by the time we look
  globalThis.fetch = (async (url: string | URL | Request) => {
    const u = String(url);
    const body = u.includes("/api/") ? { matches: [] } : u.includes("index.json") ? INDEX : /roland-garros|wimbledon/.test(u) ? SNAP : null;
    return { ok: body != null, status: body != null ? 200 : 404, json: async () => body } as Response;
  }) as typeof fetch;
});
afterEach(async () => {
  vi.useRealTimers();
  for (const dispose of mounted) dispose();
  mounted.length = 0;
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0)); // let a traversal still in flight land on nobody
  window.removeEventListener("popstate", onPop);
  document.body.innerHTML = "";
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  history.replaceState(null, "", "/");
});

const waitFor = (check: () => void) => vi.waitFor(check, { timeout: 2000, interval: 1 });
const url = () => location.pathname + location.search + location.hash;
const click = (el: Element) => el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
const esc = () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
let root: HTMLElement;
const $ = <T extends HTMLElement = HTMLElement>(sel: string) => root.querySelector<T>(sel);
/** Tap an arc. Returns the match it opens, the card that names it, and the query the address gains. */
const tap = (nodeId: string) => {
  const el = $(`path.arc[data-id="${nodeId}"]`)!;
  const { match = "", occupant = "" } = el.dataset;
  click(el);
  return { match, occupant, card: cardFor(SNAP.matches[match]), query: `?match=${match}&p=${occupant}` };
};
const cardFor = (m: typeof FINAL) => `${SNAP.rounds[m.roundIndex].name}: ${SNAP.players[m.p1!].name} against ${SNAP.players[m.p2!].name}`;
const openCard = () => $(".card")?.getAttribute("aria-label") ?? null;
const zoomed = () => $('.corner[data-id=""]') !== null;
const lit = () => root.querySelectorAll(".sunburst path.arc-hl").length;
/** Do something that moves through history — ours (a layer closed) or the browser's (Back, Forward) — and
 *  wait for it to land `times` over. jsdom traverses a couple of tasks later, as a browser does. */
const traverse = async (act: () => void, times = 1) => {
  const before = pops;
  act();
  await waitFor(() => { if (pops < before + times) throw new Error(`${pops - before} of ${times} traversals landed`); });
};

async function mount(path = BASE): Promise<void> {
  history.replaceState(null, "", path);
  document.body.innerHTML = `<div id="app"></div>`;
  root = document.getElementById("app")!;
  mounted.push(createApp(root));
  await waitFor(() => { if (!$(".sunburst path.arc")) throw new Error("no wheel yet"); });
}
/** A second visit to an address, as a reload or a friend's browser makes it. */
async function revisit(path: string): Promise<void> {
  mounted.splice(0).forEach((dispose) => dispose());
  await mount(path);
}

describe("a link restores what it shows", () => {
  it("a reload brings back the match, the player and the lens", async () => {
    const link = `${BASE}?view=seed&match=${FINAL.id}&p=${CHAMP}`;
    await mount(link);
    expect(openCard()).toBe(cardFor(FINAL));
    expect($(".arc-sel")!.getAttribute("d")).toBeTruthy();                       // outlined on the wheel
    expect($(`.seed-panel [data-occupant="${CHAMP}"]`)!.classList.contains("row-pinned")).toBe(true);
    expect(lit()).toBeGreaterThan(0);
    expect(url()).toBe(link);                                                    // already canonical: untouched
  });

  it("a picked player alone reopens their card", async () => {
    await mount(`${BASE}?p=${CHAMP}`);
    expect($(".player-card")!.getAttribute("aria-label")).toBe(SNAP.players[CHAMP].name);
    expect(url()).toBe(`${BASE}?p=${CHAMP}`);
  });

  it("the zoom is not part of it: a reload opens the card on the full draw, as before", async () => {
    await mount(`${BASE}?match=${FIRST.id}#r.0.0`);
    expect(openCard()).toBe(cardFor(FIRST));
    expect(zoomed()).toBe(false);
    expect(url()).toBe(`${BASE}?match=${FIRST.id}`);
  });

  it("drops a match or a player the draw doesn't have, and scrubs it from the address", async () => {
    await mount(`${BASE}?view=seed&match=9-9&p=nobody`);
    expect($(".card")).toBeNull();
    expect(url()).toBe(`${BASE}?view=seed`);
    await revisit(`${BASE}?match=9-9&p=${CHAMP}`);                               // each stands or falls alone
    expect($(".player-card")).not.toBeNull();
    expect(url()).toBe(`${BASE}?p=${CHAMP}`);
  });

  it("drops both when the link's draw is gone and another one opened in its place", async () => {
    await mount(`/atp/1999/roland-garros?match=${FINAL.id}&p=${CHAMP}`);
    expect($(".sunburst path.arc")).not.toBeNull();
    expect($(".card")).toBeNull();
    expect(location.search).toBe("");
  });

  it("a link opened cold owns no history: closing its card rewrites the address and goes nowhere", async () => {
    await mount(`${BASE}?match=${FINAL.id}`);
    const back = vi.spyOn(history, "back");
    click($(".card-close")!);
    expect($(".card")).toBeNull();
    expect(url()).toBe(BASE);
    expect(back).not.toHaveBeenCalled();
  });
});

describe("the address follows the card", () => {
  it("opening one pushes ONE entry; another match or player replaces it; closing hands it back", async () => {
    await mount();
    const push = vi.spyOn(history, "pushState"), back = vi.spyOn(history, "back");
    const first = tap("r.0.0");
    expect(url()).toBe(BASE + first.query);
    expect(push).toHaveBeenLastCalledWith({ d: 1 }, "", BASE + first.query);
    const second = tap("r");
    expect(second.match).not.toBe(first.match);
    expect(url()).toBe(BASE + second.query);
    const name = $<HTMLElement>(".mc-won .mc-name")!, who = name.dataset.player!;
    click(name);                                                                 // the match gives way to the player
    expect(url()).toBe(`${BASE}?p=${who}`);
    const road = $(".road")!.dataset.match!;
    click($(".road")!);                                                          // …and a match of theirs comes back
    expect(url()).toBe(`${BASE}?match=${road}&p=${who}`);
    expect(push).toHaveBeenCalledTimes(1);
    expect(back).not.toHaveBeenCalled();

    await traverse(() => {
      click($(".card-close")!);
      expect(url()).toBe(BASE);                                                  // scrubbed at once…
      expect(back).toHaveBeenCalledTimes(1);                                     // …and the entry given back
    });
    expect(url()).toBe(BASE);
    expect(history.state).toBeNull();
    esc();
    expect(back).toHaveBeenCalledTimes(1);                                       // nothing left to pop
    expect(push).toHaveBeenCalledTimes(1);
  });

  it("Escape and a tap on the empty chart hand the entry back the same way", async () => {
    await mount();
    const back = vi.spyOn(history, "back");
    click($(".leaderboard .row")!);
    expect(url()).toMatch(/\?p=/);
    await traverse(esc);
    expect(url()).toBe(BASE);
    expect(back).toHaveBeenCalledTimes(1);
    tap("r");
    await traverse(() => click($(".chart svg")!));
    expect(url()).toBe(BASE);
    expect(back).toHaveBeenCalledTimes(2);
    expect($(".card")).toBeNull();
  });

  it("a lens chosen with a card open replaces its entry, and survives closing the card", async () => {
    await mount();
    const { query } = tap("r");
    const push = vi.spyOn(history, "pushState");
    click($('[data-action="colordim"][data-dim="seed"]')!);
    expect(push).not.toHaveBeenCalled();
    expect(url()).toBe(`${BASE}?view=seed&${query.slice(1)}`);
    await traverse(() => click($(".card-close")!));                              // the entry under it held the old lens
    expect(url()).toBe(`${BASE}?view=seed`);
    expect($(".seed-panel")).not.toBeNull();
  });
});

describe("Back closes what was opened, and stays on the site", () => {
  it("one Back closes the card; Forward opens it again", async () => {
    await mount();
    const { card, query } = tap("r");
    await traverse(() => history.back());
    expect(url()).toBe(BASE);
    expect($(".card")).toBeNull();
    expect(lit()).toBe(0);                                                       // the lit path went with it
    expect($(".sunburst path.arc")).not.toBeNull();                              // still here
    await traverse(() => history.forward());
    expect(url()).toBe(BASE + query);
    expect(openCard()).toBe(card);
    expect(lit()).toBeGreaterThan(0);
    const back = vi.spyOn(history, "back");
    await traverse(() => click($(".card-close")!));                              // the entry is ours again: handed back
    expect(back).toHaveBeenCalledTimes(1);
    expect(url()).toBe(BASE);
    expect($(".card")).toBeNull();
  });

  it("a card opened inside a zoom: Back closes the card, the next Back leaves the zoom", async () => {
    await mount();
    click($('.corner[data-id="r.0.0"]')!);
    const { card, query } = tap("r.0.0.0");                                      // an arc inside the zoomed quarter
    expect(openCard()).toBe(card);
    expect(url()).toBe(`${BASE}${query}#r.0.0`);
    await traverse(() => history.back());
    expect(url()).toBe(`${BASE}#r.0.0`);
    expect($(".card")).toBeNull();
    expect(zoomed()).toBe(true);
    await traverse(() => history.back());
    expect(url()).toBe(BASE);
    expect(zoomed()).toBe(false);
  });

  it("a zoom entered from a card: Back leaves the zoom and keeps the card, the next Back closes it", async () => {
    await mount();
    const { card, query } = tap("r.0.0");
    const zoom = $('.card-actions [data-action="focus"]')!;                      // Zoom in here
    const section = zoom.dataset.id!;
    click(zoom);
    expect(zoomed()).toBe(true);
    expect(url()).toBe(`${BASE}${query}#${section}`);
    await traverse(() => history.back());
    expect(url()).toBe(BASE + query);
    expect(zoomed()).toBe(false);
    expect(openCard()).toBe(card);
    await traverse(() => history.back());
    expect(url()).toBe(BASE);
    expect($(".card")).toBeNull();
  });

  it("closing the layer underneath keeps the one on top, and leaves exactly one entry to hand back", async () => {
    await mount();
    tap("r.0.0");                                                                // the card first…
    const zoom = $('.card-actions [data-action="focus"]')!, section = zoom.dataset.id!;
    click(zoom);                                                                 // …then the zoom over it
    await traverse(() => click($(".card-close")!));                              // the card goes, the zoom stays
    expect(url()).toBe(`${BASE}#${section}`);
    expect(zoomed()).toBe(true);
    expect($(".card")).toBeNull();
    const back = vi.spyOn(history, "back");
    await traverse(() => click($('.corner[data-id=""]')!));                      // Full draw
    expect(back).toHaveBeenCalledTimes(1);
    expect(url()).toBe(BASE);
    expect(history.state).toBeNull();
    expect(zoomed()).toBe(false);
    esc();
    expect(back).toHaveBeenCalledTimes(1);
  });

  it("two layers closed before the first back() lands go one at a time", async () => {
    await mount();
    tap("r.0.0");
    click($('.card-actions [data-action="focus"]')!);
    const back = vi.spyOn(history, "back");
    await traverse(() => {
      esc(); esc();                                                              // the card, then the zoom
      expect(url()).toBe(BASE);
      expect(back).toHaveBeenCalledTimes(1);                                     // the second waits for the first
    }, 2);
    expect(back).toHaveBeenCalledTimes(2);
    expect(url()).toBe(BASE);
    expect(history.state).toBeNull();
    expect($(".card")).toBeNull();
    expect(zoomed()).toBe(false);
    const push = vi.spyOn(history, "pushState");
    const { query } = tap("r");                                                  // and the next card starts afresh
    expect(push).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenLastCalledWith({ d: 1 }, "", BASE + query);
  });

  it("a link's own card has no entry: with a zoom over it, only the zoom's is ever handed back", async () => {
    await mount(`${BASE}?match=${FIRST.id}`);
    const back = vi.spyOn(history, "back");
    const zoom = $('.card-actions [data-action="focus"]')!, section = zoom.dataset.id!;
    click(zoom);
    expect(url()).toBe(`${BASE}?match=${FIRST.id}#${section}`);
    await traverse(() => click($(".card-close")!));                              // pops the one entry of ours
    expect(back).toHaveBeenCalledTimes(1);
    expect(url()).toBe(`${BASE}#${section}`);
    expect(history.state).toEqual({ f: section, d: 0 });
    expect(zoomed()).toBe(true);
    click($('.corner[data-id=""]')!);                                            // nothing of ours is left: a rewrite
    expect(back).toHaveBeenCalledTimes(1);
    expect(url()).toBe(BASE);
    expect(zoomed()).toBe(false);
  });

  it("Back to another draw opens the card that entry had, once its draw is there", async () => {
    await mount();
    const { card, query } = tap("r");
    click($('[data-action="browse"]')!); // the draw's title opens the tournament browser, outside the app root
    click(document.querySelector('.tb a[data-tb="draw"][data-slam="wimbledon"]')!);
    await waitFor(() => { if (url() !== "/atp/2026/wimbledon" || !$(".sunburst path.arc")) throw new Error("not switched"); });
    expect($(".card")).toBeNull();
    await traverse(() => history.back());
    expect(url()).toBe(BASE + query);
    expect(openCard()).toBe(card);
  });
});

describe("the tab says what it shows", () => {
  const draw = `${SNAP.tournament.name} ${SNAP.tournament.year} — TennisArc`;
  it("names the open match and its round, then the picked player, then only the draw", async () => {
    await mount();
    expect(document.title).toBe(draw);
    const m = SNAP.matches[tap("r").match];
    const round = SNAP.rounds[m.roundIndex].name.toLowerCase();
    expect(document.title).toBe(`${surnameOf(SNAP, m.p1)} v ${surnameOf(SNAP, m.p2)}, ${round}, ${draw}`);
    const name = $<HTMLElement>(".mc-won .mc-name")!;
    click(name);
    expect(document.title).toBe(`${SNAP.players[name.dataset.player!].name}, ${draw}`);
    click($(".card-close")!);
    expect(document.title).toBe(draw);
  });
  it("says so when a player is still to be decided", async () => {
    const early = makeSyntheticSnapshot({ tour: "ATP", drawSize: 8, seed: 3, completedRounds: 1 });
    const semi = Object.values(early.matches).find((m) => m.roundIndex === 1)!;
    semi.p2 = null;
    globalThis.fetch = (async (u: string) => ({ ok: true, status: 200, json: async () => (String(u).includes("index.json") ? INDEX : early) })) as unknown as typeof fetch;
    await mount(`${BASE}?match=${semi.id}`);
    expect(document.title).toBe(`${surnameOf(early, semi.p1)} v to be decided, ${early.rounds[1].name.toLowerCase()}, ${draw}`);
  });
});

describe("Share", () => {
  const shareBtn = () => $<HTMLButtonElement>('.card-actions [data-action="share"]')!;
  const note = () => $(".card-actions .share-note")!;

  it("hands the system the title and the canonical link, which opens the same match", async () => {
    const share = vi.fn(async (_: ShareData) => {});
    vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { share }));
    await mount();
    click($('.corner[data-id="r.0.0"]')!);                                       // a zoom is the session's, not the link's
    const { card, query } = tap("r.0.0.0");
    shareBtn().focus();
    click(shareBtn());
    expect(share).toHaveBeenCalledTimes(1);
    const sent = share.mock.calls[0][0];
    expect(sent.title).toBe(document.title);
    expect(sent.url).toBe(location.origin + BASE + query);
    expect(document.activeElement).toBe(shareBtn());                             // the press moved nothing
    expect(note().textContent).toBe("");                                         // the sheet said it all

    await revisit(sent.url!.slice(location.origin.length));
    expect(openCard()).toBe(card);
    expect(url()).toBe(BASE + query);
  });

  it("copies the link where there is no share sheet, and says so beside the button for a moment", async () => {
    const writeText = vi.fn(async (_: string) => {});
    vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { share: undefined, clipboard: { writeText } }));
    await mount(`${BASE}?p=${CHAMP}`);
    expect(note().getAttribute("role")).toBe("status");
    vi.useFakeTimers();
    click(shareBtn());
    await vi.advanceTimersByTimeAsync(0);
    expect(writeText).toHaveBeenCalledWith(`${location.origin}${BASE}?p=${CHAMP}`);
    expect(note().textContent).toBe("Link copied");
    await vi.advanceTimersByTimeAsync(3000);
    expect(note().textContent).toBe("");
  });

  it("falls back to copying when the sheet fails, but not when it was only closed", async () => {
    const writeText = vi.fn(async (_: string) => {});
    const share = vi.fn(async (_: ShareData) => { throw Object.assign(new Error("closed"), { name: "AbortError" }); });
    vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { share, clipboard: { writeText } }));
    await mount(`${BASE}?p=${CHAMP}`);
    click(shareBtn());
    await new Promise((r) => setTimeout(r, 0));
    expect(writeText).not.toHaveBeenCalled();
    expect(note().textContent).toBe("");
    share.mockImplementation(async () => { throw Object.assign(new Error("no"), { name: "NotAllowedError" }); });
    click(shareBtn());
    await waitFor(() => { expect(note().textContent).toBe("Link copied"); });
  });

  it("points at the address bar when the link can't be copied either", async () => {
    vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { share: undefined, clipboard: undefined }));
    await mount(`${BASE}?p=${CHAMP}`);
    click(shareBtn());
    await waitFor(() => { expect(note().textContent).toMatch(/address bar/); });
  });
});
